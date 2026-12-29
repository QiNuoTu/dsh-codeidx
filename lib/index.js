/**
 * dsh-codeidx — host half.
 *
 * The engine belongs to the agent: this plugin mounts codeidx-mcp as an MCP
 * server and keeps a ledger of what the agent did with it. The ledger reads
 * the session append feed (`session/event`), covering both direct tool calls
 * and the nested dispatches a programmatic tool call (`run_code` → PTC) makes,
 * plus a one-shot backfill from the persisted session log so a freshly loaded
 * plugin still shows earlier work.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { zstdDecompressSync } from "node:zlib";
import { MODEL_REPO, MODEL_SOURCES, MODEL_URL_HUGGINGFACE, MODEL_URL_MODELSCOPE, downloadModel, modelStatusIn } from "./model.js";

export const name = "dsh-codeidx";
export const inject = ["mcpManager"];

/**
 * 插件页里的开关 —— 本行配置的唯一来源。
 *
 * 面板本身不提供任何配置入口：开关属于「插件页」这一层，由宿主渲染成该行的配置页，
 * 保存时写回 profile 的行配置。
 *
 * 为什么手写描述符而不是 `import z from "@deepseek-ai/schemastery"`：
 *
 * - `link:` 安装的插件物理上在 profile 之外（如 `E:\dsh\插件\dsh-codeidx`），Node 从
 *   真实路径解析不到宿主自带的 schemastery，静态 import 会直接 ERR_MODULE_NOT_FOUND，
 *   整个插件都起不来。
 *
 * 但手写必须**完整**照 schemastery 的原生节点契约，否则宿主在开窗时调
 * `settings.describe` 会抛错，表现是「DSH 启动直接失败」：
 *
 * - 每层节点（包括 `dict` 里的每个字段）都要有 `Symbol.for("schemastery")`、`type`、
 *   `meta`，以及 **`toJSON()`** —— `dsh-settings` 的 `plainSchema()` 会对字段节点
 *   调 `schema.toJSON()` 再 `new z(...)` 重建表单，缺一个方法就让整个 describe 抛错；
 * - `Config` 还要实现 Standard Schema `~standard.validate`，cordis 激活时用它校验行配置。
 *
 * 缺 `Symbol.for("schemastery")` 标记 → 该行是 `unsupported`、配置页只剩「不可用」；
 * 缺字段级 `toJSON()` → `settings/describe` 报 `schema.toJSON is not a function`，
 * 桌面端开不了窗。这两条都由 `scripts/verify.mjs` 守住。
 *
 * `meta.volatile` 让这一项算「运行时可改」：保存后不必重启就能读到新值。
 */
const PANEL_FIELD = {
  type: "boolean",
  meta: {
    volatile: true,
    default: true,
    description: "在会话视图栏提供「索引」视图、在顶栏显示状态胶囊；dsh-codeidx MCP 服务始终注册。",
  },
  toJSON() {
    return { type: "boolean", meta: { ...PANEL_FIELD.meta } };
  },
  [Symbol.for("schemastery")]: true,
};

const CONFIG_SCHEMA = {
  type: "object",
  meta: {},
  dict: { panel: PANEL_FIELD },
  [Symbol.for("schemastery")]: true,
};

function normalizeConfig(value) {
  if (value === undefined || value === null) return { panel: true };
  if (typeof value !== "object" || Array.isArray(value)) return { panel: true };
  const raw = typeof value.panel?.get === "function" ? value.panel.get() : value.panel;
  return { ...value, panel: raw === undefined || raw === null ? true : raw !== false };
}

export const Config = {
  ...CONFIG_SCHEMA,
  toJSON() {
    return JSON.parse(JSON.stringify({
      type: "object",
      meta: {},
      dict: { panel: PANEL_FIELD.toJSON() },
    }));
  },
  "~standard": {
    version: 1,
    vendor: "dsh-codeidx",
    validate(value) {
      if (value !== undefined && value !== null && (typeof value !== "object" || Array.isArray(value))) {
        return { issues: [{ message: "config must be an object" }] };
      }
      return { value: normalizeConfig(value) };
    },
  },
};

