import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { Config, apply, inject, name } from "../lib/index.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => readFileSync(join(ROOT, rel), "utf8");

const pkg = JSON.parse(read("package.json"));
assert.equal(pkg.name, "dsh-codeidx");
assert.equal(pkg.engines.dsh, "^0.4.0-rc.1", "DSH 0.4.0 series baseline");
assert.equal(pkg.dsh.bundle.patch, "./cordis.patch.yml");
assert.equal(pkg.dsh.client.platform, "web");
assert.equal(pkg.exports["./client"], "./lib/client.js");
for (const dir of ["lib", "scripts", "docs"]) assert.ok(pkg.files.includes(dir), dir + " must ship");
assert.ok(pkg.files.includes("CHANGELOG.md"), "changelog must ship in the plugin package");
// npm 形态：引擎在平台子包里、模型由用户自备，主包都不带。
for (const dir of ["bin", "models", "engine"]) assert.ok(!pkg.files.includes(dir), dir + " must NOT ship in the npm main package");
// 平台子包挂在 @thatgfsj scope 下：不带 scope 的一串相似新包名会被 npm 判为 spam。
assert.deepEqual(
  Object.keys(pkg.optionalDependencies).sort(),
  [
    "@thatgfsj/dsh-codeidx-darwin-arm64",
    "@thatgfsj/dsh-codeidx-linux-arm64",
    "@thatgfsj/dsh-codeidx-linux-x64",
    "@thatgfsj/dsh-codeidx-win32-x64",
  ],
  "one scoped optional dependency per supported platform",
);
for (const [name, version] of Object.entries(pkg.optionalDependencies)) {
  assert.equal(version, pkg.version, name + " must track the main package version");
}

const patch = read("cordis.patch.yml");
assert.match(patch, /id:\s*dsh-codeidx/);

