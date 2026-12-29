/*
 * dsh-codeidx — browser half.
 *
 * 1. Session-header badge: dsh-codeidx MCP state.
 * 2. "索引" view: a force-directed map of what the AGENT did with dsh-codeidx —
 *    tool calls, the projects/files/symbols they touched, call chains, the
 *    incremental changes a sync produced — plus category statistics and a
 *    per-category activity heatmap. Fed by an SSE subscription (falling back
 *    to polling), never by a busy poll.
 */
window.__ModuleLoader__.load({
  id: "dsh-codeidx",
  factory: require => {
    var module = { exports: {} };
    var exports = module.exports;
    const React = require("react");
    const h = React.createElement;
    // 标识只在 PLUGIN 里写一次：模块 id、路由、样式表路径、槽位 key 全部从它派生。
    const PLUGIN = "dsh-codeidx";
    const API = "/" + PLUGIN + "/api";
    const FALLBACK_POLL_MS = 4000;
    const CONFIG = (typeof window !== "undefined" && window.__CODEIDX_CONFIG__) || {};
    const SHOW_PANEL = CONFIG.panel !== false;
    const SHOW_STATS = CONFIG.stats !== false;
    const SHOW_HEATMAP = CONFIG.heatmap !== false;

    // 每个类别色都带十六进制兜底：--dci-* 令牌挂在 .dci-view/.dci-root 上，
    // 一旦某个容器（弹层、预览、被皮肤改写的子树）不在那个祖先下，
    // `var(--dci-x)` 会变成无效值 → 元素变成无染色（黑/透明）。带兜底就永远有颜色。
    const CATEGORIES = [
      { id: "lifecycle", label: "挂载/同步", color: "var(--dci-accent-lifecycle, #3ecf8e)" },
      { id: "delta", label: "增量改动", color: "var(--dci-accent-delta, #f2a03d)" },
      { id: "search", label: "检索", color: "var(--dci-accent-search, #4f8cff)" },
      { id: "structure", label: "结构", color: "var(--dci-accent-structure, #a78bfa)" },
      { id: "symbol", label: "符号", color: "var(--dci-accent-symbol, #f2c14e)" },
      { id: "chain", label: "链路", color: "var(--dci-accent-chain, #ff7a59)" },
      { id: "lsp", label: "LSP", color: "var(--dci-accent-lsp, #2dd4bf)" },
      { id: "provenance", label: "溯源", color: "var(--dci-accent-provenance, #f472b6)" },
      { id: "other", label: "其它", color: "var(--dci-accent-other, #8a8f98)" },
    ];
    const COLOR = {};
    for (const item of CATEGORIES) COLOR[item.id] = item.color;
    const NODE_STYLE = { tool: { r: 9 }, project: { r: 13 }, file: { r: 6 }, symbol: { r: 7 } };

    // 样式在 lib/panel.css，由宿主路由 /dsh-codeidx/asset/panel.css 提供。
    // 面板只挂一个 <link>；颜色一律取自 DSH 主题令牌，换肤不用改代码。
    //
    // 同名 <link> 已存在时不能只做"有就跳过"：插件改过路径（旧版是 /codeidx/…）后，
    // 页面上留着的那个旧 href 会 404，面板就变成没样式的裸 DOM。所以存在则校正 href。
    const CSS_HREF = "/" + PLUGIN + "/asset/panel.css";
    if (typeof document !== "undefined") {
      const existing = document.querySelector("link[data-plugin-css='" + PLUGIN + "']");
      if (existing === null) {
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = CSS_HREF;
        link.dataset.plugin = PLUGIN;
        link.dataset.pluginCss = PLUGIN;
        document.head.appendChild(link);
      } else if (existing.getAttribute("href") !== CSS_HREF) {
        existing.setAttribute("href", CSS_HREF);
      }
    }

    async function call(action, params) {
      const url = new URL(API + "/" + action, window.location.href);
      for (const key of Object.keys(params || {})) {
        const value = params[key];
        if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value));
      }
      const res = await fetch(url.toString(), { headers: { accept: "application/json" }, cache: "no-store" });
      let body = {};
      try { body = await res.json(); } catch { body = {}; }
      if (!res.ok || body.ok === false) throw new Error(body.error || ("HTTP " + res.status));
      return body;
    }

    function parseArgs(raw) {
      if (raw === undefined || raw === null) return {};
      if (typeof raw === "object") return raw;
      try {
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === "object" ? parsed : {};
      } catch { return {}; }
    }

    /** Sync/unmount/compare calls report incremental change, not just indexing. */
    function isDeltaTool(tool) {
      return /^(sync|unmount)/.test(String(tool || "")) || /compare/.test(String(tool || ""));
    }

    function toolCategory(tool) {
      const name = String(tool || "");
      if (/^(sync|unmount)/.test(name)) return "delta";
      if (/^mount/.test(name)) return "lifecycle";
      if (/search/.test(name)) return "search";
      if (/repo_map|outline/.test(name)) return "structure";
      if (/read_symbol/.test(name)) return "symbol";
      if (/trace/.test(name)) return "chain";
      if (/^lsp_/.test(name)) return "lsp";
      if (/compare|inspect_artifact/.test(name)) return "provenance";
      return "other";
    }

    function baseName(value) {
      const text = String(value || "").replace(/^[\\]+[?][\\]+/, "");
      const parts = text.split(/[\\/\\]/);
      return parts[parts.length - 1] || text;
    }

    function clockOf(ms) {
      if (!ms) return "";
      const date = new Date(ms);
      const pad = (value) => String(value).padStart(2, "0");
      return pad(date.getHours()) + ":" + pad(date.getMinutes()) + ":" + pad(date.getSeconds());
    }

    /** Entities touched by one tool result, including the files a change touched. */
    function entitiesOf(op) {
      const args = parseArgs(op.argsRaw);
      const text = String(op.text || "");
      const files = [];
      const symbols = [];
      const chains = [];
      const changed = [];
      const failed = [];
      let syncStats = null;
      let project = null;
      const category = toolCategory(op.tool);
      const pushFile = (value) => {
        const clean = String(value || "").replace(/^@?"/, "").replace(/"$/, "").trim();
        if (clean && !files.includes(clean)) files.push(clean);
      };

      if (category === "lifecycle" || category === "delta") {
        project = String(args.path || "");
        try {
          const report = JSON.parse(text);
          if (report && typeof report === "object" && report.path) project = String(report.path);
        } catch { /* compact body */ }
        if (category === "delta") {
          const report = (() => { try { return JSON.parse(text); } catch { return null; } })();
          if (report && typeof report === "object") {
            for (const file of Array.isArray(report.failed_files) ? report.failed_files : []) {
              const clean = String(file || "").trim();
              if (clean && !failed.includes(clean)) failed.push(clean);
            }
            syncStats = Object.fromEntries(["files_read", "files_hashed", "files_parsed", "files_written", "failed"]
              .filter((key) => Number.isFinite(report[key])).map((key) => [key, report[key]]));
          } else if (text.startsWith("# sync_project ")) {
            const lines = text.split("\n");
            const fields = Object.fromEntries([...lines[0].matchAll(/(?:^|\s)(files_read|files_hashed|files_parsed|files_written|failed|failed_files)=(\d+)/g)]
              .map((match) => [match[1], Number(match[2])]));
            syncStats = fields;
            if (Number.isFinite(fields.failed_files)) {
              const decodeCell = (value) => value.replace(/\\([\\tnr])/g, (_, code) => ({ "\\": "\\", t: "\t", n: "\n", r: "\r" })[code]);
              for (const line of lines.slice(1).filter(Boolean).slice(0, fields.failed_files)) {
                const file = decodeCell(line);
                if (!failed.includes(file)) failed.push(file);
              }
            } else {
              const matches = text.match(/[A-Za-z0-9_][A-Za-z0-9_./\\-]*\.(?:rs|gd|ts|tsx|js|mjs|py|go|java|md|json|toml|yml|yaml|css|html)/g) || [];
              for (const match of matches.slice(0, 20)) if (!changed.includes(match)) changed.push(match);
            }
          } else {
            const matches = text.match(/[A-Za-z0-9_][A-Za-z0-9_./\\-]*\.(?:rs|gd|ts|tsx|js|mjs|py|go|java|md|json|toml|yml|yaml|css|html)/g) || [];
            for (const match of matches.slice(0, 20)) {
              if (!changed.includes(match)) changed.push(match);
            }
          }
        }
      }

      if (category === "structure") {
        if (/outline/.test(op.tool)) {
          const match = /file=([^\s]+)/.exec(text);
          pushFile(args.file_path || (match ? match[1] : ""));
        } else {
          for (const line of text.split("\n")) {
            const trimmed = line.trim();
            if (!trimmed || trimmed.startsWith("#") || !trimmed.endsWith(":")) continue;
            pushFile(trimmed.slice(0, -1));
          }
        }
      }

      if (category === "search") {
        for (const line of text.split("\n")) {
          const trimmed = line.trim();
          if (!trimmed || trimmed.startsWith("#")) continue;
          const at = /^@"?([^"]+)"?$/.exec(trimmed);
          if (at) { pushFile(at[1]); continue; }
          const row = trimmed.split("\t")[0];
          if (row && /[./\\][A-Za-z0-9_-]+$/.test(row) && row.length < 200) pushFile(row);
        }
      }

      if (category === "symbol") {
        try {
          const body = JSON.parse(text);
          if (body && body.file) {
            pushFile(body.file);
            symbols.push({ name: String(body.name || args.symbol_name || "?"), file: String(body.file), line: body.start_line });
          }
        } catch { /* compact body */ }
        if (files.length === 0 && args.file_path) pushFile(args.file_path);
        if (symbols.length === 0 && args.symbol_name) symbols.push({ name: String(args.symbol_name), file: String(args.file_path || ""), line: undefined });
      }

      if (category === "chain") {
        let last = null;
        for (const line of text.split("\n")) {
          if (!line.trim() || line.trim().startsWith("#")) continue;
          const hit = /([A-Za-z_$][\w$]*)\s+@"([^"]+)":(\d+)/.exec(line)
            || /([A-Za-z_$][\w$]*)\s+@?"([^"]+)"/.exec(line);
          if (!hit) continue;
          const node = { name: hit[1], file: hit[2], line: hit[3] ? Number(hit[3]) : undefined };
          pushFile(node.file);
          if (!symbols.some((item) => item.name === node.name && item.file === node.file)) symbols.push(node);
          if (last && /^\s+/.test(line)) chains.push({ from: last, to: node });
          last = node;
        }
      }

      for (const file of changed) pushFile(file);
      for (const file of failed) pushFile(file);
      return { category, project, files: files.slice(0, 14), symbols: symbols.slice(0, 18), chains: chains.slice(0, 24), changed: changed.slice(0, 20), failed: failed.slice(0, 20), syncStats };
    }

    /** One node per tool call plus project/file/symbol nodes, with change marks. */
    function buildGraph(ops) {
      const nodes = [];
      const edges = [];
      const byKey = new Map();
      const changedSet = new Set();
      const failedSet = new Set();
      for (const op of ops) {
        const found = entitiesOf(op);
        for (const file of found.changed) {
          changedSet.add(file);
          failedSet.delete(file);
        }
        for (const file of found.failed) {
          failedSet.add(file);
          changedSet.delete(file);
        }
      }
      const add = (node) => {
        const key = node.kind + ":" + node.id;
        if (byKey.has(key)) return byKey.get(key);
        byKey.set(key, node);
        nodes.push(node);
        return node;
      };
      for (const op of ops) {
        const category = toolCategory(op.tool);
        const toolId = "call:" + (op.callId || op.startedAt);
        const tool = add({ id: toolId, kind: "tool", category, label: op.tool, op, at: op.startedAt });
        const found = entitiesOf(op);
        if (found.project) {
          const project = add({ id: "project:" + found.project, kind: "project", category: "lifecycle", label: baseName(found.project), path: found.project });
          edges.push({ from: tool.id, to: project.id, kind: "touch" });
        }
        for (const file of found.files) {
          const node = add({ id: "file:" + file, kind: "file", category: "structure", label: baseName(file), path: file,
            changed: false, failed: false });
          node.failed ||= failedSet.has(file);
          node.changed = !node.failed && (node.changed || changedSet.has(file));
          edges.push({ from: tool.id, to: node.id, kind: found.failed.includes(file) ? "failed" : found.changed.includes(file) ? "change" : "touch" });
        }
        for (const item of found.symbols) {
          const node = add({ id: item.file + "#" + item.name, kind: "symbol", category: "symbol", label: item.name, path: item.file, line: item.line });
          edges.push({ from: tool.id, to: node.id, kind: "touch" });
        }
        for (const chain of found.chains) {
          const fromId = chain.from.file + "#" + chain.from.name;
          const toId = chain.to.file + "#" + chain.to.name;
          if (byKey.has("symbol:" + fromId) && byKey.has("symbol:" + toId)) edges.push({ from: fromId, to: toId, kind: "chain" });
        }
      }
      const seen = new Set();
      const unique = [];
      for (const edge of edges) {
        const key = edge.from + ">" + edge.to + ":" + edge.kind;
        if (seen.has(key)) continue;
        seen.add(key);
        unique.push(edge);
      }
      return {
        nodes,
        edges: unique,
        changed: [...changedSet].filter((file) => !failedSet.has(file)),
        failed: [...failedSet],
      };
    }

    /**
     * Layered flow: projects → calls → files → symbols across flat rows.
     * Rows keep the map dense (no empty halo) and edges short and legible.
     */
    function layout(nodes, edges, width, height) {
      const out = new Map();
      // Calls always sit on a compact centred grid, so hovering never moves them.
      const tools = nodes
        .filter((node) => node.kind === "tool")
        .sort((left, right) => (left.at || 0) - (right.at || 0));
      const projects = nodes.filter((node) => node.kind === "project");
      const details = nodes.filter((node) => node.kind === "file" || node.kind === "symbol");
      const cols = Math.max(1, Math.min(7, Math.ceil(Math.sqrt(Math.max(1, tools.length) * 2))));
      const rows = Math.max(1, Math.ceil(tools.length / cols));
      const gapX = cols === 1 ? 0 : Math.min(196, (width - 180) / (cols - 1));
      const gapY = 92;
      const gridTop = height / 2 - ((rows - 1) * gapY) / 2 + (details.length ? 56 : 0);
      const toolX = new Map();
      tools.forEach((tool, i) => {
        const col = i % cols;
        const row = Math.floor(i / cols);
        const x = width / 2 + (col - (cols - 1) / 2) * gapX;
        const y = gridTop + row * gapY;
        toolX.set(tool.id, x);
        out.set(tool.id, { x, y });
      });
      projects.forEach((project, i) => {
        out.set(project.id, { x: width / 2 + (i - (projects.length - 1) / 2) * 150, y: 56 });
      });
      if (details.length > 0) {
        // Which call brought these details in: fan them around that dot.
        const owner = new Map();
        for (const edge of edges) {
          if (!toolX.has(edge.from)) continue;
          owner.set(edge.to, edge.from);
        }
        const groups = new Map();
        for (const node of details) {
          const id = owner.get(node.id);
          if (!id) continue;
          if (!groups.has(id)) groups.set(id, []);
          groups.get(id).push(node);
        }
        for (const [toolId, list] of groups) {
          const center = out.get(toolId);
          if (!center) continue;
          const files = list.filter((node) => node.kind === "file");
          const symbols = list.filter((node) => node.kind === "symbol");
          files.forEach((node, i) => {
            const angle = -Math.PI / 2 + (i / Math.max(1, files.length)) * Math.PI * 2;
            out.set(node.id, { x: center.x + Math.cos(angle) * 62, y: center.y + 26 + Math.sin(angle) * 46 });
          });
          symbols.forEach((node, i) => {
            const angle = -Math.PI / 2 + ((i + 0.5) / Math.max(1, symbols.length)) * Math.PI * 2;
            out.set(node.id, { x: center.x + Math.cos(angle) * 96, y: center.y + 26 + Math.sin(angle) * 72 });
          });
        }
        for (const node of details) {
          if (out.has(node.id)) continue;
          const i = details.indexOf(node);
          out.set(node.id, { x: width / 2 + ((i % 9) - 4) * 80, y: gridTop + rows * gapY + 40 });
        }
      }
      return out;
    }

    /** SSE subscription with a polling fallback; no busy polling while connected. */
    function useOpsStream(sessionId) {
      const [ops, setOps] = React.useState([]);
      const [problem, setProblem] = React.useState("");
      const [tick, setTick] = React.useState(0);
      const [diag, setDiag] = React.useState(null);
      const [mode, setMode] = React.useState("sse");

      React.useEffect(() => {
        let alive = true;
        let source = null;

        const load = async () => {
          try {
            const body = await call("activity", { session: sessionId });
            if (!alive) return;
            setOps(Array.isArray(body.ops) ? body.ops : []);
            setDiag(body.ledger || null);
            setProblem("");
            setTick(Date.now());
          } catch (error) {
            if (alive) setProblem(error.message);
          }
        };

        const merge = (op) => {
          if (!alive || !op) return;
          setOps((prev) => {
            const next = prev.slice();
            const at = next.findIndex((item) => item.callId && item.callId === op.callId);
            if (at >= 0) next[at] = { ...next[at], ...op };
            else next.push(op);
            next.sort((left, right) => (left.startedAt || 0) - (right.startedAt || 0));
            return next;
          });
          setTick(Date.now());
        };

        load();

        if (typeof EventSource !== "undefined" && sessionId) {
          try {
            const url = new URL(API + "/stream?session=" + encodeURIComponent(sessionId), window.location.href).toString();
            source = new EventSource(url);
            source.onopen = () => { if (alive) { setMode("sse"); setProblem(""); } };
            source.onmessage = (event) => {
              try {
                const payload = JSON.parse(event.data);
                if (payload && payload.type === "op") merge(payload.op);
              } catch { /* ignore malformed frame */ }
            };
            source.onerror = () => { if (alive) setMode("poll"); };
          } catch {
            setMode("poll");
          }
        } else {
          setMode("poll");
        }

        // Safety net only: runs while the stream is closed.
        const guard = setInterval(() => {
          if (!alive) return;
          if (!source || source.readyState === 2) load();
        }, FALLBACK_POLL_MS);

        return () => {
          alive = false;
          clearInterval(guard);
          if (source) source.close();
        };
      }, [sessionId]);

      return { ops, problem, tick, diag, mode };
    }

    function CodeidxChip() {
      const [open, setOpen] = React.useState(false);
      const [status, setStatus] = React.useState(null);
      const rootRef = React.useRef(null);
      React.useEffect(() => {
        let alive = true;
        const read = async () => {
          try { const body = await call("status"); if (alive) setStatus(body); }
          catch (error) { if (alive) setStatus({ error: error.message }); }
        };
        read();
        const timer = setInterval(read, 20000);
        return () => { alive = false; clearInterval(timer); };
      }, []);
      React.useEffect(() => {
        if (!open) return undefined;
        const onDown = (event) => { if (rootRef.current && !rootRef.current.contains(event.target)) setOpen(false); };
        document.addEventListener("mousedown", onDown);
        return () => document.removeEventListener("mousedown", onDown);
      }, [open]);
      const server = (status && status.server) || {};
      const model = status && status.model ? status.model : null;
      const state = status && status.error ? "bad" : server.registered ? "ok" : "warn";
      const count = server.status && server.status.toolCount;
      return h("div", { className: "dci-root", ref: rootRef },
        h("button", {
          type: "button", className: "dci-chip", "data-open": open ? "true" : "false",
          title: "dsh-codeidx MCP（供 AI 使用的代码索引）", onClick: () => setOpen(!open),
        }, h("span", { className: "dci-dot", "data-state": state }), h("span", null, "dsh-codeidx"),
          count ? h("span", { className: "dci-count" }, count + " tools") : null),
        open ? h("div", { className: "dci-panel" },
          h("div", { className: "dci-head" },
            h("span", { className: "dci-dot", "data-state": state }),
            h("span", { className: "dci-title" }, "dsh-codeidx MCP"),
            h("span", { className: "dci-spacer" }),
            h("button", { type: "button", className: "dci-x", onClick: () => setOpen(false) }, "×")),
          h("div", { className: "dci-row" }, h("span", { className: "dci-k" }, "服务"), h("span", { className: "dci-v" }, server.registered ? "已注册（stdio）" : "未注册")),
          h("div", { className: "dci-row" }, h("span", { className: "dci-k" }, "状态"), h("span", { className: "dci-v" }, (server.status && (server.status.state || server.status.status)) || "—")),
          h("div", { className: "dci-row" }, h("span", { className: "dci-k" }, "工具"), h("span", { className: "dci-v" }, count ? count + " 个" : "—")),
          h("div", { className: "dci-row" }, h("span", { className: "dci-k" }, "引擎"), h("span", { className: "dci-v" }, (status && status.binary && status.binary.path) || "—")),
          h("div", { className: "dci-row" }, h("span", { className: "dci-k" }, "嵌入模型"),
            h("span", { className: "dci-v", style: model && model.installed === false ? { color: "#f2c14e" } : null },
              model ? (model.installed ? "已就位" : "未安装（向量检索不可用）") : "—")),
          model && model.installed === false ? h("div", { className: "dci-model-warn" },
            h("div", null, "关键词检索照常可用；装好模型后下一次挂载就会用上向量。"),
            h("div", { className: "dci-muted" }, "一键下载：插件设置页，或 ", h("code", null, model.download.script)),
            h("div", { className: "dci-muted" }, "手动：",
              h("a", { href: model.download.modelscope, target: "_blank", rel: "noreferrer" }, "魔搭"),
              " · ",
              h("a", { href: model.download.huggingface, target: "_blank", rel: "noreferrer" }, "HuggingFace"),
              " → ", h("code", null, model.dir))) : null,
          h("div", { className: "dci-note" }, "Agent 每次挂载、检索、同步的结果都画在「索引」标签页的图里。")) : null);
    }


    function dirOf(value) {
      const text = String(value || "").replace(/\\/g, "/");
      const at = text.lastIndexOf("/");
      return at > 0 ? text.slice(0, at) : ".";
    }

    function percentile(values, q) {
      if (!values.length) return null;
      const sorted = values.slice().sort((a, b) => a - b);
      return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))))];
    }

    function fmtMs(ms) {
      if (ms === null || ms === undefined || !Number.isFinite(ms)) return "—";
      if (ms < 1000) return Math.round(ms) + "ms";
      return (ms / 1000).toFixed(ms < 10000 ? 2 : 1) + "s";
    }

    function opKey(op) { return String(op.callId || op.startedAt || ""); }
    function opState(op) { return op.ok === null || op.ok === undefined ? "run" : op.ok ? "ok" : "bad"; }

    /** 路径归一：去掉 `\\?\` 前缀、统一斜杠、去尾斜杠、小写比较。 */
    function normalizePath(value) {
      return String(value || "")
        .replace(/^\\\\\?\\/, "")
        .replace(/\\/g, "/")
        .replace(/\/+$/, "")
        .toLowerCase();
    }

    /**
     * 一条调用属于哪个项目：优先用工具参数里的 path（mount/sync 自带），
     * 否则看它触及的文件落在哪个已挂载项目的根目录下。
     * @param row 模型行（带 ent）
     * @param roots 已挂载项目根的归一路径，按长度降序
     */
    function projectOfRow(row, roots) {
      if (row.ent && row.ent.project) return normalizePath(row.ent.project);
      const files = row.ent ? row.ent.files.concat(row.ent.changed, row.ent.failed) : [];
      for (const root of roots) {
        if (!root) continue;
        for (const file of files) {
          const path = normalizePath(file);
          if (path === root || path.indexOf(root + "/") === 0) return root;
        }
      }
      return "";
    }

    /**
     * 按时间顺序给每条调用定项目，返回 Map<行 key, 项目根>。
     *
     * 为什么不能只靠路径前缀：`search_code` / `read_symbol` / `get_repo_map` 返回的是
     * **相对路径**（`crates/x/y.rs`），前缀匹配不到任何项目根 → 这些调用会被判成
     * "不属于任何项目"，一选项目星图就只剩一个核心点、文件与符号全丢。
     *
     * 所以按会话时间轴记"当前挂载的项目"：mount/sync 的参数带 path，遇到就更新；
     * 一条调用优先用它自己声明的项目，其次看文件落在哪个根下，最后落到当时挂载的项目。
     */
    function projectTimeline(rows, roots) {
      const owned = new Map();
      let active = "";
      const known = roots.slice();
      for (const row of rows) {
        const declared = row.ent && row.ent.project ? normalizePath(row.ent.project) : "";
        if (declared) {
          active = declared;
          if (!known.includes(declared)) known.push(declared);
        }
        owned.set(row.key, declared || projectOfRow({ ent: { project: "", files: row.ent ? row.ent.files.concat(row.ent.changed, row.ent.failed) : [] } }, known) || active);
      }
      return owned;
    }

    /**
     * View model: every call with its parsed entities, plus deduplicated
     * projects / files / symbols / call-chain edges and their touch history.
     */
    function buildModel(ops) {
      const rows = ops.map((op, i) => ({ op, i, n: op.__n || i + 1, key: opKey(op), cat: toolCategory(op.tool), ent: entitiesOf(op), keys: [] }));
      const files = new Map();
      const symbols = new Map();
      const projects = new Map();
      const chains = [];
      const seenChain = new Set();
      const fileOf = (path) => {
        let file = files.get(path);
        if (!file) {
          file = { key: "file:" + path, kind: "file", path, dir: dirOf(path), name: baseName(path), touches: [], changed: false, failed: false, cats: {} };
          files.set(path, file);
        }
        return file;
      };
      const touch = (entity, row) => {
        if (!entity.touches.includes(row.key)) entity.touches.push(row.key);
        if (!row.keys.includes(entity.key)) row.keys.push(entity.key);
      };
      for (const row of rows) {
        const ent = row.ent;
        if (ent.project) {
          let project = projects.get(ent.project);
          if (!project) {
            project = { key: "project:" + ent.project, kind: "project", path: ent.project, name: baseName(ent.project), touches: [] };
            projects.set(ent.project, project);
          }
          touch(project, row);
        }
        for (const path of ent.files) {
          const file = fileOf(path);
          touch(file, row);
          file.cats[row.cat] = (file.cats[row.cat] || 0) + 1;
        }
        for (const path of ent.changed) {
          const file = fileOf(path);
          file.changed = true;
          file.failed = false;
          touch(file, row);
        }
        for (const path of ent.failed) {
          const file = fileOf(path);
          file.failed = true;
          file.changed = false;
          touch(file, row);
        }
        for (const item of ent.symbols) {
          const key = "sym:" + item.file + "#" + item.name;
          let symbol = symbols.get(key);
          if (!symbol) {
            symbol = { key, kind: "symbol", name: item.name, file: item.file, line: item.line, touches: [] };
            symbols.set(key, symbol);
          }
          if (!symbol.line && item.line) symbol.line = item.line;
          touch(symbol, row);
          if (item.file) fileOf(item.file);
        }
        for (const chain of ent.chains) {
          const from = "sym:" + chain.from.file + "#" + chain.from.name;
          const to = "sym:" + chain.to.file + "#" + chain.to.name;
          const id = from + ">" + to;
          if (seenChain.has(id)) continue;
          seenChain.add(id);
          chains.push({ from, to, op: row.key });
        }
      }
      const entities = new Map();
      for (const map of [projects, files, symbols]) for (const item of map.values()) entities.set(item.key, item);
      return { rows, files, symbols, projects, chains, entities };
    }

    /** 星环统计图与行星轨道布局。 */
    const RING_RATIO = 0.22;
    const RING_MIN = 48;
    const RING_MAX = 150;
    const FILE_GAP = 22;
    const SYMBOL_GAP = 16;
    const BAND_GAP = 18;
    const DIR_PALETTE = [
      "var(--dci-accent-structure, #a78bfa)",
      "var(--dci-accent-search, #4f8cff)",
      "var(--dci-accent-lifecycle, #3ecf8e)",
      "var(--dci-accent-delta, #f2a03d)",
      "var(--dci-accent-symbol, #f2c14e)",
      "var(--dci-accent-lsp, #2dd4bf)",
      "var(--dci-accent-provenance, #f472b6)",
      "var(--dci-accent-chain, #ff7a59)",
      "var(--dci-accent-other, #8a8f98)",
      "#7dd3fc",
      "#c4b5fd",
      "#fb7185",
    ];

    function chartRadius(width, height, outer) {
      const short = Math.min(width, height);
      const preferred = Math.min(RING_MAX, Math.max(RING_MIN, short * RING_RATIO));
      const maxChart = Math.max(32, Math.min(RING_MAX, outer - 60));
      return Math.round(Math.min(preferred, maxChart));
    }

    function circularCapacity(radius, minGap) {
      if (!(radius > 0)) return 0;
      return Math.max(1, Math.floor((Math.PI * 2 * radius) / Math.max(1, minGap)));
    }

    /** 在径向带宽里给 count 颗行星分配轨道；不够放就增道，仍不够就压缩间距。 */
    function allocateBand(count, minGap, laneGap, rStart, rEnd) {
      if (count <= 0) return { radii: [], minGap, laneGap, fits: true };
      const span = Math.max(0, rEnd - rStart);
      const maxLanes = Math.max(1, Math.floor(span / laneGap) + 1);
      for (let lanes = 1; lanes <= maxLanes; lanes += 1) {
        const inner = rEnd - (lanes - 1) * laneGap;
        if (inner <= 0) continue;
        const perLane = circularCapacity(inner, minGap);
        if (perLane > 0 && perLane * lanes >= count) {
          const radii = [];
          for (let i = 0; i < lanes; i += 1) radii.push(rEnd - (lanes - 1 - i) * laneGap);
          return { radii, minGap, laneGap, fits: true };
        }
      }
      const lanes = maxLanes;
      const inner = Math.max(1, rEnd - (lanes - 1) * laneGap);
      const spacing = Math.min(minGap, ((Math.PI * 2 * inner * lanes) / Math.max(1, count)) * 0.95);
      const radii = [];
      for (let i = 0; i < lanes; i += 1) radii.push(rEnd - (lanes - 1 - i) * laneGap);
      return { radii, minGap: Math.max(4, spacing), laneGap, fits: false };
    }

    function bandSpacing(count, radii) {
      if (!count || !radii.length) return 0;
      const lanes = radii.length;
      const inner = radii[0];
      const perLane = Math.ceil(count / lanes);
      const chord = perLane > 1 ? 2 * inner * Math.sin(Math.PI / perLane) : inner * 2;
      const radial = lanes > 1 ? radii[1] - radii[0] : Infinity;
      return Math.min(chord, radial);
    }

    /** 文件带与符号带按数量分带宽，保证两道都不挤。 */
    function splitBands(fileCount, symbolCount, rStart, rEnd) {
      const inner = Math.max(1, rStart);
      const outer = Math.max(inner, rEnd);
      if (fileCount <= 0 && symbolCount <= 0) return { files: null, symbols: null };
      if (symbolCount <= 0) return { files: allocateBand(fileCount, FILE_GAP, FILE_GAP, inner, outer), symbols: null };
      if (fileCount <= 0) return { files: null, symbols: allocateBand(symbolCount, SYMBOL_GAP, SYMBOL_GAP, inner, outer) };
      const span = outer - inner;
      const gap = Math.min(BAND_GAP, Math.max(8, span * 0.18));
      if (span <= gap + FILE_GAP + SYMBOL_GAP) {
        const half = Math.max(1, (span - gap) / 2);
        return {
          files: allocateBand(fileCount, FILE_GAP, Math.max(8, Math.min(FILE_GAP, half)), inner, inner + half),
          symbols: allocateBand(symbolCount, SYMBOL_GAP, Math.max(8, Math.min(SYMBOL_GAP, half)), inner + half + gap, outer),
        };
      }
      const desired = fileCount / (fileCount + symbolCount);
      let best = null;
      for (let fileEnd = inner + FILE_GAP; fileEnd <= outer - gap - SYMBOL_GAP; fileEnd += 3) {
        const files = allocateBand(fileCount, FILE_GAP, FILE_GAP, inner, fileEnd);
        const symbols = allocateBand(symbolCount, SYMBOL_GAP, SYMBOL_GAP, fileEnd + gap, outer);
        if (!files.fits || !symbols.fits) continue;
        const ratio = (fileEnd - inner) / Math.max(1, span);
        const score = Math.abs(ratio - desired);
        if (!best || score < best.score) best = { files, symbols, score };
      }
      if (best) return { files: best.files, symbols: best.symbols };
      const split = inner + Math.max(FILE_GAP, Math.min(span - gap - SYMBOL_GAP, span * desired));
      return {
        files: allocateBand(fileCount, FILE_GAP, FILE_GAP, inner, split),
        symbols: allocateBand(symbolCount, SYMBOL_GAP, SYMBOL_GAP, split + gap, outer),
      };
    }

    /** 按轨道均匀铺开：每条轨道独立等分整圈，避免首尾接缝处挤在一起。 */
    function placeOnOrbits(items, radii, pos, cx, cy) {
      if (!items.length || !radii.length) return;
      const lanes = radii.length;
      for (let lane = 0; lane < lanes; lane += 1) {
        const list = [];
        for (let i = lane; i < items.length; i += lanes) list.push(items[i]);
        const n = list.length;
        if (!n) continue;
        const phase = -Math.PI / 2 + (lane / lanes) * ((Math.PI * 2) / n);
        for (let k = 0; k < n; k += 1) {
          const a = phase + ((k + 0.5) * Math.PI * 2) / n;
          const r = radii[lane];
          pos.set(list[k].key, { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, a, r, lane });
        }
      }
    }

    /**
     * Star map: the ring is a polar statistical chart.
     *
     * 中心项目；目录按文件占比画成占比圆弧（圆环即统计图）；文件与符号各占
     * 若干同心轨道，轨道内按整圈均匀等分，行星不再堆在一条环上。
     */
    function radialLayout(model, size) {
      const box = typeof size === "number" ? { w: size, h: size } : (size || { w: 900, h: 560 });
      const w = Math.max(240, Number(box.w) || 900);
      const h = Math.max(200, Number(box.h) || 560);
      const cx = w / 2;
      const cy = h / 2;
      const outer = Math.max(64, Math.min(w / 2 - 44, h / 2 - 32, 340));
      const baseR1 = chartRadius(w, h, outer);
      const R2 = Math.round(outer);
      const pos = new Map();
      const files = [...model.files.values()].sort((a, b) => String(a.dir).localeCompare(String(b.dir)) || String(a.name).localeCompare(String(b.name)));
      const totalFiles = files.length;
      const step = totalFiles > 0 ? (Math.PI * 2) / totalFiles : 0;
      const dirs = [];
      if (totalFiles > 0) {
        for (let i = 0; i < files.length; i += 1) {
          const dir = files[i].dir;
          const last = dirs[dirs.length - 1];
          if (!last || last.dir !== dir) dirs.push({ dir, start: i, count: 0 });
          dirs[dirs.length - 1].count += 1;
        }
      }
      const arcs = dirs.map((entry, index) => {
        const span = entry.count * step;
        const pad = dirs.length > 1 ? Math.min(step * 0.22, 0.035) : 0;
        return {
          dir: entry.dir,
          a0: -Math.PI / 2 + entry.start * step + pad,
          a1: -Math.PI / 2 + (entry.start + entry.count) * step - pad,
          count: entry.count,
          pct: totalFiles > 0 ? (100 * entry.count) / totalFiles : 0,
          color: DIR_PALETTE[index % DIR_PALETTE.length],
        };
      });
      const symbols = [...model.symbols.values()].sort((a, b) => String(a.file).localeCompare(String(b.file)) || String(a.name).localeCompare(String(b.name)));
      // 局部数据密度过高时把目录环向内收缩，把径向空间让给行星轨道。
      const planFor = (ringR) => {
        const gap = Math.min(28, Math.max(16, (outer - ringR) * 0.28));
        const start = ringR + gap;
        const plan = splitBands(files.length, symbols.length, start, outer);
        const fits = (!plan.files || plan.files.fits) && (!plan.symbols || plan.symbols.fits);
        return { gap, start, plan, fits };
      };
      let R1 = baseR1;
      let ringPlan = planFor(R1);
      if (!ringPlan.fits) {
        for (let candidate = R1 - 6; candidate >= 34; candidate -= 6) {
          const next = planFor(candidate);
          R1 = candidate;
          ringPlan = next;
          if (next.fits) break;
        }
        if (!ringPlan.fits && R1 > 34) {
          ringPlan = planFor(34);
          R1 = 34;
        }
      }
      const ringGap = ringPlan.gap;
      const innerStart = ringPlan.start;
      const split = ringPlan.plan;
      const fileRadii = split.files ? split.files.radii : [];
      const symbolRadii = split.symbols ? split.symbols.radii : [];
      placeOnOrbits(files, fileRadii, pos, cx, cy);
      placeOnOrbits(symbols, symbolRadii, pos, cx, cy);
      const projects = [...model.projects.values()];
      const count = projects.length;
      let projectR = count <= 1 ? 15 : 10;
      if (count <= 1) {
        projects.forEach((project) => pos.set(project.key, { x: cx, y: cy, a: 0 }));
      } else {
        const minGap = 2 * projectR + 8;
        const cap = Math.max(R1 * 0.62, minGap * 1.2);
        const ideal = (minGap * count) / (2 * Math.PI);
        if (ideal <= cap) {
          const ring = Math.max(ideal, minGap * 1.15);
          projects.forEach((project, i) => {
            const a = -Math.PI / 2 + (i / count) * Math.PI * 2;
            pos.set(project.key, { x: cx + Math.cos(a) * ring, y: cy + Math.sin(a) * ring, a: 0 });
          });
        } else {
          projectR = Math.max(5, Math.round(projectR * 0.7));
          const cell = 2 * projectR + 6;
          const cols = Math.ceil(Math.sqrt(count));
          const rows = Math.ceil(count / cols);
          projects.forEach((project, i) => {
            const col = i % cols;
            const row = Math.floor(i / cols);
            pos.set(project.key, {
              x: cx + (col - (cols - 1) / 2) * cell,
              y: cy + (row - (rows - 1) / 2) * cell,
              a: 0,
            });
          });
        }
      }
      return {
        pos, arcs, dirs, cx, cy, w, h, R1, R2, Rchart: R1, outer, projectR, ringInset: Math.max(0, baseR1 - R1), ringGap,
        orbits: { files: fileRadii, symbols: symbolRadii },
        spacing: { files: bandSpacing(files.length, fileRadii), symbols: bandSpacing(symbols.length, symbolRadii) },
        fits: { files: !split.files || split.files.fits, symbols: !split.symbols || split.symbols.fits },
      };
    }

    function arcPath(cx, cy, r, a0, a1) {
      const end = Math.min(a1, a0 + Math.PI * 2 - 0.0005);
      const large = end - a0 > Math.PI ? 1 : 0;
      return "M " + (cx + Math.cos(a0) * r) + " " + (cy + Math.sin(a0) * r)
        + " A " + r + " " + r + " 0 " + large + " 1 " + (cx + Math.cos(end) * r) + " " + (cy + Math.sin(end) * r);
    }

    function dominantCat(cats) {
      let best = "structure";
      let max = -1;
      for (const id of Object.keys(cats || {})) if (cats[id] > max) { max = cats[id]; best = id; }
      return best;
    }

    /** Which entity keys light up for the current focus. */
    function litSet(model, focus) {
      const set = new Set();
      if (!focus) return set;
      if (focus.type === "op") {
        const row = model.rows.find((item) => item.key === focus.id);
        if (row) for (const key of row.keys) set.add(key);
        return set;
      }
      if (focus.type === "cat") {
        for (const row of model.rows) if (row.cat === focus.id) for (const key of row.keys) set.add(key);
        return set;
      }
      if (focus.type === "dir") {
        for (const file of model.files.values()) {
          if (file.dir !== focus.id) continue;
          set.add(file.key);
          for (const symbol of model.symbols.values()) if (symbol.file === file.path) set.add(symbol.key);
        }
        return set;
      }
      set.add(focus.id);
      const entity = model.entities.get(focus.id);
      if (!entity) return set;
      if (entity.kind === "file") for (const symbol of model.symbols.values()) if (symbol.file === entity.path) set.add(symbol.key);
      if (entity.kind === "symbol") {
        set.add("file:" + entity.file);
        for (const chain of model.chains) {
          if (chain.from === entity.key) set.add(chain.to);
          if (chain.to === entity.key) set.add(chain.from);
        }
      }
      return set;
    }

    /**
     * 观测一个盒子的像素尺寸。星图必须按**真实像素**布局才能居中：
     * 固定 900×900 的 viewBox 配合 preserveAspectRatio="meet"，在非正方形舞台里会被
     * 等比缩小后留白，看起来就是"没居中"。
     */
    function useBoxSize(ref, fallback) {
      const [box, setBox] = React.useState(fallback);
      React.useEffect(() => {
        const node = ref.current;
        if (!node) return undefined;
        const read = () => {
          const w = Math.round(node.clientWidth || 0);
          const h = Math.round(node.clientHeight || 0);
          if (w <= 0 || h <= 0) return;
          setBox((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
        };
        read();
        if (typeof ResizeObserver === "function") {
          const observer = new ResizeObserver(read);
          observer.observe(node);
          return () => observer.disconnect();
        }
        if (typeof window !== "undefined" && window.addEventListener) {
          window.addEventListener("resize", read);
          return () => window.removeEventListener("resize", read);
        }
        return undefined;
      }, []);
      return box;
    }

    function StarMap({ model, focus, hover, onPick, onHover, resetKey, size }) {
      const width = Math.max(240, (size && size.w) || 900);
      const height = Math.max(200, (size && size.h) || 560);
      const [view, setView] = React.useState({ x: 0, y: 0, k: 1 });
      const [pan, setPan] = React.useState(false);
      const drag = React.useRef(null);
      const dragged = React.useRef(false);
      const geo = React.useMemo(() => radialLayout(model, { w: width, h: height }), [model, width, height]);
      // 切换项目时把平移/缩放复位：否则沿用上一个项目的视角，新项目看起来"没居中"。
      React.useEffect(() => { setView({ x: 0, y: 0, k: 1 }); }, [resetKey]);
      const active = hover || focus;
      const focusDir = focus && focus.type === "dir" ? focus.id : null;
      const hoverDir = hover && hover.type === "dir" ? hover.id : null;
      const activeDir = focusDir || hoverDir;
      const lit = React.useMemo(() => litSet(model, active), [model, active && active.type, active && active.id]);
      const any = lit.size > 0;
      const currentEnt = active && active.type === "ent" ? active.id : null;
      const { pos, arcs, cx, cy, R1, R2, projectR } = geo;
      const chartR = geo.Rchart || R1;
      const fileOrbits = (geo.orbits && geo.orbits.files) || [];
      const symbolOrbits = (geo.orbits && geo.orbits.symbols) || [];
      const fileScale = Math.min(1, Math.max(0.32, ((geo.spacing && geo.spacing.files) || 22) / 18));
      const symbolScale = Math.min(1, Math.max(0.32, ((geo.spacing && geo.spacing.symbols) || 16) / 14));
      const shapes = [];
      const entityHits = [];
      const entityShapes = [];
      const pushHit = (node, label) => {
        entityHits.push(node);
        entityShapes.push(h("circle", {
          key: "hit:" + node.id, cx: node.x, cy: node.y, r: node.hit,
          fill: "transparent", style: { cursor: "pointer" },
        }, label ? h("title", null, label) : null));
      };

      // 极坐标网格：同心轨道、径向刻度与整个 360° 的刻度环。
      shapes.push(h("circle", { key: "grid-outer", cx, cy, r: R2, fill: "none", stroke: "var(--dsw-alias-border-l2)", strokeWidth: 1, strokeOpacity: 0.32, strokeDasharray: "2 6" }));
      fileOrbits.forEach((r, i) => shapes.push(h("circle", { key: "orbit:f" + i, cx, cy, r, fill: "none", stroke: "var(--dsw-alias-border-l2)", strokeWidth: 1, strokeOpacity: 0.24, strokeDasharray: "1 5" })));
      symbolOrbits.forEach((r, i) => shapes.push(h("circle", { key: "orbit:s" + i, cx, cy, r, fill: "none", stroke: "var(--dsw-alias-border-l2)", strokeWidth: 1, strokeOpacity: 0.24, strokeDasharray: "1 5" })));
      for (let i = 0; i < 12; i += 1) {
        const a = -Math.PI / 2 + (i / 12) * Math.PI * 2;
        const major = i % 3 === 0;
        shapes.push(h("line", {
          key: "spoke:" + i,
          x1: cx + Math.cos(a) * (chartR + 18), y1: cy + Math.sin(a) * (chartR + 18),
          x2: cx + Math.cos(a) * R2, y2: cy + Math.sin(a) * R2,
          stroke: "var(--dsw-alias-border-l2)", strokeWidth: major ? 1 : 0.6,
          strokeOpacity: major ? 0.22 : 0.12, strokeDasharray: major ? undefined : "1 5",
        }));
      }
      shapes.push(h("circle", { key: "ring-track", cx, cy, r: chartR, fill: "none", stroke: "var(--dsw-alias-border-l2)", strokeWidth: 14, strokeOpacity: 0.42 }));
      for (let i = 0; i < 24; i += 1) {
        const a = -Math.PI / 2 + (i / 24) * Math.PI * 2;
        const major = i % 6 === 0;
        shapes.push(h("line", {
          key: "tick:" + i,
          x1: cx + Math.cos(a) * (chartR + 9), y1: cy + Math.sin(a) * (chartR + 9),
          x2: cx + Math.cos(a) * (chartR + (major ? 17 : 13)), y2: cy + Math.sin(a) * (chartR + (major ? 17 : 13)),
          stroke: "var(--dsw-alias-label-tertiary)", strokeWidth: major ? 1.2 : 0.8, strokeOpacity: major ? 0.55 : 0.32,
        }));
      }
      for (const arc of arcs) {
        const span = arc.a1 - arc.a0;
        const name = arc.dir === "." ? "./" : arc.dir.split("/").slice(-2).join("/") + "/";
        const focused = focusDir === arc.dir;
        const hovered = hoverDir === arc.dir;
        // 选中/悬停扇区径向生长：向内和向外同时增厚，细小且密集的扇区也更容易看和点。
        const grow = focused ? 8 : hovered ? 5 : 0;
        const width = 14 + grow * 2;
        const dimmed = activeDir !== null && activeDir !== arc.dir;
        const title = name + " · " + arc.count + " 文件 · " + Math.round(arc.pct) + "%"
          + (focused ? " · 已选中（再点取消）" : " · 点击选中");
        const label = span >= 0.42 && chartR >= 64 ? (() => {
          const mid = (arc.a0 + arc.a1) / 2;
          const labelR = Math.max(10, chartR - Math.min(26, Math.max(12, chartR * 0.28)) - grow);
          const lx = cx + Math.cos(mid) * labelR;
          const ly = cy + Math.sin(mid) * labelR;
          return h("text", {
            key: "arcp:" + arc.dir, x: lx, y: ly, fontSize: 9, fontWeight: 600,
            textAnchor: "middle", dominantBaseline: "middle",
            fill: focused || hovered ? "var(--dsw-alias-label-primary)" : "var(--dsw-alias-label-secondary)",
            style: { pointerEvents: "none", fontVariantNumeric: "tabular-nums" },
          }, Math.round(arc.pct) + "%");
        })() : null;
        shapes.push(h("g", {
          key: "arcg:" + arc.dir,
          style: { cursor: "pointer" },
          onMouseEnter: () => onHover({ type: "dir", id: arc.dir }),
          onMouseLeave: () => onHover(null),
          onClick: (event) => {
            if (dragged.current) {
              dragged.current = false;
              event.stopPropagation();
              return;
            }
            event.stopPropagation();
            onPick({ type: "dir", id: arc.dir });
          },
        },
          h("path", {
            key: "archit:" + arc.dir,
            d: arcPath(cx, cy, chartR, arc.a0, arc.a1),
            fill: "none", stroke: "transparent", strokeWidth: Math.max(26, width + 6), strokeLinecap: "butt",
            style: { pointerEvents: "stroke" },
          }, h("title", null, title)),
          h("path", {
            key: "arc:" + arc.dir,
            d: arcPath(cx, cy, chartR, arc.a0, arc.a1),
            fill: "none", stroke: arc.color, strokeWidth: width, strokeLinecap: "butt",
            opacity: dimmed ? 0.38 : focused ? 1 : hovered ? 0.98 : 0.88,
            style: { pointerEvents: "none", transition: "stroke-width .16s ease, opacity .16s ease" },
          }),
          label));
      }

      for (const symbol of model.symbols.values()) {
        const a = pos.get(symbol.key);
        const b = pos.get("file:" + symbol.file);
        if (!a || !b) continue;
        const on = !any || (lit.has(symbol.key) && lit.has("file:" + symbol.file));
        shapes.push(h("line", {
          key: "own:" + symbol.key, x1: b.x, y1: b.y, x2: a.x, y2: a.y,
          stroke: "var(--dci-accent-symbol, #f2c14e)", strokeWidth: 0.7, strokeOpacity: on ? 0.24 : 0.05,
        }));
      }

      if (active && active.type === "op") {
        const row = model.rows.find((item) => item.key === active.id);
        if (row) {
          for (const key of row.keys) {
            const p = pos.get(key);
            if (!p || key.indexOf("project:") === 0) continue;
            shapes.push(h("line", {
              key: "probe:" + key, x1: cx, y1: cy, x2: p.x, y2: p.y,
              stroke: COLOR[row.cat], strokeWidth: 1.2, strokeOpacity: 0.7, strokeDasharray: "1 3",
            }));
          }
        }
      }

      for (const chain of model.chains) {
        const a = pos.get(chain.from);
        const b = pos.get(chain.to);
        if (!a || !b) continue;
        const on = !any || (lit.has(chain.from) && lit.has(chain.to));
        const qx = cx + ((a.x + b.x) / 2 - cx) * 0.35;
        const qy = cy + ((a.y + b.y) / 2 - cy) * 0.35;
        shapes.push(h("path", {
          key: "ch:" + chain.from + ">" + chain.to,
          d: "M " + a.x + " " + a.y + " Q " + qx + " " + qy + " " + b.x + " " + b.y,
          fill: "none", stroke: "var(--dci-accent-chain, #ff7a59)",
          strokeWidth: on && any ? 1.8 : 1.1, strokeOpacity: on ? 0.75 : 0.06, markerEnd: "url(#dci-arrow)",
        }));
      }

      const maxTouch = Math.max(1, ...[...model.files.values()].map((file) => file.touches.length));
      const sideRoom = Math.max(0, width / 2 - R2);
      const labelFiles = model.files.size <= 16 && sideRoom >= 100;
      const labelSyms = model.symbols.size <= 8 && sideRoom >= 100;
      const roomChars = Math.max(4, Math.floor((sideRoom - 16) / 6));
      const labelLimit = Math.min(roomChars, width < 420 ? 10 : width < 640 ? 16 : 22);
      const shortLabel = (name, prefix) => {
        const text = (prefix || "") + name;
        return text.length > labelLimit ? text.slice(0, Math.max(1, labelLimit - 1)) + "…" : text;
      };
      const labelSpot = (p, rad, text, fontSize) => {
        const margin = 8;
        const approxW = Math.max(8, String(text).length * fontSize * 0.62);
        const cos = Math.cos(p.a);
        const sin = Math.sin(p.a);
        if (Math.abs(cos) >= 0.45) {
          let anchor = cos < 0 ? "end" : "start";
          let x = p.x + cos * (rad + 6);
          if (anchor === "start" && x + approxW > width - margin) {
            anchor = "end";
            x = p.x - Math.abs(cos) * (rad + 6) - 2;
          } else if (anchor === "end" && x - approxW < margin) {
            anchor = "start";
            x = p.x + Math.abs(cos) * (rad + 6) + 2;
          }
          if (anchor === "start") x = Math.max(margin, Math.min(width - margin - approxW, x));
          else x = Math.min(width - margin, Math.max(margin + approxW, x));
          const y = Math.max(margin + 4, Math.min(height - margin, p.y + 3));
          return { x, y, anchor };
        }
        let y = p.y + (sin < 0 ? -(rad + 7) : rad + 13);
        if (sin < 0 && y < margin + 8) y = p.y + rad + 13;
        else if (sin >= 0 && y > height - margin) y = p.y - (rad + 7);
        y = Math.max(margin + 4, Math.min(height - margin, y));
        const half = Math.min(approxW / 2, Math.max(0, width / 2 - margin));
        const x = Math.max(margin + half, Math.min(width - margin - half, p.x));
        return { x, y, anchor: "middle" };
      };

      for (const file of model.files.values()) {
        const p = pos.get(file.key);
        if (!p) continue;
        const on = !any || lit.has(file.key);
        const selected = focus && focus.id === file.key;
        const color = file.failed ? "var(--dci-bad, #ef6461)" : file.changed ? "var(--dci-accent-delta, #f2a03d)" : COLOR[dominantCat(file.cats)] || "var(--dci-accent-structure, #a78bfa)";
        const r = (3.2 + Math.sqrt(file.touches.length / maxTouch) * 5.2) * fileScale;
        if (file.changed || file.failed) {
          entityShapes.push(h("circle", {
            key: "dr:" + file.key, cx: p.x, cy: p.y, r: r + 4, fill: "none",
            stroke: file.failed ? "var(--dci-bad, #ef6461)" : "var(--dci-accent-delta, #f2a03d)",
            strokeOpacity: on ? 0.6 : 0.1, strokeDasharray: "2 2", style: { pointerEvents: "none" },
          }));
        }
        // 选中态只加亮描边，不改半径：半径一变，命中区跟着变，鼠标贴边就会抖。
        entityShapes.push(h("circle", {
          key: "f:" + file.key, cx: p.x, cy: p.y, r,
          fill: color, fillOpacity: on ? 0.9 : 0.12,
          stroke: selected ? "var(--dsw-alias-label-primary)" : "var(--dsw-alias-bg-layer-1)",
          strokeWidth: selected ? 2 : 1.2, style: { pointerEvents: "none" },
        }));
        const label = shortLabel(file.name, file.failed ? "! " : file.changed ? "Δ " : "");
        if (labelFiles || currentEnt === file.key) {
          const spot = labelSpot(p, r, label, 9.5);
          entityShapes.push(h("text", {
            key: "fl:" + file.key, x: spot.x, y: spot.y, fontSize: 9.5, dominantBaseline: "middle",
            textAnchor: spot.anchor,
            fill: file.failed ? "var(--dci-bad, #ef6461)" : file.changed ? "var(--dci-accent-delta, #f2a03d)" : "var(--dsw-alias-label-secondary)",
            fillOpacity: on ? 1 : 0.18,
            fontFamily: "var(--ds-font-family-code, monospace)", style: { pointerEvents: "none" },
          }, label));
        }
        const fileSpacing = (geo.spacing && geo.spacing.files) || 22;
        pushHit({ id: file.key, x: p.x, y: p.y, hit: Math.max(2, Math.min(r + 5, fileSpacing / 2)) }, file.path + (file.failed ? " · 同步失败" : file.changed ? " · 增量改动" : " · " + file.touches.length + " 次调用"));
      }

      for (const symbol of model.symbols.values()) {
        const p = pos.get(symbol.key);
        if (!p) continue;
        const on = !any || lit.has(symbol.key);
        const selected = focus && focus.id === symbol.key;
        const s = 4.2 * symbolScale;
        entityShapes.push(h("rect", {
          key: "s:" + symbol.key, x: p.x - s, y: p.y - s, width: s * 2, height: s * 2, rx: 1.5,
          transform: "rotate(45 " + p.x + " " + p.y + ")",
          fill: selected ? "var(--dci-accent-symbol, #f2c14e)" : "var(--dsw-alias-bg-layer-1)",
          stroke: "var(--dci-accent-symbol, #f2c14e)", strokeWidth: selected ? 2.2 : 1.6,
          strokeOpacity: on ? 1 : 0.15, style: { pointerEvents: "none" },
        }));
        const symbolLabel = shortLabel(symbol.name, "");
        if (labelSyms || currentEnt === symbol.key) {
          const spot = labelSpot(p, s, symbolLabel, 10);
          entityShapes.push(h("text", {
            key: "sl:" + symbol.key, x: spot.x, y: spot.y, fontSize: 10, dominantBaseline: "middle", textAnchor: spot.anchor,
            fill: "var(--dci-accent-symbol, #f2c14e)", fillOpacity: on ? 1 : 0.15,
            fontFamily: "var(--ds-font-family-code, monospace)", style: { pointerEvents: "none" },
          }, symbolLabel));
        }
        const symbolSpacing = (geo.spacing && geo.spacing.symbols) || 16;
        pushHit({ id: symbol.key, x: p.x, y: p.y, hit: Math.max(2, Math.min(s + 4, symbolSpacing / 2)) }, symbol.name + " · " + symbol.file + (symbol.line ? ":" + symbol.line : ""));
      }

      const projects = [...model.projects.values()];
      entityShapes.push(h("circle", { key: "core-glow", cx, cy, r: Math.round(Math.min(42, chartR * 0.36)), fill: "url(#dci-core)", style: { pointerEvents: "none" } }));
      if (projects.length === 0) {
        entityShapes.push(h("text", { key: "core-none", x: cx, y: cy + 4, textAnchor: "middle", fontSize: 11, fill: "var(--dsw-alias-label-tertiary)", style: { pointerEvents: "none" } }, "未挂载项目"));
      }
      for (const project of projects) {
        const p = pos.get(project.key);
        entityShapes.push(h("circle", {
          key: "p:" + project.key, cx: p.x, cy: p.y, r: projectR, fill: "var(--dci-accent-lifecycle, #3ecf8e)",
          fillOpacity: !any || lit.has(project.key) ? 0.95 : 0.3,
          stroke: "var(--dsw-alias-bg-layer-1)", strokeWidth: 2, style: { pointerEvents: "none" },
        }));
        if (projects.length === 1) {
          entityShapes.push(h("text", {
            key: "pl:" + project.key, x: p.x, y: p.y + 32, textAnchor: "middle", fontSize: 12, fontWeight: 600,
            fill: "var(--dsw-alias-label-primary)", fontFamily: "var(--ds-font-family-code, monospace)", style: { pointerEvents: "none" },
          }, project.name));
        } else {
          entityShapes.push(h("title", { key: "pt:" + project.key }, project.name));
        }
        pushHit({ id: project.key, x: p.x, y: p.y, hit: projectR + 10 }, project.name);
      }

      const localPoint = (event) => {
        const node = event.currentTarget;
        if (!node || typeof node.getScreenCTM !== "function" || typeof DOMPoint !== "function") return null;
        const matrix = node.getScreenCTM();
        if (!matrix) return null;
        const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
        return Number.isFinite(point.x) && Number.isFinite(point.y) ? { x: point.x, y: point.y } : null;
      };
      const entityAt = (event) => {
        const point = localPoint(event);
        if (!point) return null;
        let best = null;
        let bestDist = Infinity;
        for (const node of entityHits) {
          const dist = Math.hypot(point.x - node.x, point.y - node.y);
          if (dist <= node.hit && dist < bestDist) { best = node; bestDist = dist; }
        }
        return best;
      };

      shapes.push(h("g", {
        key: "entities",
        onMouseMove: (event) => {
          const node = entityAt(event);
          onHover(node ? { type: "ent", id: node.id } : null);
        },
        onMouseLeave: () => onHover(null),
        onClick: (event) => {
          if (dragged.current) {
            dragged.current = false;
            event.stopPropagation();
            return;
          }
          const node = entityAt(event);
          if (!node) return;
          event.stopPropagation();
          onPick({ type: "ent", id: node.id });
        },
      }, entityShapes));

      // React 的 onWheel 是 passive 监听：在里面 preventDefault() 不生效，滚轮会
      // 一边缩放星图、一边把外层容器滚走。自己挂非 passive 的监听，并让滚动链止步于舞台。
      const svgRef = React.useRef(null);
      React.useEffect(() => {
        const node = svgRef.current;
        if (!node || typeof node.addEventListener !== "function") return undefined;
        const onNativeWheel = (event) => {
          event.preventDefault();
          const factor = event.deltaY > 0 ? 0.9 : 1.1;
          setView((prev) => ({ ...prev, k: Math.min(4, Math.max(0.4, prev.k * factor)) }));
        };
        node.addEventListener("wheel", onNativeWheel, { passive: false });
        return () => node.removeEventListener("wheel", onNativeWheel);
      }, []);
      const onDown = (event) => {
        dragged.current = false;
        drag.current = { x: event.clientX, y: event.clientY, vx: view.x, vy: view.y, moved: false };
        setPan(true);
      };
      const onMove = (event) => {
        const d = drag.current;
        if (!d) return;
        const dx = event.clientX - d.x;
        const dy = event.clientY - d.y;
        if (!d.moved && Math.hypot(dx, dy) < 4) return;
        d.moved = true;
        dragged.current = true;
        setView((prev) => ({ ...prev, x: d.vx + dx, y: d.vy + dy }));
      };
      const onUp = () => { drag.current = null; setPan(false); };
      const t = "translate(" + (cx + view.x) + " " + (cy + view.y) + ")"
        + " scale(" + view.k + ") translate(" + -cx + " " + -cy + ")";
      const dirStats = arcs.map((arc) => ({
        ...arc,
        name: arc.dir === "." ? "./" : arc.dir.split("/").slice(-2).join("/") + "/",
      })).sort((a, b) => b.count - a.count || String(a.dir).localeCompare(String(b.dir)));
      const legendRows = dirStats.slice(0, 6).map((arc) => h("button", {
        key: "dl:" + arc.dir,
        type: "button",
        className: "dci-star-legend-row",
        "data-on": focusDir === arc.dir ? "true" : "false",
        "data-hover": hoverDir === arc.dir ? "true" : "false",
        title: arc.dir + " · " + arc.count + " 文件 · 点击选中目录",
        onClick: () => onPick({ type: "dir", id: arc.dir }),
        onPointerEnter: () => onHover({ type: "dir", id: arc.dir }),
        onPointerLeave: () => onHover(null),
      },
        h("span", { className: "sw", style: { background: arc.color } }),
        h("span", { className: "nm" }, arc.name),
        h("span", { className: "v" }, arc.count + " · " + Math.round(arc.pct) + "%")));
      if (dirStats.length > 6) legendRows.push(h("div", { key: "dl:more", className: "more" }, "+" + (dirStats.length - 6) + " 个目录"));
      // 图例贴着左上角：按圆环在左上区域的实际占用决定是否显示，避免小面板里盖住圆环。
      const legendRight = 232;
      const legendBottom = 150;
      const dyLegend = Math.abs(cy - legendBottom);
      const circleHalf = dyLegend < R2 ? Math.sqrt(R2 * R2 - dyLegend * dyLegend) : 0;
      const legendFits = width >= 640 && height >= 320
        && (cx - R2 >= legendRight || cy - R2 >= legendBottom || cx - circleHalf >= legendRight);
      const compact = width < 520 || height < 280;
      const showLegend = !compact && legendFits && dirStats.length > 0;
      const showLongHint = !compact && width >= 560;

      return h("div", { style: { position: "absolute", inset: 0 } },
        h("svg", {
          ref: svgRef,
          viewBox: "0 0 " + width + " " + height,
          preserveAspectRatio: "xMidYMid meet",
          "data-pan": pan ? "true" : "false",
          "data-size": width + "x" + height,
          onMouseDown: onDown, onMouseMove: onMove, onMouseUp: onUp, onMouseLeave: onUp, onDoubleClick: () => setView({ x: 0, y: 0, k: 1 }),
          onClick: () => {
            if (dragged.current) { dragged.current = false; return; }
            onPick(null);
          } },
          h("defs", null,
            h("radialGradient", { id: "dci-core" }, h("stop", { offset: "0%", stopColor: "var(--dci-accent-lifecycle, #3ecf8e)", stopOpacity: 0.18 }), h("stop", { offset: "100%", stopColor: "var(--dci-accent-lifecycle, #3ecf8e)", stopOpacity: 0 })),
            h("marker", { id: "dci-arrow", viewBox: "0 0 10 10", refX: 9, refY: 5, markerWidth: 5, markerHeight: 5, orient: "auto-start-reverse" },
              h("path", { d: "M 0 0 L 10 5 L 0 10 z", fill: "var(--dci-accent-chain, #ff7a59)" }))),
          h("g", { transform: t }, shapes)),
        // 规模统计挪到面板右上角：环下方留给图形本体，不再压一行文字。
        h("div", { className: "dci-map-stats", title: "当前视图的规模" },
          projects.length > 1 ? h("span", null, h("b", null, String(projects.length)), "项目") : null,
          h("span", null, h("b", null, String(model.files.size)), "文件"),
          h("span", null, h("b", null, String(model.symbols.size)), "符号"),
          h("span", null, h("b", null, String(model.chains.length)), "链路")),
        showLegend
          ? h("div", { className: "dci-star-legend", title: "星环按目录占比分段，行星沿轨道均匀分布" },
            h("div", { className: "t" }, "目录占比 · " + model.files.size + " 文件"),
            legendRows)
          : null,
        h("div", { className: "dci-hint" },
          h("button", {
            type: "button",
            className: "dci-recenter",
            title: "把星图复位到居中（也可以双击舞台）",
            onClick: (event) => { event.stopPropagation(); setView({ x: 0, y: 0, k: 1 }); },
          }, "⌖ 居中"),
          showLongHint ? " ● 文件  ◆ 符号  ⌒ 目录占比（点击选中） · 滚轮缩放 · 拖动平移 · 双击复位 · 悬停高亮 · 点击固定" : ""));
    }

/** 泳道下方的类别统计柱状图：每个类别的调用数（柱高）与总耗时（细条）。 */
    function CategoryBars({ rows }) {
      const stats = CATEGORIES
        .map((cat) => {
          const list = rows.filter((row) => row.cat === cat.id);
          const ms = list.reduce((sum, row) => sum + (typeof row.op.ms === "number" ? row.op.ms : 0), 0);
          return { cat, count: list.length, ms, failed: list.filter((row) => row.op.ok === false).length };
        })
        .filter((item) => item.count > 0);
      if (stats.length === 0) return null;

      const W = 1000;
      const H = 132;
      const BASE = 96;
      const TOP = 22;
      const maxCount = Math.max(1, ...stats.map((item) => item.count));
      const maxMs = Math.max(1, ...stats.map((item) => item.ms));
      const slot = (W - 24) / stats.length;
      const barW = Math.min(64, slot * 0.56);
      const shapes = [];

      shapes.push(h("text", { key: "cb-title", x: 12, y: 14, fontSize: 10.5, fill: "var(--dsw-alias-label-tertiary)", letterSpacing: ".4px" }, "类别统计 · 柱高 = 调用数 · 底部细条 = 总耗时"));
      shapes.push(h("line", { key: "cb-base", x1: 8, x2: W - 8, y1: BASE, y2: BASE, stroke: "var(--dsw-alias-border-l2)", strokeWidth: 1 }));

      stats.forEach((item, i) => {
        const x = 12 + slot * i + slot / 2;
        const height = Math.max(2, ((BASE - TOP) * item.count) / maxCount);
        const y = BASE - height;
        shapes.push(h("rect", {
          key: "cb:" + item.cat.id, x: x - barW / 2, y, width: barW, height, rx: 3,
          fill: item.cat.color, fillOpacity: 0.85,
        }));
        // 失败数染红压在柱顶
        if (item.failed > 0) {
          const failH = Math.max(2, (height * item.failed) / item.count);
          shapes.push(h("rect", {
            key: "cbf:" + item.cat.id, x: x - barW / 2, y: BASE - failH, width: barW, height: failH, rx: 3,
            fill: "var(--dsw-alias-state-error-primary)", fillOpacity: 0.9,
          }));
        }
        // 总耗时细条（与调用数不同量纲，单独按最大值归一化，只做对比用）
        const msW = Math.max(1, (barW * item.ms) / maxMs);
        shapes.push(h("rect", { key: "cbm:" + item.cat.id, x: x - barW / 2, y: BASE + 3, width: msW, height: 3, rx: 1.5, fill: item.cat.color, fillOpacity: 0.45 }));
        shapes.push(h("text", { key: "cbc:" + item.cat.id, x, y: y - 4, textAnchor: "middle", fontSize: 10, fill: "var(--dsw-alias-label-primary)", style: { fontVariantNumeric: "tabular-nums" } }, String(item.count)));
        shapes.push(h("text", { key: "cbl:" + item.cat.id, x, y: BASE + 22, textAnchor: "middle", fontSize: 9.5, fill: "var(--dsw-alias-label-secondary)" }, item.cat.label));
        shapes.push(h("text", { key: "cbms:" + item.cat.id, x, y: BASE + 34, textAnchor: "middle", fontSize: 9, fill: "var(--dsw-alias-label-tertiary)" }, fmtMs(item.ms)));
      });

      return h("section", { className: "dci-bars", "aria-label": "类别统计柱状图" },
        h("svg", { viewBox: "0 0 " + W + " " + H, style: { width: "100%", height: "auto", display: "block" } }, shapes));
    }

    function SwimLanes({ model, focus, hover, onPick, onHover }) {
      const rows = model.rows;
      const cats = CATEGORIES.filter((item) => rows.some((row) => row.cat === item.id));
      const W = 1000;
      const LEFT = 92;
      const TOP = 30;
      const LANE = 40;
      const H = TOP + cats.length * LANE + 30;
      const times = rows.map((row) => row.op.startedAt || 0).filter((v) => v > 0);
      const ends = rows.map((row) => row.op.finishedAt || row.op.startedAt || 0).filter((v) => v > 0);
      const start = times.length ? Math.min(...times) : 0;
      const end = Math.max(start + 1000, ends.length ? Math.max(...ends) : start + 1000);
      const span = end - start;
      const x = (t) => LEFT + ((t - start) / span) * (W - LEFT - 20);
      const active = hover || focus;
      const shapes = [];
      cats.forEach((cat, i) => {
        const y = TOP + i * LANE;
        shapes.push(h("rect", { key: "lane:" + cat.id, x: 0, y, width: W, height: LANE, fill: i % 2 ? "var(--dci-lane-odd, rgba(255,255,255,.10))" : "var(--dci-lane-even, rgba(255,255,255,.05))" }));
        shapes.push(h("rect", { key: "lc:" + cat.id, x: 10, y: y + LANE / 2 - 4, width: 8, height: 8, rx: 2, fill: cat.color }));
        shapes.push(h("text", { key: "lt:" + cat.id, x: 24, y: y + LANE / 2 + 4, fontSize: 11, fill: "var(--dsw-alias-label-secondary)" }, cat.label));
      });
      for (let k = 0; k <= 5; k += 1) {
        const t = start + (span * k) / 5;
        const xx = x(t);
        shapes.push(h("line", { key: "tk:" + k, x1: xx, x2: xx, y1: TOP - 4, y2: H - 24, stroke: "var(--dsw-alias-border-l2)", strokeWidth: 1 }));
        shapes.push(h("text", { key: "tt:" + k, x: xx, y: 18, fontSize: 9.5, textAnchor: "middle", fill: "var(--dsw-alias-label-tertiary)", fontFamily: "var(--ds-font-family-code, monospace)" }, clockOf(t)));
      }
      for (const row of rows) {
        const lane = cats.findIndex((cat) => cat.id === row.cat);
        if (lane < 0) continue;
        const y = TOP + lane * LANE + LANE / 2;
        const s = x(row.op.startedAt || start);
        const e = x(row.op.finishedAt || (row.op.ok === null ? end : row.op.startedAt || start));
        const on = !active || (active.type === "op" && active.id === row.key)
          || (active.type === "ent" && row.keys.includes(active.id))
          || (active.type === "cat" && row.cat === active.id);
        const state = opState(row.op);
        const color = COLOR[row.cat];
        const handlers = {
          onMouseEnter: () => onHover({ type: "op", id: row.key }), onMouseLeave: () => onHover(null),
          onClick: (event) => { event.stopPropagation(); onPick({ type: "op", id: row.key }); }, style: { cursor: "pointer" },
        };
        shapes.push(h("rect", { key: "b:" + row.key, x: s, y: y - 6, width: Math.max(3, e - s), height: 12, rx: 3,
          fill: color, fillOpacity: on ? 0.32 : 0.06, stroke: state === "bad" ? "var(--dsw-alias-state-error-primary)" : color, strokeOpacity: on ? 0.9 : 0.15,
          strokeDasharray: state === "run" ? "3 2" : undefined, ...handlers }));
        shapes.push(h("circle", { key: "d:" + row.key, cx: s, cy: y, r: focus && focus.id === row.key ? 6.5 : 4.5,
          fill: state === "bad" ? "var(--dsw-alias-state-error-primary)" : color, fillOpacity: on ? 1 : 0.2, stroke: "#0a0e13", strokeWidth: 1.4, ...handlers }));
        if (on && active) shapes.push(h("text", { key: "dl:" + row.key, x: s, y: y - 11, fontSize: 9.5, textAnchor: "middle", fill: "var(--dsw-alias-label-primary)",
          fontFamily: "var(--ds-font-family-code, monospace)", style: { pointerEvents: "none" } }, "#" + row.n + " " + row.op.tool));
      }
      shapes.push(h("text", { key: "span", x: W - 20, y: H - 8, textAnchor: "end", fontSize: 10, fill: "var(--dsw-alias-label-tertiary)" }, "跨度 " + fmtMs(span) + " · 条长 = 耗时 · 虚线 = 执行中 · 红 = 失败"));
      // 泳道在上面滚，统计柱状图钉在面板底部（不跟着泳道滚走，始终看得见）
      return h("div", { className: "dci-lanes-wrap" },
        h("div", { className: "dci-lanes" },
          h("svg", { viewBox: "0 0 " + W + " " + H, style: { width: "100%", height: "auto" }, onClick: () => onPick(null) }, shapes)),
        h(CategoryBars, { rows }));
    }

    function compactArgs(raw) {
      const args = parseArgs(raw);
      const keys = ["query", "symbol", "symbol_name", "file_path", "path", "mode", "direction"];
      const parts = [];
      for (const key of keys) {
        const value = args[key];
        if (value !== undefined && value !== null && value !== "") parts.push(key + "=" + String(value).slice(0, 60));
      }
      if (parts.length === 0) {
        const text = JSON.stringify(args);
        return text && text !== "{}" ? text.slice(0, 80) : "—";
      }
      return parts.join(" · ");
    }

    function headlineArg(raw) {
      const args = parseArgs(raw);
      for (const key of ["query", "symbol", "symbol_name", "file_path"]) if (args[key]) return String(args[key]);
      if (args.path) return baseName(args.path);
      return compactArgs(raw);
    }

    function Sparkline({ rows }) {
      const times = rows.map((row) => row.op.startedAt || 0).filter((v) => v > 0);
      if (times.length < 2) return h("div", { className: "dci-muted" }, "节奏：数据不足");
      const start = Math.min(...times);
      const span = Math.max(1, Math.max(...times) - start);
      const N = 40;
      const buckets = new Array(N).fill(0);
      const fails = new Array(N).fill(0);
      for (const row of rows) {
        const b = Math.min(N - 1, Math.floor((((row.op.startedAt || start) - start) / span) * (N - 1)));
        buckets[b] += 1;
        if (row.op.ok === false) fails[b] += 1;
      }
      const max = Math.max(1, ...buckets);
      const bars = buckets.map((v, i) => h("rect", { key: i, x: i * 6, y: 26 - (v / max) * 24, width: 4.5, height: Math.max(v ? 2 : 0.6, (v / max) * 24), rx: 1,
        fill: fails[i] ? "var(--dsw-alias-state-error-primary)" : "#4f8cff", opacity: v ? 0.9 : 0.25 }));
      return h("div", null,
        h("svg", { width: N * 6, height: 27, style: { display: "block" } }, bars),
        h("div", { className: "k", style: { fontSize: 10, color: "var(--dsw-alias-label-tertiary)", marginTop: 2 } }, "调用节奏 " + clockOf(start) + " → " + clockOf(start + span)));
    }

    function Donut({ rows, focus, hover, onPick, onHover }) {
      const counts = {};
      for (const row of rows) counts[row.cat] = (counts[row.cat] || 0) + 1;
      const items = CATEGORIES.filter((item) => counts[item.id]);
      const total = Math.max(1, rows.length);
      const pinned = focus && focus.type === "cat" ? focus.id : null;
      const activeCat = pinned || (hover && hover.type === "cat" ? hover.id : null);
      const pickCat = (id) => { if (onPick) onPick({ type: "cat", id }); };
      const hoverCat = (id) => { if (onHover) onHover(id === null ? null : { type: "cat", id }); };
      let a = -Math.PI / 2;
      const arcs = items.map((item) => {
        const span = (counts[item.id] / total) * Math.PI * 2;
        const d = arcPath(50, 50, 38, a, a + span - (items.length > 1 ? 0.03 : 0));
        a += span;
        const on = activeCat === item.id;
        const dim = activeCat !== null && !on;
        return h("path", {
          key: item.id,
          d,
          fill: "none",
          stroke: item.color,
          strokeWidth: on ? 15 : 12,
          strokeOpacity: dim ? 0.32 : 1,
          style: { cursor: "pointer" },
          role: "button",
          tabIndex: 0,
          "aria-label": item.label + " · " + counts[item.id] + " 次",
          onMouseEnter: () => hoverCat(item.id),
          onMouseLeave: () => hoverCat(null),
          onClick: () => pickCat(item.id),
          onKeyDown: (event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              pickCat(item.id);
            }
          },
        });
      });
      return h("div", { style: { display: "flex", alignItems: "center", gap: 12 } },
        h("svg", { width: 100, height: 100, viewBox: "0 0 100 100", role: "group", "aria-label": "操作类别占比" },
          arcs,
          h("text", { x: 50, y: 54, textAnchor: "middle", fontSize: 16, fontWeight: 600, fill: "var(--dsw-alias-label-primary)", style: { pointerEvents: "none" } }, String(rows.length))),
        h("div", { style: { display: "flex", flexDirection: "column", gap: 3, fontSize: 11 } },
          items.map((item) => h("button", {
            key: item.id,
            type: "button",
            className: "dci-donut-row",
            "data-on": activeCat === item.id ? "true" : "false",
            title: "只看「" + item.label + "」类别",
            onClick: () => pickCat(item.id),
            onMouseEnter: () => hoverCat(item.id),
            onMouseLeave: () => hoverCat(null),
          },
            h("span", { className: "dci-sw", style: { background: item.color } }), item.label,
            h("span", { className: "n" }, counts[item.id])))));
    }

    function Inspector({ model, stats, focus, hover, onPick, onHover, embed }) {
      // 概览（饼图 / 热点 / 最慢 / 失败）用 stats（只按项目作用域、不受类别筛选影响）：
      // 这样悬停某个类别时饼图不会自己变少，鼠标不会因此"跳"出扇形。
      const statsModel = stats || model;
      // 悬停只是高亮：Inspector 依据 focus 决定显示哪一屏，hover 不会把面板切走。
      const shown = focus;
      const rowByKey = new Map(model.rows.map((row) => [row.key, row]));
      const opChip = (key) => {
        const row = rowByKey.get(key);
        if (!row) return null;
        return h("button", { key: "op:" + key, type: "button", className: "dci-chipx", onClick: () => onPick({ type: "op", id: key }) },
          h("span", { className: "dci-sw", style: { background: COLOR[row.cat] } }), "#" + row.n + " " + row.op.tool);
      };
      const entChip = (key) => {
        const ent = model.entities.get(key);
        if (!ent) return null;
        const label = ent.kind === "symbol" ? "◆ " + ent.name : ent.kind === "project" ? "● " + ent.name : (ent.failed ? "! " : ent.changed ? "Δ " : "") + ent.name;
        return h("button", { key: "e:" + key, type: "button", className: "dci-chipx", "data-delta": ent.changed ? "true" : "false",
          "data-failed": ent.failed ? "true" : "false", title: ent.path || ent.file, onClick: () => onPick({ type: "ent", id: key }) }, label);
      };

      if (shown && shown.type === "op" && rowByKey.has(shown.id)) {
        const row = rowByKey.get(shown.id);
        const op = row.op;
        const args = parseArgs(op.argsRaw);
        const state = opState(op);
        return h("div", null,
          h("div", { className: "dci-h" }, h("span", { className: "dci-sw", style: { background: COLOR[row.cat] } }), "#" + row.n + " " + op.tool),
          h("div", { className: "dci-kv" },
            h("b", null, "状态"), h("span", { style: { color: state === "bad" ? "var(--dsw-alias-state-error-primary)" : state === "run" ? "#f2c14e" : "var(--dci-accent-lifecycle, #3ecf8e)" } }, state === "run" ? "执行中…" : state === "ok" ? "成功" : "失败"),
            h("b", null, "耗时"), h("span", null, fmtMs(op.ms)),
            h("b", null, "时间"), h("span", null, clockOf(op.startedAt)),
            h("b", null, "类别"), h("span", null, (CATEGORIES.find((c) => c.id === row.cat) || {}).label || row.cat)),
          h("div", { className: "dci-sec" }, "参数"),
          Object.keys(args).length
            ? h("div", { className: "dci-kv" }, Object.keys(args).flatMap((k) => [h("b", { key: "k" + k }, k), h("span", { key: "v" + k, className: "dci-mono" }, typeof args[k] === "string" ? args[k] : JSON.stringify(args[k]))]))
            : h("div", { className: "dci-muted" }, "无参数"),
          row.keys.length ? h("div", null, h("div", { className: "dci-sec" }, "触及 " + row.keys.length), h("div", { className: "dci-chips" }, row.keys.slice(0, 40).map(entChip))) : null,
          row.ent.changed.length ? h("div", null, h("div", { className: "dci-sec", style: { color: "var(--dci-accent-delta, #f2a03d)" } }, "Δ 增量改动 " + row.ent.changed.length),
            h("div", { className: "dci-chips" }, row.ent.changed.map((p) => entChip("file:" + p)))) : null,
          row.ent.failed.length ? h("div", null, h("div", { className: "dci-sec", style: { color: "var(--dci-bad, #ef6461)" } }, "! 同步失败 " + row.ent.failed.length),
            h("div", { className: "dci-chips" }, row.ent.failed.map((p) => entChip("file:" + p)))) : null,
          row.ent.syncStats && Object.keys(row.ent.syncStats).length ? h("div", { className: "dci-kv" }, ...Object.entries(row.ent.syncStats).flatMap(([key, value]) => [
            h("b", { key: "sync-key-" + key }, key), h("span", { key: "sync-value-" + key }, String(value)),
          ])) : null,
          op.text ? h("div", null, h("div", { className: "dci-sec" }, "结果"), h("pre", { className: "dci-pre" }, String(op.text).slice(0, 4000))) : null);
      }

      if (shown && shown.type === "dir") {
        const dirFiles = [...model.files.values()].filter((file) => file.dir === shown.id);
        const dirFileKeys = new Set(dirFiles.map((file) => file.key));
        const dirSymbols = [...model.symbols.values()].filter((symbol) => dirFileKeys.has("file:" + symbol.file));
        const totalFiles = Math.max(1, model.files.size);
        const dirName = shown.id === "." ? "./" : shown.id;
        return h("div", null,
          h("div", { className: "dci-h" }, h("span", { className: "dci-sw", style: { background: "var(--dci-accent-structure, #a78bfa)" } }), "目录 · " + dirName),
          h("div", { className: "dci-kv" },
            h("b", null, "文件"), h("span", null, dirFiles.length + " / " + model.files.size + "（" + Math.round((100 * dirFiles.length) / totalFiles) + "%）"),
            h("b", null, "符号"), h("span", null, String(dirSymbols.length))),
          dirFiles.length
            ? h("div", null,
              h("div", { className: "dci-sec" }, "目录内文件 " + dirFiles.length),
              h("div", { className: "dci-chips" }, dirFiles.slice(0, 40).map((file) => entChip(file.key))))
            : h("div", { className: "dci-muted" }, "这个目录下没有命中的文件"),
          dirSymbols.length
            ? h("div", null,
              h("div", { className: "dci-sec" }, "目录内符号 " + dirSymbols.length),
              h("div", { className: "dci-chips" }, dirSymbols.slice(0, 40).map((symbol) => entChip(symbol.key))))
            : null,
          h("div", { className: "dci-muted", style: { marginTop: 12 } }, "点击目录环或图例切换；再点一次、按 Esc 或点空白处取消。"));
      }

      if (shown && shown.type === "ent" && model.entities.has(shown.id)) {
        const ent = model.entities.get(shown.id);
        const kindLabel = ent.kind === "file" ? "文件" : ent.kind === "symbol" ? "符号" : "项目";
        const extra = [];
        if (ent.kind === "file") {
          const syms = [...model.symbols.values()].filter((s) => s.file === ent.path).map((s) => s.key);
          if (syms.length) extra.push(h("div", { key: "syms" }, h("div", { className: "dci-sec" }, "文件内符号 " + syms.length), h("div", { className: "dci-chips" }, syms.map(entChip))));
        }
        if (ent.kind === "symbol") {
          const callers = model.chains.filter((c) => c.to === ent.key).map((c) => c.from);
          const callees = model.chains.filter((c) => c.from === ent.key).map((c) => c.to);
          if (callers.length) extra.push(h("div", { key: "up" }, h("div", { className: "dci-sec" }, "← 调用方 " + callers.length), h("div", { className: "dci-chips" }, callers.map(entChip))));
          if (callees.length) extra.push(h("div", { key: "down" }, h("div", { className: "dci-sec" }, "→ 被调用 " + callees.length), h("div", { className: "dci-chips" }, callees.map(entChip))));
          if (ent.file) extra.push(h("div", { key: "file" }, h("div", { className: "dci-sec" }, "所在文件"), h("div", { className: "dci-chips" }, entChip("file:" + ent.file))));
        }
        return h("div", null,
          h("div", { className: "dci-h" }, h("span", { className: "dci-sw", style: { background: ent.kind === "symbol" ? "#f2c14e" : ent.kind === "project" ? "var(--dci-accent-lifecycle, #3ecf8e)" : ent.failed ? "var(--dci-bad, #ef6461)" : ent.changed ? "var(--dci-accent-delta, #f2a03d)" : "var(--dci-accent-structure, #a78bfa)" } }),
            ent.kind === "symbol" ? ent.name : ent.name),
          h("div", { className: "dci-kv" },
            h("b", null, "类型"), h("span", null, kindLabel),
            h("b", null, "路径"), h("span", { className: "dci-mono" }, ent.path || ent.file || "—"),
            ent.line ? h("b", null, "行号") : null, ent.line ? h("span", null, String(ent.line)) : null,
            h("b", null, "被碰"), h("span", null, ent.touches.length + " 次"),
            ent.changed ? h("b", null, "改动") : null, ent.changed ? h("span", { style: { color: "var(--dci-accent-delta, #f2a03d)" } }, "同步 / 比较命中") : null,
            ent.failed ? h("b", null, "状态") : null, ent.failed ? h("span", { style: { color: "var(--dci-bad, #ef6461)" } }, "同步失败，保留旧索引") : null),
          h("div", { className: "dci-sec" }, "相关调用"), h("div", { className: "dci-chips" }, ent.touches.map(opChip)),
          extra);
      }

      if (shown && shown.type === "cat") {
        const catRows = statsModel.rows.filter((row) => row.cat === shown.id);
        const touched = new Set();
        for (const row of catRows) for (const file of row.ent.files) touched.add(file);
        const label = (CATEGORIES.find((c) => c.id === shown.id) || {}).label || shown.id;
        const color = COLOR[shown.id] || "var(--dci-accent-other)";
        return h("div", null,
          h("div", { className: "dci-h" }, h("span", { className: "dci-sw", style: { background: color } }), "类别 · " + label),
          h("div", { className: "dci-kv" },
            h("b", null, "调用"), h("span", null, catRows.length + " 次"),
            h("b", null, "触及文件"), h("span", null, String(touched.size))),
          catRows.length ? h("div", null,
            h("div", { className: "dci-sec" }, "该类别下的调用 " + catRows.length),
            h("div", { className: "dci-chips" }, catRows.slice(0, 60).map((row) => opChip(row.key)))) : null,
          h("div", { className: "dci-muted", style: { marginTop: 12 } }, "点饼图或右侧图例切换类别；Esc 或空白处取消选择。"));
      }

      const files = [...statsModel.files.values()].sort((a, b) => b.touches.length - a.touches.length).slice(0, 8);
      const maxF = Math.max(1, ...files.map((f) => f.touches.length));
      const slow = statsModel.rows.filter((r) => typeof r.op.ms === "number").sort((a, b) => b.op.ms - a.op.ms).slice(0, 5);
      const maxS = Math.max(1, ...slow.map((r) => r.op.ms));
      const failed = statsModel.rows.filter((r) => r.op.ok === false);
      return h("div", null,
        h("div", { className: "dci-h" }, "会话概览"),
        embed && embed.installed === false ? h("div", { className: "dci-model-warn" },
          h("b", null, "向量检索未启用：未安装嵌入模型"),
          h("div", { className: "dci-muted" }, "关键词检索照常可用。装好模型后，下一次挂载就会自动用上向量，不需要重装插件。"),
          h("div", { className: "dci-muted" }, "一键下载：插件设置页，或 ", h("code", null, embed.download.script),
            "（默认自动在魔搭与 HuggingFace 间换源）"),
          h("div", { className: "dci-muted" }, "手动下载：",
            h("a", { href: embed.download.modelscope, target: "_blank", rel: "noreferrer" }, "魔搭"),
            " · ",
            h("a", { href: embed.download.huggingface, target: "_blank", rel: "noreferrer" }, "HuggingFace"),
            "，放到 ", h("code", null, embed.dir))) : null,
        h(Donut, { rows: statsModel.rows, focus, hover, onPick, onHover }),
        files.length ? h("div", null, h("div", { className: "dci-sec" }, "热点文件"),
          files.map((f) => h("div", { key: f.key, className: "dci-rank", title: f.path, onClick: () => onPick({ type: "ent", id: f.key }) },
            h("span", { className: "nm", style: f.changed ? { color: "var(--dci-accent-delta, #f2a03d)" } : null }, (f.changed ? "Δ " : "") + f.name),
            h("span", { className: "bar" }, h("span", { style: { width: (100 * f.touches.length) / maxF + "%", background: COLOR[dominantCat(f.cats)] } })),
            h("span", { className: "c" }, f.touches.length)))) : null,
        slow.length ? h("div", null, h("div", { className: "dci-sec" }, "最慢调用"),
          slow.map((r) => h("div", { key: r.key, className: "dci-rank", onClick: () => onPick({ type: "op", id: r.key }) },
            h("span", { className: "nm" }, "#" + r.n + " " + r.op.tool),
            h("span", { className: "bar" }, h("span", { style: { width: (100 * r.op.ms) / maxS + "%", background: COLOR[r.cat] } })),
            h("span", { className: "c", style: { width: 44 } }, fmtMs(r.op.ms))))) : null,
        failed.length ? h("div", null, h("div", { className: "dci-sec", style: { color: "var(--dsw-alias-state-error-primary)" } }, "失败 " + failed.length), h("div", { className: "dci-chips" }, failed.map((r) => opChip(r.key)))) : null,
        h("div", { className: "dci-muted", style: { marginTop: 14 } }, "点击左侧时间线、星图上的点或泳道条查看细节；Esc/空白处取消选择。"));
    }

    /**
     * 左栏顶部：挂载项目清单与切换。
     * @param items 每个挂载项目：path / name / ops / files(Set) / failed
     * @param project 当前选中的项目根（"" = 全部合并）
     * @param total 全部调用数（"全部项目"那一行的计数）
     * @param onPick 选中回调，参数是项目根路径或 ""
     */
    function ProjectSwitcher({ items, project, total, onPick }) {
      // 「全部」是合并视图的总开关：挂在标题行右侧，而不是列表里再占一整行。
      const allChip = items.length > 1
        ? h("button", {
          type: "button",
          className: "dci-project-all",
          "aria-pressed": project === "" ? "true" : "false",
          "data-on": project === "" ? "true" : "false",
          title: "所有挂载项目合并成一张星图（共 " + total + " 次调用）",
          onClick: () => onPick(""),
        }, "全部")
        : null;
      return h("div", { className: "dci-projects" },
        h("div", { className: "dci-projects-head" },
          h("span", null, "挂载的项目 · " + items.length),
          allChip),
        items.length === 0
          ? h("div", { className: "dci-muted", style: { padding: "2px 4px 4px" } }, "还没有挂载项目")
          : h("div", { className: "dci-projects-list", role: "tablist", "aria-label": "切换挂载的项目" },
            items.map((item, index) => h("button", {
              key: item.path,
              type: "button",
              role: "tab",
              className: "dci-project",
              "aria-selected": project === item.path ? "true" : "false",
              "data-on": project === item.path ? "true" : "false",
              title: item.path,
              onClick: () => onPick(item.path),
            },
              h("span", { className: "dot", "data-failed": item.failed > 0 ? "true" : "false" }),
              h("span", { className: "nm" }, (index === 0 && items.length > 1 ? "★ " : "") + item.name),
              h("span", { className: "meta" }, item.ops + " 次 · " + item.files.size + " 文件")))));
    }

    function IndexView(props) {
      const sessionId = props && props.sessionId;
      const stream = useOpsStream(sessionId);
      // `ops` 只读注入口：自检与视觉预览用它渲染「有数据」的视图（生产走 stream）。
      const ops = props && props.ops !== undefined ? props.ops : stream.ops;
      const { problem, tick, diag, mode } = stream;
      const [off, setOff] = React.useState({});
      const [query, setQuery] = React.useState("");
      const [tab, setTab] = React.useState("star");
      const [focus, setFocus] = React.useState(null);
      const [hover, setHover] = React.useState(null);
      // 当前星图/时间线只看哪个挂载项目（"" = 全部合在一起）。
      const [project, setProject] = React.useState("");
      // 嵌入模型是否就位：模型不随 npm 包分发，缺了只是没有向量检索，插件照常工作。
      const [embed, setEmbed] = React.useState(null);
      React.useEffect(() => {
        let alive = true;
        call("status").then((body) => { if (alive && body && body.model) setEmbed(body.model); }).catch(() => {});
        return () => { alive = false; };
      }, []);
      // 星图舞台的真实像素：ResizeObserver 量出来再交给 StarMap 算布局（固定 viewBox 会留白）。
      const stageRef = React.useRef(null);
      const stageBox = useBoxSize(stageRef, { w: 900, h: 560 });
      const autoPickedProject = React.useRef(false);

      const numbered = React.useMemo(() => ops.map((op, i) => ({ ...op, __n: i + 1 })), [ops]);
      // 全部调用的模型：项目清单、计数、以及"全部项目"视图都从这里来。
      const globalModel = React.useMemo(() => buildModel(numbered), [numbered]);

      // 已挂载项目的根路径（长的在前，便于前缀匹配）。
      const projectRoots = React.useMemo(() => {
        const roots = [];
        for (const row of globalModel.rows) {
          const root = normalizePath(row.ent && row.ent.project);
          if (root && !roots.includes(root)) roots.push(root);
        }
        return roots.sort((left, right) => right.length - left.length);
      }, [globalModel]);

      // 每条调用归属哪个项目（时间轴上"当时挂载的项目"兜底相对路径的调用）。
      const rowProject = React.useMemo(() => projectTimeline(globalModel.rows, projectRoots), [globalModel, projectRoots]);

      // 每个项目：调用数 / 文件数 / 失败数 / 最近一次动作。
      const projectItems = React.useMemo(() => {
        const map = new Map();
        for (const row of globalModel.rows) {
          const root = rowProject.get(row.key);
          if (!root) continue;
          let item = map.get(root);
          if (!item) {
            item = { path: root, name: baseName(row.ent && row.ent.project ? row.ent.project : root), ops: 0, files: new Set(), failed: 0, running: 0, lastAt: 0 };
            map.set(root, item);
          }
          item.ops += 1;
          item.lastAt = Math.max(item.lastAt, row.op.startedAt || 0);
          if (row.op.ok === false) item.failed += 1;
          if (row.op.ok === null || row.op.ok === undefined) item.running += 1;
          for (const file of row.ent.files) item.files.add(file);
        }
        return [...map.values()].sort((left, right) => right.lastAt - left.lastAt);
      }, [globalModel, rowProject]);

      // 项目消失（卸载）就退回"全部"；多个项目时首次自动选最近挂的那个，
      // 免得一上来所有项目挤在同一张星图里。用户手动选"全部"后不再自动改。
      React.useEffect(() => {
        if (project && !projectItems.some((item) => item.path === project)) {
          setProject(projectItems.length > 0 ? projectItems[0].path : "");
          return;
        }
        if (!autoPickedProject.current && !project && projectItems.length > 1) {
          autoPickedProject.current = true;
          setProject(projectItems[0].path);
        }
      }, [project, projectItems]);

      // 换项目就把选中/悬停清掉：旧 id 在新模型里可能不存在，会留下一片"全都淡出"的星图。
      React.useEffect(() => { setFocus(null); setHover(null); }, [project]);

      const scopedNumbered = React.useMemo(() => {
        if (!project) return numbered;
        return numbered.filter((op) => rowProject.get(opKey(op)) === project);
      }, [numbered, rowProject, project]);

      // 饼图悬停只做**聚焦高亮**（星图/泳道/时间线里别的类别淡出），不切右侧面板、也不缩列表；
      // 只有"点击"才固定筛选（Esc / 再点一次取消）。
      const activeCat = focus && focus.type === "cat" ? focus.id : null;
      const activeCatLabel = activeCat ? ((CATEGORIES.find((item) => item.id === activeCat) || {}).label || activeCat) : "";

      const visibleOps = React.useMemo(() => {
        const needle = query.trim().toLowerCase();
        return scopedNumbered.filter((op) => {
          if (activeCat && toolCategory(op.tool) !== activeCat) return false;
          if (off[toolCategory(op.tool)] === true) return false;
          if (!needle) return true;
          return (op.tool + " " + (op.argsRaw || "") + " " + String(op.text || "").slice(0, 2000)).toLowerCase().indexOf(needle) >= 0;
        });
      }, [scopedNumbered, query, off, activeCat]);
      const model = React.useMemo(() => buildModel(visibleOps), [visibleOps]);
      const all = React.useMemo(() => buildModel(scopedNumbered), [scopedNumbered]);

      React.useEffect(() => {
        if (typeof window === "undefined" || !window.addEventListener) return undefined;
        const onKey = (event) => { if (event.key === "Escape") setFocus(null); };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
      }, []);

      const pick = (next) => setFocus((prev) => (next && prev && prev.type === next.type && prev.id === next.id ? null : next));

      const settled = all.rows.filter((r) => r.op.ok !== null && r.op.ok !== undefined);
      const okCount = settled.filter((r) => r.op.ok).length;
      const running = all.rows.length - settled.length;
      const lat = settled.map((r) => r.op.ms).filter((v) => typeof v === "number");
      const rate = settled.length ? Math.round((100 * okCount) / settled.length) : null;
      const changedCount = [...all.files.values()].filter((f) => f.changed).length;
      const kpi = (k, v, tone) => h("div", { className: "dci-kpi", "data-tone": tone || "" }, h("span", { className: "v" }, v), h("span", { className: "k" }, k));
      const empty = ops.length === 0;
      const maxMs = Math.max(1, ...lat);

      const river = model.rows.slice().reverse().map((row) => h("div", {
        key: row.key, className: "dci-op", "data-on": focus && (focus.type === "op" ? focus.id === row.key : focus.type === "cat" && row.cat === focus.id) ? "true" : "false",
        "data-state": opState(row.op), style: { "--c": COLOR[row.cat] },
        onMouseEnter: () => setHover({ type: "op", id: row.key }), onMouseLeave: () => setHover(null),
        onClick: () => pick({ type: "op", id: row.key }),
      },
        h("span", { className: "n" }, row.n),
        h("span", { className: "t" }, row.op.tool),
        h("span", { className: "ms" }, opState(row.op) === "run" ? "…" : fmtMs(row.op.ms)),
        h("span", { className: "a", title: compactArgs(row.op.argsRaw) }, clockOf(row.op.startedAt) + "  " + headlineArg(row.op.argsRaw)),
        typeof row.op.ms === "number" ? h("span", { className: "lat", style: { width: Math.max(2, (100 * row.op.ms) / maxMs) + "%" } }) : null));

      const filters = CATEGORIES.filter((item) => all.rows.some((r) => r.cat === item.id)).map((item) => h("button", {
        key: item.id, type: "button", className: "dci-filter", title: "显示/隐藏 " + item.label,
        style: off[item.id] ? { opacity: 0.4 } : { background: item.color + "1f", borderColor: item.color + "88", color: "var(--dsw-alias-label-primary)" },
        onClick: () => setOff((prev) => { const next = { ...prev }; next[item.id] = !prev[item.id]; return next; }),
      }, h("span", { className: "sw", style: { background: item.color } }), item.label));

      const stageProps = { model, focus, hover, onPick: pick, onHover: setHover, resetKey: project, size: stageBox };
      return h("div", { className: "dci-view" },
        h("div", { className: "dci-kpis" },
          kpi("调用", String(all.rows.length)),
          kpi("成功率", rate === null ? "—" : rate + "%", rate === null ? "" : rate >= 95 ? "good" : rate >= 70 ? "warn" : "bad"),
          kpi("执行中", String(running), running ? "warn" : ""),
          kpi("P50", fmtMs(percentile(lat, 0.5))),
          kpi("P95", fmtMs(percentile(lat, 0.95))),
          kpi("文件", String(all.files.size)),
          kpi("符号", String(all.symbols.size)),
          kpi("链路", String(all.chains.length)),
          kpi("Δ 改动", String(changedCount), changedCount ? "delta" : ""),
          h("div", { className: "dci-spark" }, h(Sparkline, { rows: all.rows }))),
        h("div", { className: "dci-bar" },
          h("div", { className: "dci-seg" },
            h("button", { type: "button", "data-on": tab === "star" ? "true" : "false", onClick: () => setTab("star") }, "✦ 星图"),
            h("button", { type: "button", "data-on": tab === "lanes" ? "true" : "false", onClick: () => setTab("lanes") }, "☰ 泳道")),
          filters,
          h("span", { className: "dci-spacer" }),
          h("span", { className: "dci-tag", "data-live": "true" }, (mode === "sse" ? "● 推送" : "◌ 轮询") + (tick ? " · " + clockOf(tick) : "")),
          problem ? h("span", { className: "dci-tag", "data-bad": "true" }, problem) : null,
          empty && diag ? h("span", { className: "dci-tag", title: "宿主会话事件计数（事件/工具/dsh-codeidx）" }, "宿主 " + (diag.events || 0) + "/" + (diag.toolCalls || 0) + "/" + (diag.codeidxCalls || 0)) : null,
          h("input", { className: "dci-input", value: query, placeholder: "筛选工具 / 参数 / 结果…", onChange: (event) => setQuery(event.target.value) })),
        h("div", { className: "dci-main" },
          // 左栏是「项目切换器（不滚动）+ 时间线（自己滚）」两段，
          // 不再把切换器塞进滚动容器里——两个 sticky 头会互相压住。
          h("div", { className: "dci-left" },
            h(ProjectSwitcher, { items: projectItems, project, total: globalModel.rows.length, onPick: setProject }),
            h("div", { className: "dci-river" },
              h("div", { className: "dci-river-head" },
                "时间线 · 最新在上 · " + model.rows.length + (model.rows.length !== all.rows.length ? " / " + all.rows.length : "") + (project ? " · " + baseName(project) : "")
                  + (activeCat ? " · 类别 " + activeCatLabel + "（固定，Esc 取消）" : "")),
              river.length ? river : h("div", { className: "dci-muted", style: { padding: 12 } }, empty ? "暂无调用" : "筛选后无结果"))),
          h("div", { className: "dci-stage", ref: stageRef },
            empty
              ? h("div", { className: "dci-empty" }, h("div", { className: "orb" }), h("div", null, "等待 AI 的第一次 dsh-codeidx 调用…"),
                  h("div", { className: "dci-muted" }, "让 AI 挂载一个项目，这里会长出一张星图：核心是项目，内环是文件，外环是符号。"))
              : tab === "star" ? h(StarMap, stageProps) : h(SwimLanes, stageProps)),
          h("div", { className: "dci-insp" }, empty
            ? h("div", { className: "dci-muted" }, "本会话还没有 dsh-codeidx 操作。")
            : h(Inspector, { model, stats: all, focus, hover, onPick: pick, onHover: setHover, embed }))));
    }

    // 插件页设置：索引视图开关的唯一入口 ----
    //
    // 面板里不再有任何开关：开关属于「插件页」这一层，由宿主把本行渲染成
    // 一张配置页。这里只声明字段、读写宿主表单，颜色与边框全部走主题令牌。
    //
    // `plugins.row.config` 的 key 是 `<包名>#<行 id>`（行 id 取自 cordis.patch.yml 的
    // insert 条目），写成 `<行 id>#<行 id>` 永远 dispatch 不到，配置页就不会出现。
    const PACKAGE = "dsh-codeidx";
    const ROW_ID = "dsh-codeidx";
    const ROW_KEY = PACKAGE + "#" + ROW_ID;
    const LANG = (typeof navigator !== "undefined" && /^en/i.test(navigator.language || "")) ? "en" : "zh";
    const DICT = {
      zh: {
        summary: "索引视图开关与嵌入模型下载在插件页的这张配置页里。",
        hint: "索引视图的开关只在这里；保存后刷新页面生效。索引本身由 AI 通过 dsh-codeidx MCP 工具操作，与这个开关无关。",
        panelTitle: "索引视图",
        panelDesc: "在会话顶栏显示「索引」胶囊与视图（星图、时间线、检查器）。关闭后只剩 MCP 工具，顶栏不再出现入口。",
        save: "保存",
        saving: "保存中…",
        saved: "已保存",
        rejected: "保存被拒绝",
        reset: "重置",
        loading: "正在读取配置…",
        unavailable: "配置尚未就绪（请刷新插件页或重启 DSH）",
        modelTitle: "嵌入模型",
        modelInstalled: "已就位",
        modelMissing: "未安装",
        modelLoading: "检测中…",
        modelInstalledDesc: "向量检索可用。需要修复或更新时可重新下载，文件会写入同一缓存目录。",
        modelMissingDesc: "向量检索需要一份 bge-small-zh-v1.5 ONNX 嵌入模型（约 90MB）。点击一键下载；首选源失败时会自动切换到另一个镜像，也可以手动选择下载源。未安装时关键词检索照常可用。",
        modelSource: "下载源",
        sourceAuto: "自动（魔搭 → HuggingFace）",
        sourceModelscope: "魔搭 ModelScope",
        sourceHuggingFace: "HuggingFace",
        sourceOther: "其它来源",
        modelSourceLabel: "当前来源",
        modelCacheLabel: "缓存目录",
        download: "一键下载",
        downloading: "下载中…",
        redownload: "重新下载",
        downloadDone: "下载完成，下次挂载项目时自动启用向量检索，无需重装插件。",
        downloadFailed: "下载失败：",
        modelStatusUnknown: "无法读取模型状态，请确认插件 API 可用后刷新重试。",
        manualDownload: "手动下载",
        downloadHint: "命令行也可下载：node scripts/fetch-model.cjs（默认自动换源）。",
        unknown: "—",
      },
      en: {
        summary: "The Index view switch and embedding-model download live on this row settings page.",
        hint: "This is the only place for the Index view switch; refresh the page after saving. The index itself is driven by the agent through dsh-codeidx MCP tools.",
        panelTitle: "Index view",
        panelDesc: "Shows the Index chip and view in the session header (star map, timeline, inspector). Off leaves only the MCP tools.",
        save: "Save",
        saving: "Saving...",
        saved: "Saved",
        rejected: "Save rejected",
        reset: "Reset",
        loading: "Loading configuration...",
        unavailable: "Configuration is not ready (refresh the Plugins page or restart DSH)",
        modelTitle: "Embedding model",
        modelInstalled: "installed",
        modelMissing: "not installed",
        modelLoading: "checking...",
        modelInstalledDesc: "Vector search is available. Re-download to repair or refresh it; files go to the same cache directory.",
        modelMissingDesc: "Vector search needs the bge-small-zh-v1.5 ONNX model (~90MB). One click downloads it; if the preferred source fails it automatically falls back to the other mirror, and you can pick a source manually. Keyword search works without it.",
        modelSource: "Download source",
        sourceAuto: "Auto (ModelScope → HuggingFace)",
        sourceModelscope: "ModelScope",
        sourceHuggingFace: "HuggingFace",
        sourceOther: "Other source",
        modelSourceLabel: "Current source",
        modelCacheLabel: "Cache directory",
        download: "Download",
        downloading: "Downloading...",
        redownload: "Re-download",
        downloadDone: "Download complete. Vector search will be used on the next mount; no reinstall needed.",
        downloadFailed: "Download failed: ",
        modelStatusUnknown: "Cannot read model status. Check the plugin API and refresh.",
        manualDownload: "Manual download",
        downloadHint: "CLI: node scripts/fetch-model.cjs (automatic fallback by default).",
        unknown: "—",
      },
    };
    const t = (key) => (DICT[LANG] && DICT[LANG][key]) || DICT.zh[key] || key;

    function unwrap(value) {
      return value && typeof value.get === "function" ? value.get() : value;
    }

    function readPanel(value) {
      const raw = unwrap(value && value.panel);
      return raw === undefined || raw === null ? true : raw !== false;
    }

    function useSettingEditor(form) {
      const state = (form && form.state) || {};
      const [draft, setDraft] = React.useState(() => readPanel(state.value));
      const [baseline, setBaseline] = React.useState(state.value);
      const [revision, setRevision] = React.useState(state.revision);
      const [dirty, setDirty] = React.useState(false);
      const [busy, setBusy] = React.useState(false);
      const [notice, setNotice] = React.useState("");
      const ready = state.status === "ready" && state.writable !== false;
      React.useEffect(() => {
        if (dirty) return;
        setDraft(readPanel(state.value));
        setBaseline(state.value);
        setRevision(state.revision);
      }, [state.revision, state.status, dirty]);
      return {
        draft, revision, dirty, busy, ready, notice, setNotice, baseline,
        set(next) { setDraft(next); setDirty(true); setNotice(""); },
        reset() { setDraft(readPanel(state.value)); setBaseline(state.value); setRevision(state.revision); setDirty(false); setNotice(""); },
        async save() {
          if (!form || !ready || busy || revision === undefined) return;
          if (readPanel(baseline) === draft) { setDirty(false); return; }
          setBusy(true); setNotice("");
          try {
            const ok = await form.mutate([{ op: "set", path: ["panel"], value: draft }], revision);
            setNotice(t(ok ? "saved" : "rejected"));
            if (ok) setDirty(false);
          } catch (error) {
            setNotice(String(error && error.message ? error.message : error));
          } finally {
            setBusy(false);
          }
        },
      };
    }

    function sourceLabel(id) {
      if (id === "modelscope") return t("sourceModelscope");
      if (id === "huggingface") return t("sourceHuggingFace");
      return t("sourceOther");
    }

    function fmtMB(bytes) {
      const value = Number(bytes) || 0;
      if (value <= 0) return "0 MB";
      return (value / 1048576).toFixed(value < 1048576 ? 2 : 1) + " MB";
    }

    function useModelDownload() {
      const [model, setModel] = React.useState(null);
      const [download, setDownload] = React.useState(null);
      const [source, setSource] = React.useState("auto");
      const [error, setError] = React.useState("");
      const [busy, setBusy] = React.useState(false);
      const [loaded, setLoaded] = React.useState(false);
      React.useEffect(() => {
        let alive = true;
        call("status").then((body) => {
          if (!alive) return;
          if (body && body.model) setModel(body.model);
          if (body && body.download) setDownload(body.download);
          setError("");
        }).catch((err) => {
          if (alive) setError(String(err && err.message ? err.message : err));
        }).finally(() => {
          if (alive) setLoaded(true);
        });
        return () => { alive = false; };
      }, []);
      const running = Boolean(download && (download.state === "downloading" || download.state === "starting"));
      React.useEffect(() => {
        if (!running) return undefined;
        let alive = true;
        const read = () => call("status").then((body) => {
          if (!alive) return;
          if (body && body.model) setModel(body.model);
          if (body && body.download) setDownload(body.download);
        }).catch(() => {});
        const timer = setInterval(read, 700);
        read();
        return () => { alive = false; clearInterval(timer); };
      }, [running]);
      async function start(force) {
        if (busy) return;
        setBusy(true);
        setError("");
        try {
          const body = await call("model/download", { source, force: force ? "1" : "" });
          if (body && body.model) setModel(body.model);
          if (body && body.download) setDownload(body.download);
        } catch (err) {
          setError(String(err && err.message ? err.message : err));
        } finally {
          setBusy(false);
        }
      }
      return { model, download, source, setSource, error, busy, loaded, start };
    }

    function SettingsRow(props) {
      if (props && props.view === "summary") return t("summary");
      const form = props && props.form;
      const editor = useSettingEditor(form);
      const modelDl = useModelDownload();
      if (!form || !editor.ready) {
        const status = form && form.state ? form.state.status : undefined;
        return h("p", { className: "dci-set-hint", role: "status" }, status === "loading" ? t("loading") : t("unavailable"));
      }
      const Switch = props.Switch;
      const applyToggle = (next) => {
        const value = typeof next === "boolean" ? next : next && next.target ? next.target.checked : next && next.checked;
        editor.set(value !== false);
      };
      const control = Switch
        ? h(Switch, { checked: editor.draft, disabled: editor.busy, onChange: applyToggle })
        : h("input", { type: "checkbox", checked: editor.draft, disabled: editor.busy, onChange: applyToggle });
      const model = modelDl.model;
      const dl = modelDl.download;
      const running = Boolean(dl && (dl.state === "downloading" || dl.state === "starting"));
      const installed = Boolean(model && model.installed);
      const modelDesc = !model
        ? (modelDl.loaded ? t("modelStatusUnknown") : t("modelLoading"))
        : installed ? t("modelInstalledDesc") : t("modelMissingDesc");
      const statusText = !model ? (modelDl.loaded ? t("modelStatusUnknown") : t("modelLoading")) : installed ? t("modelInstalled") : t("modelMissing");
      const activeError = modelDl.error || (dl && dl.state === "error" ? String(dl.error || "") : "");
      const hints = model && model.download ? model.download : null;
      const currentSource = dl && dl.currentSource ? sourceLabel(dl.currentSource) : "";
      const filePct = dl && dl.total > 0
        ? Math.min(100, Math.round((Number(dl.bytes || 0) / Number(dl.total)) * 100))
        : (running ? 4 : 0);
      const progressText = running
        ? [
          currentSource,
          dl && dl.file ? dl.file + (dl.fileIndex && dl.fileCount ? " (" + dl.fileIndex + "/" + dl.fileCount + ")" : "") : "",
          dl && dl.total > 0 ? fmtMB(dl.bytes) + " / " + fmtMB(dl.total) : "",
        ].filter(Boolean).join(" · ")
        : "";
      const rawSource = model && installed
        ? (model.source || (model.revision === "modelscope-master" ? "modelscope" : model.revision === "main" ? "huggingface" : ""))
        : "";
      const statusSource = rawSource ? sourceLabel(rawSource) : "";
      const downloadLabel = running ? t("downloading") : installed ? t("redownload") : t("download");
      return h("form", { className: "dci-set", onSubmit: (event) => { event.preventDefault(); void editor.save(); } },
        h("p", { className: "dci-set-hint" }, t("hint")),
        h("section", { className: "dci-set-card" },
          h("div", { className: "dci-set-text" },
            h("div", { className: "dci-set-title" }, t("panelTitle")),
            h("p", { className: "dci-set-desc" }, t("panelDesc"))),
          h("span", { className: "dci-set-switch" }, control)),
        h("section", { className: "dci-set-card dci-set-model-card" },
          h("div", { className: "dci-set-text" },
            h("div", { className: "dci-set-title" }, t("modelTitle") + " · " + statusText),
            h("p", { className: "dci-set-desc" }, modelDesc),
            statusSource ? h("p", { className: "dci-set-desc" }, t("modelSourceLabel") + ": " + statusSource) : null,
            model && model.dir ? h("p", { className: "dci-set-desc" }, t("modelCacheLabel") + ": ", h("code", { className: "dci-mono" }, model.dir)) : null,
            hints
              ? h("p", { className: "dci-set-desc dci-set-model-links" },
                t("manualDownload") + ": ",
                h("a", { href: hints.modelscope, target: "_blank", rel: "noreferrer" }, t("sourceModelscope")),
                " · ",
                h("a", { href: hints.huggingface, target: "_blank", rel: "noreferrer" }, t("sourceHuggingFace")),
                " · ",
                h("code", null, "node scripts/fetch-model.cjs"))
              : h("p", { className: "dci-set-desc" }, t("downloadHint")),
            running ? h("div", { className: "dci-set-progress" },
              h("div", { className: "dci-set-progress-track", role: "progressbar", "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": filePct },
                h("span", { style: { width: filePct + "%" } })),
              progressText ? h("div", { className: "dci-set-status" }, progressText) : null) : null,
            activeError ? h("p", { className: "dci-set-error" }, t("downloadFailed") + activeError) : null,
            dl && dl.state === "done" && !running ? h("p", { className: "dci-set-status" }, t("downloadDone")) : null),
          h("div", { className: "dci-set-model-actions" },
            h("label", { className: "dci-set-field" },
              h("span", { className: "dci-set-label" }, t("modelSource")),
              h("select", {
                className: "dci-set-select",
                value: modelDl.source,
                disabled: running || modelDl.busy,
                onChange: (event) => modelDl.setSource(event.target.value),
              },
                h("option", { value: "auto" }, t("sourceAuto")),
                h("option", { value: "modelscope" }, t("sourceModelscope")),
                h("option", { value: "huggingface" }, t("sourceHuggingFace")))),
            h("button", {
              type: "button",
              className: "dci-set-primary",
              disabled: running || modelDl.busy || !modelDl.loaded,
              onClick: () => { void modelDl.start(installed); },
            }, downloadLabel))),
        h("div", { className: "dci-set-actions" },
          h("button", { type: "submit", className: "dci-set-primary", disabled: editor.busy || !editor.dirty }, t(editor.busy ? "saving" : "save")),
          h("button", { type: "button", className: "dci-set-reset", disabled: editor.busy, onClick: editor.reset }, t("reset")),
          editor.notice ? h("span", { className: "dci-set-status" }, editor.notice) : null));
    }
    exports.__test = { CategoryBars, ProjectSwitcher, buildGraph, layout, buildModel, radialLayout, StarMap, SwimLanes, Inspector, IndexView, CodeidxChip, Donut, entitiesOf, toolCategory, projectOfRow, projectTimeline, normalizePath, parseArgs, compactArgs, isDeltaTool, SHOW_PANEL, SettingsRow };
    exports.inject = ["slots"];
    exports.apply = function apply(ctx, config) {
      // 插件页：本行唯一的配置页。面板里的开关已经移到这里。
      ctx.slots.inject("plugins.row.config", () =>
        ctx.slots.register({ name: "plugins.row.config", key: ROW_KEY }, SettingsRow));
      // DSH 0.4 的浏览器插件仍在 apply 中收到 Host 同步来的 volatile 配置；没有同步
      // 配置时仍用 index-inject 注入的 __CODEIDX_CONFIG__ 兜底。
      const panelOn = config && typeof config === "object" ? readPanel(config) : SHOW_PANEL;
      if (!panelOn) return;
      ctx.slots.inject("conversation.session.header.actions", () =>
        ctx.slots.register({ name: "conversation.session.header.actions", id: "dsh-codeidx", order: 120, label: "dsh-codeidx 索引服务" }, CodeidxChip));
      ctx.slots.inject("conversation.view", () =>
        ctx.slots.register({ name: "conversation.view", id: "dsh-codeidx", order: 12, label: "索引", inject: (sessionId) => ({ sessionId }) }, IndexView));
    };
    return module.exports;
  },
});