const PKG_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const EXE_NAME = process.platform === "win32" ? "codeidx-mcp.exe" : "codeidx-mcp";
/** 插件对外的唯一标识：MCP 服务键、HTTP 路由前缀、样式表路径都用它，不再出现裸 `codeidx`。 */
const PLUGIN_ID = "dsh-codeidx";
const SERVER_NAME = PLUGIN_ID;
const API_BASE = "/" + PLUGIN_ID + "/api";
const CSS_PATH = "/" + PLUGIN_ID + "/asset/panel.css";
const ACTIVITY_LIMIT = 400;
/** 老版本的服务键是 `codeidx`，历史会话日志里仍是 `mcp__codeidx__*`，两种都要认。 */
const CODEIDX_TOOL = /(?:^|__)d?sh?-?codeidx(?:__|$)|mcp__(?:dsh-codeidx|codeidx)__/i;
const log = (...args) => console.log("[dsh-codeidx]", ...args);
const warn = (...args) => console.warn("[dsh-codeidx]", ...args);

const requireFromHere = createRequire(import.meta.url);

/**
 * npm 安装时引擎在平台子包里（`dsh-codeidx-<platform>-<arch>`），由
 * `optionalDependencies` 按当前平台只装一个。git 安装 / Release 包仍然是包内 `bin/`。
 */
function platformPackageDir() {
  const suffix = process.platform + "-" + process.arch;
  // 正式分发挂在 @thatgfsj scope 下；不带 scope 的旧名保留兜底（npm 对一串相似的
  // 不带 scope 新包名会判为 spam，所以主推 scoped 形态）。
  for (const name of ["@thatgfsj/" + PLUGIN_ID + "-" + suffix, PLUGIN_ID + "-" + suffix]) {
    try {
      return dirname(requireFromHere.resolve(name + "/package.json"));
    } catch {
      /* try the next spelling */
    }
  }
  return undefined;
}

function resolveBinary() {
  const candidates = [];
  const platformDir = platformPackageDir();
  if (platformDir) candidates.push(join(platformDir, "bin", EXE_NAME));
  candidates.push(
    join(PKG_ROOT, "bin", EXE_NAME),
    join(PKG_ROOT, "..", "codeidx", "target", "release", EXE_NAME),
  );
  for (const candidate of candidates) {
    try {
      if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
    } catch {
      /* keep looking */
    }
  }
  return undefined;
}

function resolveOrtDylib() {
  const name = process.platform === "win32" ? "onnxruntime.dll" : process.platform === "darwin" ? "libonnxruntime.dylib" : "libonnxruntime.so";
  const platformDir = platformPackageDir();
  const candidates = [];
  if (platformDir) candidates.push(join(platformDir, "bin", name));
  candidates.push(join(PKG_ROOT, "bin", name));
  for (const candidate of candidates) {
    try {
      if (existsSync(candidate)) return candidate;
    } catch {
      /* keep looking */
    }
  }
  return undefined;
}

function modelCacheDir() {
  const packaged = join(PKG_ROOT, "models");
  try {
    if (existsSync(packaged)) return packaged;
  } catch {
    /* fall through */
  }
  return join(homedir(), ".cache", "codeidx-mcp");
}

/** 引擎真正会读的 HF 缓存根：显式设置的 `HF_HOME` 优先，否则用 `modelCacheDir()`。 */
function hfCacheDir() {
  const fromEnv = process.env.HF_HOME;
  return fromEnv && fromEnv.trim() ? fromEnv.trim() : modelCacheDir();
}

/** 嵌入模型状态：文件清单与缓存布局由 lib/model.js 统一维护。 */
function modelStatus() {
  return modelStatusIn(hfCacheDir());
}

/**
 * 模型下载任务状态。同一时刻只跑一个任务；进度通过 /api/status 的 download 字段读取。
 */