const client = read("lib/client.js");
assert.match(client, /window\.__ModuleLoader__\.load\(/);
assert.match(client, /"conversation\.view"/);
assert.match(client, /dci-stage/);
assert.match(client, /buildGraph/);
assert.match(client, /CATEGORIES/);
assert.match(client, /activity/);
assert.match(client, /dci-star-legend/, "star ring carries the directory chart legend");
assert.match(client, /function allocateBand/, "planets spread across orbits");
assert.match(client, /function placeOnOrbits/, "each orbit distributes planets around the full circle");
assert.match(client, /onPick\(\{ type: "dir", id: arc\.dir \}\)/, "star-map directory slices are selectable");
assert.match(client, /focus\.type === "dir"/, "directory focus highlights the directory entities");
assert.match(client, /strokeWidth: width/, "selected directory slice grows radially");
assert.match(client, /ringInset/, "dense star map shrinks the directory ring inward");
assert.match(client, /exports\.apply = function apply\(ctx, config\)/, "browser plugin accepts synced configuration in apply");

const exe = join(ROOT, "bin", process.platform === "win32" ? "codeidx-mcp.exe" : "codeidx-mcp");
assert.ok(existsSync(exe), "engine binary missing: " + exe);
assert.ok(statSync(exe).size > 100_000);
const ortName = process.platform === "win32" ? "onnxruntime.dll" : process.platform === "darwin" ? "libonnxruntime.dylib" : "libonnxruntime.so";
// ONNX Runtime 动态库仅在 Windows 包内自带；Unix 平台由 ort-load-dynamic 的环境或
// 系统提供，源码构建版在 CI 中通过 smoke test 验证，这里不强制要求。
if (process.platform === "win32") assert.ok(existsSync(join(ROOT, "bin", ortName)), ortName + " missing");
const modelDir = join(ROOT, "models", "models--Xenova--bge-small-zh-v1.5", "snapshots", "modelscope-master");
assert.ok(existsSync(join(modelDir, "onnx", "model.onnx")));

assert.equal(name, "dsh-codeidx");
assert.deepEqual(inject, ["mcpManager"]);

const recorded = { mcp: [], routes: [], effects: [], handlers: new Map() };
const ctx = {
  mcpManager: {
    register(server, entry) { recorded.mcp.push({ server, entry }); return () => {}; },
    list: () => [{ name: "dsh-codeidx", configured: false, status: { state: "connected", toolCount: 14 } }],
    restart: () => {},
  },
  webServer: { register(route) { recorded.routes.push(route); return () => {}; } },
  effect(factory) { recorded.effects.push(factory()); },
  on(event, handler, options) { recorded.handlers.set(event, { handler, options }); return () => {}; },
  workspaceRegistry: { list: () => [{ defaultEnvironmentId: "env-verify" }], environments: { mainDirectory: () => "E:/dsh/插件" } },
};

apply(ctx);

const [registration] = recorded.mcp;
assert.equal(registration.server, "dsh-codeidx");
assert.ok(existsSync(registration.entry.command));
assert.ok(registration.entry.env.HF_HOME.startsWith(ROOT));

const subscription = recorded.handlers.get("session/event");
assert.ok(subscription, "session/event must be subscribed");
assert.deepEqual(subscription.options, { global: true });
const injectSubscription = recorded.handlers.get("webserver/index-inject");
assert.ok(injectSubscription, "webserver/index-inject must be subscribed");
assert.deepEqual(injectSubscription.options, { global: true });

const byPath = new Map(recorded.routes.map((entry) => [entry.path, entry]));
const route = byPath.get("/dsh-codeidx/api");
assert.ok(route, "prefix API route registered");
assert.equal(route.kind, "prefix");
assert.ok(byPath.get("/dsh-codeidx/api/stream"), "SSE stream route registered");
assert.equal(byPath.get("/dsh-codeidx/api/stream").kind, "exact");
assert.ok(byPath.get("/dsh-codeidx/api/config"), "config route registered");
assert.equal(byPath.get("/dsh-codeidx/api/config").kind, "exact");
for (const entry of recorded.routes) {
  assert.equal(entry.auth, "required", entry.path + " must require host authentication");
}

const session = { id: "session-verify" };
const emit = (event) => subscription.handler(session, event);

// direct tool call + result
emit({ seq: 1, time: 1000, type: "tool/call", data: { turn: 1, step: 1, callId: "c1", name: "mcp__codeidx__mount_project", arguments: JSON.stringify({ path: "E:/proj" }) } });
emit({ seq: 2, time: 1812, type: "tool/result", data: { message: { toolCallId: "c1", content: [{ type: "text", text: '{"files":6,"symbols":15}' }], isError: false } } });
// nested PTC dispatch (run_code -> codeidx tool), start then settled
emit({ seq: 3, time: 2000, type: "tool/ptc-dispatch-start", data: { rootCallId: "r1", subCallId: "s1", name: "mcp__codeidx__search_code", arguments: { query: "x" } } });
emit({ seq: 4, time: 2080, type: "tool/ptc-dispatch", data: { rootCallId: "r1", subCallId: "s1", name: "mcp__codeidx__search_code", arguments: { query: "x" }, isError: false, content: [{ type: "text", text: "# search hits=2" }] } });
// a nested non-codeidx dispatch must be ignored
emit({ seq: 5, time: 2100, type: "tool/ptc-dispatch", data: { subCallId: "s2", name: "ops_bash", arguments: {}, isError: false, content: [] } });
// an unfinished call stays visible
emit({ seq: 6, time: 3000, type: "tool/ptc-dispatch-start", data: { subCallId: "s3", name: "mcp__codeidx__trace_calls", arguments: { symbol: "dispatch" } } });
// Two concurrent direct calls settle out of order; matching remains keyed by each call ID.
emit({ seq: 7, time: 4000, type: "tool/call", data: { turn: 2, step: 1, callId: "c4", name: "mcp__dsh-codeidx__mount_project", arguments: JSON.stringify({ path: "E:/slow" }) } });
emit({ seq: 8, time: 4001, type: "tool/call", data: { turn: 2, step: 2, callId: "c5", name: "mcp__dsh-codeidx__list_mounted_projects", arguments: "{}" } });
emit({ seq: 9, time: 4010, type: "tool/result", data: { message: { toolCallId: "c5", content: [{ type: "text", text: "list finished first" }], isError: false } } });
emit({ seq: 10, time: 4020, type: "tool/result", data: { message: { toolCallId: "c4", content: [{ type: "text", text: "mount finished second" }], isError: false } } });

const body = await (await route.resource(new Request("http://local/dsh-codeidx/api/activity?session=session-verify"))).json();
assert.equal(body.count, 5, "four settled codeidx calls + one running");
assert.deepEqual(body.ops.map((op) => op.tool), ["mount_project", "search_code", "trace_calls", "mount_project", "list_mounted_projects"]);
// Concurrent direct calls settle out of order; each result must update its own ledger call ID.
const interleaved = new Map(body.ops.map((op) => [op.callId, op]));
assert.equal(interleaved.get("c1").ok, true, "mount response is matched to its request ID");
assert.equal(interleaved.get("s1").text, "# search hits=2", "nested search result is matched to its call ID");
assert.equal(interleaved.get("c4").text, "mount finished second");
assert.equal(interleaved.get("c5").text, "list finished first");
assert.equal(body.ops[0].ok, true);
assert.equal(body.ops[0].ms, 812);
assert.equal(body.ops[1].ok, true);
assert.equal(body.ops[1].ms, 80);
assert.equal(body.ops[1].text, "# search hits=2");
assert.equal(body.ops[2].ok, null, "running call reports a null outcome");
assert.ok(body.ledger.events >= 10);
assert.ok(body.ledger.codeidxCalls >= 5);

// isolation
const other = await (await route.resource(new Request("http://local/dsh-codeidx/api/activity?session=session-nope"))).json();
assert.equal(other.count, 0);

// backfill from a persisted session log, when one with codeidx work exists
const sessionsRoot = join(homedir(), ".dsh", "sessions");
let backfilled = null;
if (existsSync(sessionsRoot)) {
  const candidates = [];
  for (const bucket of readdirSync(sessionsRoot)) {
    const bucketPath = join(sessionsRoot, bucket);
    if (!statSync(bucketPath).isDirectory()) continue;
    for (const sessionDir of readdirSync(bucketPath)) {
      const dir = join(bucketPath, sessionDir);
      if (!statSync(dir).isDirectory()) continue;
      const files = readdirSync(dir).filter((f) => f.startsWith("session."));
      if (files.length === 0) continue;
      const mtime = statSync(join(dir, files[0])).mtimeMs;
      candidates.push({ id: sessionDir, mtime });
    }
  }
  candidates.sort((a, b) => b.mtime - a.mtime);
  for (const candidate of candidates.slice(0, 6)) {
    const res = await (await route.resource(new Request("http://local/dsh-codeidx/api/activity?session=" + encodeURIComponent(candidate.id)))).json();
    if (res.count > 0) { backfilled = res; break; }
  }
}
if (backfilled) {
  assert.ok(backfilled.ops.every((op) => /^[a-z_]+$/.test(op.tool)));
  console.log("backfill ok: " + backfilled.count + " ops from " + backfilled.ops[0].sessionId);
} else {
  console.log("backfill: no session log with codeidx work found (skipped)");
}

assert.equal((await route.resource(new Request("http://local/dsh-codeidx/api/mount?path=E:/x"))).status, 404);
const status = await (await route.resource(new Request("http://local/dsh-codeidx/api/status"))).json();
assert.equal(status.ok, true);
assert.equal(status.server.registered, true);
assert.equal(status.workspace, "E:/dsh/插件", "status reports the default environment main directory");
assert.ok(status.download && typeof status.download === "object", "status exposes model download progress");
assert.equal(status.download.state, "idle", "download state starts idle");
assert.ok(Array.isArray(status.model.sources) && status.model.sources.length === 2, "model status lists both sources");
const badDownloadRes = await route.resource(new Request("http://local/dsh-codeidx/api/model/download?source=unknown"));
assert.equal(badDownloadRes.status, 400, "unknown model download source is rejected");

// --- SSE push instead of polling -------------------------------------------
const frames = [];
const fakeRes = {
  writeHead: () => {},
  write: (chunk) => { frames.push(String(chunk)); },
  on: () => {},
};
const streamRoute = byPath.get("/dsh-codeidx/api/stream");
streamRoute.handler({ url: "/dsh-codeidx/api/stream?session=" + encodeURIComponent(session.id) }, fakeRes);
assert.ok(frames.some((frame) => frame.indexOf("retry:") === 0), "SSE handshake frame written");
emit({ seq: 20, time: 3_000, type: "tool/call", data: { turn: 1, step: 3, callId: "call-9", name: "mcp__codeidx__get_repo_map", arguments: '{"path":"E:/proj"}' } });
const pushed = frames.filter((frame) => frame.indexOf("data:") === 0);
assert.equal(pushed.length, 1, "a ledger entry is pushed to the subscriber");
const pushedPayload = JSON.parse(pushed[0].slice(5).trim());
assert.equal(pushedPayload.type, "op");
assert.equal(pushedPayload.op.tool, "get_repo_map");

// --- config endpoint --------------------------------------------------------
const configRes = {
  writeHead: () => {},
  end: (body) => { configRes.body = String(body); },
};
byPath.get("/dsh-codeidx/api/config").handler({ method: "GET", url: "/dsh-codeidx/api/config" }, configRes);
const configBody = JSON.parse(configRes.body);
assert.equal(configBody.ok, true);
assert.equal(typeof configBody.config.panel, "boolean");

for (const dispose of recorded.effects) if (typeof dispose === "function") dispose();

// --- 面板样式：独立文件 + 主题令牌 ------------------------------------------
const panelCss = join(ROOT, "lib", "panel.css");
assert.ok(existsSync(panelCss), "panel.css must ship next to the bundle");
const css = readFileSync(panelCss, "utf8");
assert.match(css, /--dsw-alias-bg-layer-1/, "surfaces come from host theme tokens");
assert.match(css, /--dsw-alias-label-primary/, "text comes from host theme tokens");
assert.ok(!/#0a0e13|#0f151d|#1a212b|#0b1016/.test(css), "panel chrome must not hardcode the old dark palette");
assert.match(client, /\/dsh-codeidx\/asset\/panel\.css/, "the bundle links the stylesheet");
assert.match(client, /const PLUGIN = "dsh-codeidx";/, "the client names the plugin identity once");
assert.match(client, /const API = "\/" \+ PLUGIN \+ "\/api";/, "the client derives the API prefix from it");
assert.match(client, /const CSS_HREF = "\/" \+ PLUGIN \+ "\/asset\/panel\.css";/, "the stylesheet path derives from it too");
assert.match(client, /existing\.setAttribute\("href", CSS_HREF\)/, "a stale stylesheet link is corrected after a path rename");
assert.ok(!client.includes("const CSS = ["), "styles live in panel.css, not in the bundle");
assert.ok(byPath.get("/dsh-codeidx/asset/panel.css"), "stylesheet route registered");
assert.match(css, /backdrop-filter:\s*blur/, "the panel blurs what sits behind it");
assert.match(css, /color-mix\(in srgb/, "translucent surfaces stay theme-driven");
assert.match(css, /\.dci-set-progress-track/, "model download progress bar has styles");
assert.match(css, /\.dci-set-select/, "model source selector has styles");
assert.match(css, /\.dci-star-legend-row\[data-on="true"\]/, "active directory legend row is highlighted");
assert.ok(!/\.dci-split\b/.test(css), "no extra draggable divider bars in the panel");
assert.ok(!/col-resize/.test(css), "nothing advertises a column-resize cursor any more");
assert.match(css, /\.dci-left\b/, "the left column wraps the project switcher above a scrolling timeline");
assert.ok(!/\.dci-projects\s*\{[^}]*position:\s*sticky/.test(css), "the project switcher is not sticky inside the scroller");
assert.match(css, /overscroll-behavior:\s*contain/, "each column keeps its own wheel scrolling");
assert.match(css, /grid-template-columns:\s*260px minmax\(0, 1fr\) 330px/, "the three columns are fixed again");
assert.match(css, /--dci-lane-even:\s*color-mix\(in srgb, var\(--dsw-alias-label-primary\)/, "lane stripes are foreground tints, visible on light and dark themes");
assert.match(css, /--dci-lane-odd:\s*color-mix\(in srgb, var\(--dsw-alias-label-primary\)/, "the alternating stripe is a foreground tint too");
assert.ok(!/#0c1117|#0e141b/.test(css + client), "no hard-coded lane palette is left");
assert.ok((client.match(/var\(--dci-accent-[a-z]+, #[0-9a-f]{6}\)/g) || []).length >= 9, "every category colour carries a hex fallback");
assert.match(client, /function projectTimeline\(rows, roots\)/, "rows are attributed along the mount timeline");
assert.match(client, /rowProject\.get\(opKey\(op\)\)/, "the project scope filters through that attribution");
assert.match(css, /--dci-lane-even:/, "swim-lane stripes are theme-derived variables");
assert.match(css, /\.dci-projects\s*\{/, "the project switcher panel has its own block");
assert.match(css, /\.dci-project\[data-on="true"\]/, "the active project is highlighted");
assert.match(css, /\.dci-donut-row\[data-on="true"\]/, "an active donut legend row is highlighted");
assert.ok(!/#0c1117|#0e141b|#9aa6b6|#18202a/.test(css + client), "no hardcoded dark palette is left in the panel or the lanes");
assert.match(client, /addEventListener\("wheel", onNativeWheel, \{ passive: false \}\)/, "star-map zoom is a non-passive listener");
assert.ok(!/startResize/.test(client), "no divider drag handler is left in the bundle");
assert.match(client, /function projectOfRow/, "calls are attributed to mounted projects");
assert.match(client, /className: "dci-projects"/, "the timeline column carries the project switcher");
assert.match(client, /onClick: \(\) => onPick\(item\.path\)/, "clicking a project scopes the view");
assert.match(client, /h\(ProjectSwitcher, \{ items: projectItems, project, total: globalModel\.rows\.length, onPick: setProject \}\)/, "the switcher is wired to the view scope");
assert.match(client, /items\.length > 1/, "a merged “all projects” row appears only when several are mounted");
assert.match(client, /className: "dci-donut-row"/, "donut legend rows are buttons");
assert.match(client, /onClick: \(\) => pickCat\(item\.id\)/, "a donut slice selects its category");
assert.match(client, /focus\.type === "cat"/, "category focus is handled");
assert.ok(!/COLUMNS_KEY/.test(client), "no column-width storage is left in the bundle");
assert.match(client, /resetKey: project/, "the star map is told when the project changes");
assert.match(client, /\}, \[resetKey\]\);/, "switching projects recentres the star map");
assert.match(client, /className: "dci-recenter"/, "a one-click recentre control exists");
assert.ok(!/onWheel,/.test(client), "no passive onWheel handler is left on the star map");
assert.match(client, /id: "dsh-codeidx", order: 12/, "the view cell uses the plugin identity");
const zh = JSON.parse(read("locale/zh.json"));
const en = JSON.parse(read("locale/en.json"));
assert.ok(zh.meta.title.startsWith("dsh-codeidx"), "the localized title names dsh-codeidx");
assert.ok(en.meta.title.startsWith("dsh-codeidx"), "the English title names dsh-codeidx");
assert.match(patch, /- id: dsh-codeidx/, "the loader row id matches the plugin identity");

// --- 开关只在插件页 ---------------------------------------------------------
// 宿主投影靠 isNativeConfigSchema（Symbol.for("schemastery") 标记 + type + meta），
// 激活校验靠 Standard Schema。两者缺一，插件页就只剩「不可用」。
const SCHEMASTERY = Symbol.for("schemastery");
assert.equal(Config[SCHEMASTERY], true, "Config must carry the native schemastery marker");
assert.equal(typeof Config.type, "string", "Config exposes a native schema type");
assert.ok(Config.meta && typeof Config.meta === "object", "Config exposes native schema meta");
assert.equal(Config.type, "object", "row Config projects as an object schema");
assert.equal(Config.dict.panel.type, "boolean", "the panel switch is a boolean field");
assert.equal(Config.dict.panel[SCHEMASTERY], true, "the field carries the marker too");
assert.equal(Config.dict.panel.meta.volatile, true, "the switch stays editable without a restart");
assert.equal(Config.dict.panel.meta.default, true, "the panel switch defaults to on");
assert.equal(typeof Config["~standard"].validate, "function", "Standard Schema validate is present");
assert.equal(Config["~standard"].validate({}).value.panel, true, "an empty row config resolves to panel: on");
assert.equal(Config["~standard"].validate({ panel: false }).value.panel, false, "an explicit off survives validation");
assert.equal(Config["~standard"].validate({ panel: { get: () => false } }).value.panel, false, "a volatile reference is unwrapped");
// dsh-settings 的 plainSchema() 会对「每个字段节点」调 toJSON() 再 new z(...) 重建表单；
// 字段缺这个方法 → settings/describe 抛 `schema.toJSON is not a function` → 桌面端开不了窗。
assert.equal(typeof Config.toJSON, "function", "the root node serializes for settings/describe");
assert.equal(typeof Config.dict.panel.toJSON, "function", "every field node serializes for settings/describe");
assert.equal(Config.toJSON().dict.panel.type, "boolean", "toJSON keeps the shape the host reads");
assert.deepEqual(Config.toJSON().dict.panel.meta.volatile, true, "volatile survives serialization");
assert.ok(!JSON.stringify(Config.toJSON()).includes("function"), "serialized schema is plain JSON");
assert.match(client, /plugins\.row\.config/, "settings page registered on the row slot");
assert.match(client, /useModelDownload/, "settings page tracks model download state");
assert.match(client, /model\/download/, "settings page can trigger model download");
assert.match(client, /value: "auto"/, "download source selector offers auto");
assert.match(client, /value: "modelscope"/, "download source selector offers ModelScope");
assert.match(client, /value: "huggingface"/, "download source selector offers HuggingFace");
assert.match(client, /key: ROW_KEY/, "the settings page keys by <package>#<row id>");
assert.match(client, /const ROW_KEY = PACKAGE \+ "#" \+ ROW_ID/, "the row key is composed from the package name and patch row id");
assert.ok(!client.includes("key: ROW_ID + \"#\" + ROW_ID"), "the row id alone never keys the slot");
assert.ok(!client.includes("disablePanel"), "no in-panel switch left");
const postRes = { status: 0, writeHead(status) { this.status = status; }, end(body) { this.body = String(body); } };
byPath.get("/dsh-codeidx/api/config").handler({ method: "POST", url: "/dsh-codeidx/api/config" }, postRes);
assert.equal(postRes.status, 405, "the switch is not writable over HTTP any more");

// 行配置 → /dsh-codeidx/api/config：插件页保存的值（volatile 引用或普通布尔）都要如实反映。
const readConfig = (rowConfig) => {
  const routes = [];
  apply({
    mcpManager: { register: () => () => {}, list: () => [], restart: () => {} },
    webServer: { register(route) { routes.push(route); return () => {}; } },
    effect(fn) { return fn(); },
    on: () => () => {},
    workspaceRegistry: { list: () => [{ defaultEnvironmentId: "env-verify" }], environments: { mainDirectory: () => "E:/dsh/插件" } },
  }, rowConfig);
  const route = routes.find((entry) => entry.path === "/dsh-codeidx/api/config");
  assert.ok(route, "config route registered for every activation");
  const res = { status: 0, writeHead(status) { this.status = status; }, end(body) { this.body = String(body); } };
  route.handler({ method: "GET", url: "/dsh-codeidx/api/config" }, res);
  assert.equal(res.status, 200, "GET returns the effective switches");
  return JSON.parse(res.body).config;
};
assert.equal(readConfig({}).panel, true, "no row config means the panel is on");
assert.equal(readConfig({ panel: false }).panel, false, "an explicit off reaches the effective switches");
assert.equal(readConfig({ panel: { get: () => false } }).panel, false, "a volatile reference is unwrapped for the page");
// --- 路由鉴权：交给 DSH 0.4 WebServer 的 auth: "required" --------------------
const hostSource = read("lib/index.js");
assert.ok(!/ctx\.get\(["']connection["']\)|typeof connection\.requestRejection/.test(hostSource),
  "DSH 0.3 removed connection.requestRejection and 0.4 keeps host-owned auth; the host must not call it");
assert.match(hostSource, /model\/download/, "host API exposes model download");
assert.match(hostSource, /from "\.\/model\.js"/, "host uses the shared model module");
let touchedConnection = false;
const guarded = [];
apply({
  mcpManager: { register: () => () => {}, list: () => [], restart: () => {} },
  webServer: { register(route) { guarded.push(route); return () => {}; } },
  effect(fn) { return fn(); },
  on: () => () => {},
  workspaceRegistry: { list: () => [{ defaultEnvironmentId: "env-verify" }], environments: { mainDirectory: () => "E:/dsh/插件" } },
  get(service) {
    if (service === "connection") touchedConnection = true;
    return undefined;
  },
}, {});
assert.ok(!touchedConnection, "the host plugin must not read the removed connection service");
assert.equal(guarded.length, 4, "the API prefix, stream, stylesheet, and config routes are registered");
for (const entry of guarded) assert.equal(entry.auth, "required", entry.path + " must declare auth: required");
const prefix = guarded.find((entry) => entry.kind === "prefix");
assert.ok(prefix, "the API prefix is registered with host authentication");
assert.equal((await prefix.resource(new Request("http://local/dsh-codeidx/api/status"))).status, 200,
  "the route resource is reached after WebServer authentication");
for (const path of ["/dsh-codeidx/api/stream", "/dsh-codeidx/api/config", "/dsh-codeidx/asset/panel.css"]) {
  const route = guarded.find((entry) => entry.path === path);
  assert.ok(route, path + " is registered");
  assert.equal(route.auth, "required", path + " requires host authentication");
}
console.log("ok: manifest, identity, MCP registration, ledger, status API, host auth, panel.css (blur/splitter/scroll) + row config");