function createModelDownloader(getCacheDir) {
  let state = {
    state: "idle",
    source: null,
    currentSource: null,
    file: null,
    fileIndex: 0,
    fileCount: 0,
    bytes: 0,
    total: 0,
    sourceBytes: 0,
    startedAt: null,
    finishedAt: null,
    attempts: [],
    error: null,
    revision: null,
  };
  let running = null;

  function snapshot() {
    return { ...state, attempts: state.attempts.map((item) => ({ ...item })) };
  }

  function start(source = "auto") {
    if (running) return snapshot();
    const requested = source || "auto";
    state = {
      ...state,
      state: "downloading",
      source: requested,
      currentSource: null,
      file: null,
      fileIndex: 0,
      fileCount: 0,
      bytes: 0,
      total: 0,
      sourceBytes: 0,
      startedAt: Date.now(),
      finishedAt: null,
      attempts: [],
      error: null,
      revision: null,
    };
    running = (async () => {
      try {
        const result = await downloadModel({
          cacheDir: getCacheDir(),
          prefer: requested,
          onProgress(event) {
            if (event.phase === "source") {
              state.currentSource = event.source;
              state.file = null;
              state.fileIndex = 0;
              state.bytes = 0;
              state.total = 0;
            } else if (event.phase === "file-start" || event.phase === "file-progress" || event.phase === "file-skip" || event.phase === "file-done") {
              state.currentSource = event.source;
              state.file = event.file;
              state.fileIndex = event.fileIndex;
              state.fileCount = event.fileCount;
              state.bytes = event.fileBytes;
              state.total = event.fileTotal;
              state.sourceBytes = event.sourceBytes;
            } else if (event.phase === "source-failed") {
              state.currentSource = event.source;
              state.attempts = (event.attempts || []).map((item) => ({ ...item }));
              state.file = null;
              state.bytes = 0;
              state.total = 0;
            }
          },
        });
        state = {
          ...state,
          state: "done",
          source: requested,
          currentSource: result.source,
          revision: result.revision,
          attempts: result.attempts.map((item) => ({ ...item })),
          finishedAt: Date.now(),
          error: null,
        };
      } catch (error) {
        state = {
          ...state,
          state: "error",
          finishedAt: Date.now(),
          error: describe(error),
          attempts: error && Array.isArray(error.attempts)
            ? error.attempts.map((item) => ({ ...item }))
            : state.attempts,
        };
      } finally {
        running = null;
      }
    })();
    return snapshot();
  }

  return { start, snapshot };
}

function childEnv(ortDylib, model) {
  const env = {};
  if (ortDylib) env.CODEIDX_ORT_DYLIB = ortDylib;
  if (!process.env.HF_HOME) env.HF_HOME = modelCacheDir();
  // 模型不在本地时禁止引擎联网拉取：HF 不通时挂载会长时间卡在下载上，用户看到的
  // 是「没反应」而不是「请先下载模型」。模型就位后读本地不受这个开关影响。
  if (model && !model.installed) env.HF_HUB_OFFLINE = "1";
  return env;
}

function binaryInfo(path) {
  if (!path) return { path: null, exists: false };
  try {
    const stat = statSync(path);
    return { path, exists: true, bytes: stat.size, modifiedAt: stat.mtimeMs };
  } catch {
    return { path, exists: false };
  }
}

function mcpView(ctx) {
  try {
    const rows = ctx.mcpManager.list();
    const row = Array.isArray(rows) ? rows.find((item) => item?.name === SERVER_NAME) : undefined;
    if (!row) return { registered: false };
    return { registered: true, configured: Boolean(row.configured), status: row.status ?? null };
  } catch (error) {
    return { registered: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * DSH 0.4 起 Workspace 不再直接记目录：工作区拥有默认环境，主目录由
 * `workspaceRegistry.environments.mainDirectory(workspace.defaultEnvironmentId)` 给出。
 * `workspaceRegistry` 是可选服务，没有注册表（如 headless）时退回进程目录。
 */
function workspacePath(ctx) {
  try {
    const registry = ctx.get?.("workspaceRegistry") ?? ctx.workspaceRegistry;
    if (registry && typeof registry.list === "function") {
      const workspace = registry.list()[0];
      const environmentId = workspace?.defaultEnvironmentId;
      if (typeof environmentId === "string") {
        const directory = registry.environments?.mainDirectory?.(environmentId);
        if (typeof directory === "string") return directory;
      }
    }
  } catch {
    /* fall through */
  }
  return process.cwd();
}

function shortTool(raw) {
  return String(raw || PLUGIN_ID)
    .replace(/^mcp__/i, "")
    .replace(/^(?:dsh-codeidx|codeidx)[_-]+/i, "")
    .replace(/^(?:dsh-codeidx|codeidx)$/i, "engine");
}

function textOfContent(content) {
  if (!Array.isArray(content)) return typeof content === "string" ? content : "";
  const parts = [];
  for (const block of content) {
    if (typeof block === "string") parts.push(block);
    else if (block && typeof block.text === "string") parts.push(block.text);
    else if (block && block.type === "json" && block.json !== undefined) parts.push(JSON.stringify(block.json));
  }
  return parts.join("\n").trim();
}

/** Decode a session log (zstd frames, one per append) into event objects. */
function readSessionEvents(sessionId) {
  try {
    const root = join(homedir(), ".dsh", "sessions");
    if (!existsSync(root)) return [];
    for (const bucket of readdirSync(root)) {
      const dir = join(root, bucket, sessionId);
      if (!existsSync(dir)) continue;
      for (const file of readdirSync(dir)) {
        if (!/session\..*\.jsonl(\.zstd)?$/.test(file)) continue;
        const buf = readFileSync(join(dir, file));
        const isZstd = file.endsWith(".zstd");
        let text;
        if (!isZstd) {
          text = buf.toString("utf8");
        } else {
          const starts = [];
          for (let i = 0; i + 4 <= buf.length; i += 1) {
            if (buf[i] === 0x28 && buf[i + 1] === 0xb5 && buf[i + 2] === 0x2f && buf[i + 3] === 0xfd) starts.push(i);
          }
          const chunks = [];
          for (let i = 0; i < starts.length; i += 1) {
            try { chunks.push(zstdDecompressSync(buf.subarray(starts[i], starts[i + 1] ?? buf.length)).toString("utf8")); } catch { /* partial frame */ }
          }
          text = chunks.join("");
        }
        const events = [];
        for (const line of text.split("\n")) {
          if (!line.trim()) continue;
          try { events.push(JSON.parse(line)); } catch { /* torn tail */ }
        }
        if (events.length) return events;
      }
    }
  } catch (error) {
    warn("会话日志回填失败: " + (error instanceof Error ? error.message : String(error)));
  }
  return [];
}

/** Ledger of codeidx work, fed live by session/event and backfilled once per session. */
function createLedger() {
  const bySession = new Map();
  const pending = new Map();
  const backfilled = new Set();
  const counters = { events: 0, toolCalls: 0, codeidxCalls: 0, results: 0, lastEventAt: 0, lastCodeidxAt: 0 };

  function rows(sessionId) {
    let list = bySession.get(sessionId);
    if (!list) {
      list = [];
      bySession.set(sessionId, list);
    }
    return list;
  }

  function upsert(sessionId, callId, rawName, args, at, seq) {
    const list = rows(sessionId);
    const existing = list.find((item) => item.callId === callId);
    if (existing) return existing;
    const entry = {
      callId, sessionId,
      tool: shortTool(rawName),
      rawName,
      argsRaw: typeof args === "string" ? args : JSON.stringify(args ?? {}),
      startedAt: at, finishedAt: null, ms: null, ok: null, text: "", seq,
    };
    list.push(entry);
    if (list.length > ACTIVITY_LIMIT) list.splice(0, list.length - ACTIVITY_LIMIT);
    list.sort((left, right) => (left.startedAt ?? 0) - (right.startedAt ?? 0));
    pending.set(sessionId + "|" + callId, entry);
    return entry;
  }

  function complete(sessionId, callId, at, ok, text) {
    const key = sessionId + "|" + callId;
    const entry = pending.get(key);
    if (!entry) return undefined;
    pending.delete(key);
    entry.finishedAt = at;
    entry.ms = Math.max(0, at - entry.startedAt);
    entry.ok = ok;
    entry.text = String(text ?? "").slice(0, 12000);
    return entry;
  }

  /** One event, live or replayed. Returns true when it belonged to codeidx. */
  function ingest(sessionId, event, { count }) {
    const type = event?.type;
    const data = event?.data;
    if (!sessionId || !data) return false;
    const at = typeof event.time === "number" ? event.time : Date.now();
    const seq = event.seq;

    if (type === "tool/call") {
      if (count) { counters.toolCalls += 1; }
      const rawName = String(data.name ?? "");
      if (!CODEIDX_TOOL.test(rawName)) return false;
      if (count) { counters.codeidxCalls += 1; counters.lastCodeidxAt = Date.now(); }
      return upsert(sessionId, String(data.callId ?? ""), rawName, data.arguments, at, seq);
    }

    if (type === "tool/result") {
      if (count) counters.results += 1;
      const message = data.message ?? {};
      const callId = String(message.toolCallId ?? message.callId ?? data.callId ?? "");
      const ok = !(message.isError === true || message.error !== undefined);
      return complete(sessionId, callId, at, ok, textOfContent(message.content)) ?? false;
    }

    if (type === "tool/ptc-dispatch-start") {
      if (count) counters.toolCalls += 1;
      const rawName = String(data.name ?? "");
      if (!CODEIDX_TOOL.test(rawName)) return false;
      if (count) { counters.codeidxCalls += 1; counters.lastCodeidxAt = Date.now(); }
      return upsert(sessionId, String(data.subCallId ?? ""), rawName, data.arguments, at, seq);
    }

    if (type === "tool/ptc-dispatch") {
      const rawName = String(data.name ?? "");
      if (!CODEIDX_TOOL.test(rawName)) return false;
      if (count) { counters.codeidxCalls += 1; counters.lastCodeidxAt = Date.now(); }
      const callId = String(data.subCallId ?? "");
      upsert(sessionId, callId, rawName, data.arguments, at, seq);
      const ok = data.isError !== true;
      return complete(sessionId, callId, at, ok, textOfContent(data.content)) ?? false;
    }

    return false;
  }

  function onEvent(session, event) {
    const sessionId = session?.id;
    if (!sessionId) return;
    counters.events += 1;
    counters.lastEventAt = Date.now();
    return ingest(sessionId, event, { count: true });
  }

  /** Replay the persisted log once so a fresh plugin still shows earlier work. */
  function backfill(sessionId) {
    if (!sessionId || backfilled.has(sessionId)) return;
    backfilled.add(sessionId);
    const events = readSessionEvents(sessionId);
    if (events.length === 0) return;
    const ordered = events.slice().sort((left, right) => (left.seq ?? 0) - (right.seq ?? 0));
    for (const event of ordered) ingest(sessionId, event, { count: false });
  }

  function list(sessionId) {
    if (sessionId) {
      backfill(sessionId);
      return rows(sessionId).slice();
    }
    const merged = [];
    for (const [id, items] of bySession) {
      backfill(id);
      merged.push(...items);
    }
    return merged.sort((left, right) => (left.startedAt ?? 0) - (right.startedAt ?? 0));
  }

  return { onEvent, list, counters, sessions: () => bySession.size };
}

/**
 * 面板开关的唯一来源：宿主行配置（插件页里改）。
 *
 * 旧版本把开关存在 ~/.dsh/codeidx-plugin.json 并允许在面板里改；
 * 那个文件不再读取，面板也不再写它。
 */
function resolveSwitches(config) {
  const value = (key) => {
    const raw = config?.[key];
    const plain = raw && typeof raw.get === "function" ? raw.get() : raw;
    return plain === undefined || plain === null ? true : plain !== false;
  };
  return { panel: value("panel") };
}

/** Server-sent-events fan-out: the panel subscribes instead of polling. */
function createStreams() {
  const clients = new Map();

  function subscribe(sessionId, res) {
    res.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    });
    res.write("retry: 2000\n\n");
    let set = clients.get(sessionId);
    if (!set) {
      set = new Set();
      clients.set(sessionId, set);
    }
    set.add(res);
    const drop = () => {
      const current = clients.get(sessionId);
      if (!current) return;
      current.delete(res);
      if (current.size === 0) clients.delete(sessionId);
    };
    res.on("close", drop);
    res.on("error", drop);
  }

  function publish(sessionId, payload) {
    const set = clients.get(sessionId);
    if (!set || set.size === 0) return;
    const frame = "data: " + JSON.stringify(payload) + "\n\n";
    for (const res of set) {
      try {
        res.write(frame);
      } catch {
        set.delete(res);
      }
    }
  }

  function count() {
    let total = 0;
    for (const set of clients.values()) total += set.size;
    return total;
  }

  return { subscribe, publish, count };
}

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

function describe(error) {
  return error instanceof Error ? error.message : String(error);
}

function buildApi(ctx, exe, ledger, switches, downloader) {
  return async function resource(request) {
    const url = new URL(request.url);
    const action = url.pathname.slice(API_BASE.length).replace(/^\//, "") || "status";
    try {
      switch (action) {
        case "status":
          return json({
            ok: true,
            server: mcpView(ctx),
            binary: binaryInfo(exe),
            models: modelCacheDir(),
            model: modelStatus(),
            download: downloader.snapshot(),
            workspace: workspacePath(ctx),
            ledger: { ...ledger.counters, sessions: ledger.sessions() },
            platform: process.platform,
          });
        case "activity": {
          const sessionId = url.searchParams.get("session") ?? undefined;
          const ops = ledger.list(sessionId);
          return json({ ok: true, count: ops.length, ops, ledger: { ...ledger.counters, sessions: ledger.sessions() } });
        }
        case "config":
          return json({ ok: true, config: switches });
        case "model/download": {
          if (request.method && !["GET", "POST"].includes(String(request.method).toUpperCase())) {
            return json({ ok: false, error: "只支持 GET / POST" }, 405);
          }
          const source = url.searchParams.get("source") || "auto";
          if (source !== "auto" && !Object.prototype.hasOwnProperty.call(MODEL_SOURCES, source)) {
            return json({ ok: false, error: "未知下载源: " + source }, 400);
          }
          const current = modelStatus();
          const force = url.searchParams.get("force") === "1";
          if (current.installed && !force) {
            return json({ ok: true, alreadyInstalled: true, model: current, download: downloader.snapshot() });
          }
          return json({ ok: true, alreadyInstalled: false, model: current, download: downloader.start(source) });
        }
        case "restart":
          // `restart` 是异步的（等旧实例卸载完再挂新实例）：不 await 的话失败会变成
          // 未处理的 rejection，调用方却拿到 ok:true。
          try {
            await ctx.mcpManager.restart(SERVER_NAME);
            return json({ ok: true });
          } catch (error) {
            return json({ ok: false, error: describe(error) }, 500);
          }
        default:
          return json({ ok: false, error: "未知操作: " + action }, 404);
      }
    } catch (error) {
      return json({ ok: false, error: describe(error) }, 500);
    }
  };
}

export function apply(ctx, config = {}) {
  const switches = resolveSwitches(config);
  const exe = resolveBinary();
  if (!exe) {
    warn("找不到 codeidx-mcp 可执行文件（已查找平台子包 @thatgfsj/" + PLUGIN_ID + "-" + process.platform + "-" + process.arch
      + "、" + PKG_ROOT + "/bin 与开发目录）");
    return;
  }

  const model = modelStatus();
  if (!model.installed) {
    warn("未安装嵌入模型（" + MODEL_REPO + "）：向量检索不可用，关键词检索照常工作。");
    warn("下载方式：在插件页 dsh-codeidx 行的配置页点击「一键下载」，或运行 node scripts/fetch-model.cjs"
      + "（默认自动在魔搭与 HuggingFace 间换源）；手动下载见 "
      + MODEL_URL_MODELSCOPE + " 与 " + MODEL_URL_HUGGINGFACE + "，放到 " + model.dir);
    if (model.missing.length && model.revision) warn("已找到模型目录但缺文件：" + model.missing.join(", "));
  } else {
    log("嵌入模型就位: " + join(model.dir, MODEL_REPO, "snapshots", model.revision || ""));
  }

  try {
    const entry = { transport: "stdio", command: exe, args: [], cwd: dirname(exe) };
    const env = childEnv(resolveOrtDylib(), model);
    if (Object.keys(env).length > 0) entry.env = env;
    const disposer = ctx.mcpManager.register(SERVER_NAME, entry);
    ctx.effect(() => disposer, "dsh-codeidx: codeidx MCP server");
    log("MCP 已注册: " + SERVER_NAME + " -> " + exe);
  } catch (error) {
    warn("MCP 注册失败: " + describe(error));
  }

  const ledger = createLedger();
  const streams = createStreams();
  const modelDownloader = createModelDownloader(hfCacheDir);
  try {
    ctx.on("session/event", (session, event) => {
      try {
        const entry = ledger.onEvent(session, event);
        if (entry) streams.publish(session.id, { type: "op", op: entry });
      } catch (error) {
        warn("活动记录失败: " + describe(error));
      }
    }, { global: true });
    log("会话事件订阅已建立: session/event (global)");
  } catch (error) {
    warn("会话事件订阅失败: " + describe(error));
  }

  // Hand the resolved switches to the browser bundle before it boots.
  try {
    // WebServer 以自身为 Cordis subject 发起 index-inject；显式 global 以免被
    // webServer isolation 过滤（DSH 0.4 仍向监听器传入页面 Peer）。
    ctx.on("webserver/index-inject", (table) => {
      try {
        table.push({ kind: "global", name: "__CODEIDX_CONFIG__", value: switches });
      } catch (error) {
        warn("配置注入失败: " + describe(error));
      }
    }, { global: true });
  } catch (error) {
    warn("配置注入订阅失败: " + describe(error));
  }

  /**
   * DSH 0.4.0 基线继续由 WebServer 宿主统一鉴权：路由默认要求认证
   * （auth: "required"），宿主在进入 handler/resource 前完成 Host/Origin 检查与
   * 浏览器凭据校验。这里对每条路由显式声明 required，让台账数据继续受宿主保护。
   */
  const API_AUTH = "required";
  const apiResource = buildApi(ctx, exe, ledger, switches, modelDownloader);
  const resource = (request) => apiResource(request);

  /** text/event-stream: one subscription carries every later codeidx event. */
  const streamRoute = {
    kind: "exact",
    path: API_BASE + "/stream",
    auth: API_AUTH,
    handler: (req, res) => {
      const url = new URL(req.url || "/", "http://localhost");
      const sessionId = url.searchParams.get("session") || "";
      streams.subscribe(sessionId, res);
    },
  };

  /** GET 返回生效的开关；改开关的唯一入口是插件页，这里不接受写入。 */
  const configRoute = {
    kind: "exact",
    path: API_BASE + "/config",
    auth: API_AUTH,
    handler: (req, res) => {
      if (req.method !== "GET") {
        res.writeHead(405, JSON_HEADERS);
        res.end(JSON.stringify({ ok: false, error: "开关已移到插件页，请在插件页中修改" }));
        return;
      }
      res.writeHead(200, JSON_HEADERS);
      res.end(JSON.stringify({ ok: true, config: switches }));
    },
  };

  /** 面板样式表：lib/panel.css 原样提供，客户端只挂一个 <link>。 */
  const panelCss = join(PKG_ROOT, "lib", "panel.css");
  const cssRoute = {
    kind: "exact",
    path: CSS_PATH,
    auth: API_AUTH,
    handler: (req, res) => {
      try {
        const body = readFileSync(panelCss);
        res.writeHead(200, {
          "content-type": "text/css; charset=utf-8",
          "cache-control": "no-cache",
        });
        res.end(body);
      } catch (error) {
        res.writeHead(404, JSON_HEADERS);
        res.end(JSON.stringify({ ok: false, error: describe(error) }));
      }
    },
  };

  const register = (host) => {
    host.effect(() => host.webServer.register({ kind: "prefix", path: API_BASE, auth: API_AUTH, resource }), "dsh-codeidx: status API");
    host.effect(() => host.webServer.register(streamRoute), "dsh-codeidx: activity stream");
    host.effect(() => host.webServer.register(cssRoute), "dsh-codeidx: panel stylesheet");
    host.effect(() => host.webServer.register(configRoute), "dsh-codeidx: config API");
    log("接口已注册: " + API_BASE + " (status · activity · stream · config) + " + CSS_PATH);
  };
  try {
    if (typeof ctx.inject === "function") {
      ctx.inject(["webServer"], (host) => {
        try { register(host); } catch (error) { warn("状态 API 注册失败: " + describe(error)); }
      });
    } else if (ctx.webServer) {
      register(ctx);
    } else {
      warn("当前 profile 没有 webServer，状态 API 不可用");
    }
  } catch (error) {
    warn("状态 API 装配失败: " + describe(error));
  }
}
