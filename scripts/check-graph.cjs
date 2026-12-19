// Execute the built client bundle in a stub browser environment: registers both
// slot entries, exercises the graph builder/layout on realistic tool bodies,
// and renders both components.
const assert = require("assert");
const path = require("path");

const registrations = [];
let loaded = null;

global.window = { __ModuleLoader__: { load: (def) => { loaded = def; } } };
global.document = {
  querySelector: () => null,
  createElement: () => ({ dataset: {}, textContent: "" }),
  head: { appendChild: () => {} },
  addEventListener: () => {},
  removeEventListener: () => {},
};
global.setInterval = () => 0;
global.clearInterval = () => {};
global.fetch = async () => ({ ok: true, json: async () => ({ ok: true, ops: [] }) });

const React = {
  createElement: (type, props, ...children) => ({ type, props, children }),
  useState: (initial) => [typeof initial === "function" ? initial() : initial, () => {}],
  useEffect: () => {},
  useMemo: (factory) => factory(),
  useCallback: (fn) => fn,
  useRef: (initial) => ({ current: initial ?? null }),
};

const requireStub = (id) => {
  if (id === "react") return React;
  if (id === "react/jsx-runtime") return { jsx: React.createElement, jsxs: React.createElement, Fragment: "Fragment" };
  throw new Error("unexpected module request: " + id);
};

require(path.join(__dirname, "..", "lib", "client.js"));
assert.ok(loaded, "bundle must call window.__ModuleLoader__.load");
assert.equal(loaded.id, "dsh-codeidx");
const exportsObject = loaded.factory(requireStub);
assert.deepEqual(exportsObject.inject, ["slots"]);
assert.equal(typeof exportsObject.apply, "function");

const ctx = {
  slots: {
    inject(slotName, factory) { factory(); return () => {}; },
    register(options, component) { registrations.push({ options, component }); return () => {}; },
  },
};
exportsObject.apply(ctx);

assert.equal(registrations.length, 3, "row settings + header action + conversation view expected");
const settings = registrations.find((r) => r.options.name === "plugins.row.config");
const header = registrations.find((r) => r.options.name === "conversation.session.header.actions");
const view = registrations.find((r) => r.options.name === "conversation.view");
assert.ok(header && view, "header action and conversation view must register");
// 面板开关只在插件页：这一行的配置页必须挂在 plugins.row.config 上。
assert.ok(settings, "row settings page must register on plugins.row.config");
assert.equal(settings.options.key, "dsh-codeidx#dsh-codeidx");
assert.equal(typeof settings.component, "function");
assert.equal(view.options.id, "dsh-codeidx");
assert.equal(view.options.order, 12);
assert.equal(view.options.label, "索引");
assert.deepEqual(Object.keys(view.options.inject("session-test-1234")), ["sessionId"]);

// --- graph projection -------------------------------------------------------
const X = exportsObject.__test;
const { buildGraph, layout, entitiesOf, toolCategory, isDeltaTool } = X;
const mountText = JSON.stringify({ mounted: true, path: "E:/proj", files: 187, symbols: 1423, vector: true, elapsed_ms: 812 });
const ops = [
  { callId: "c1", tool: "mount_project", argsRaw: JSON.stringify({ path: "E:/proj" }), startedAt: 1, ms: 812, ok: true, text: mountText },
  { callId: "c2", tool: "search_code", argsRaw: JSON.stringify({ path: "E:/proj", query: "dispatch" }), startedAt: 2, ms: 12, ok: true,
    text: '# search hits=1\n@"src/lib.rs"\n1\t27-32\t15.98\t"symbol"\t"snippet"' },
  { callId: "c3", tool: "trace_calls", argsRaw: JSON.stringify({ path: "E:/proj", symbol: "dispatch" }), startedAt: 3, ms: 40, ok: true,
    text: 'flow roots=1 dir=down\ndispatch @"src/lib.rs":46 …(+2)\n  route_table @"src/lib.rs":17 unique\n    forge @"src/lib.rs":35' },
  { callId: "c4", tool: "read_symbol", argsRaw: JSON.stringify({ path: "E:/proj", file_path: "src/lib.rs", symbol_name: "dispatch" }), startedAt: 4, ms: 3, ok: false, text: "error: boom" },
];

assert.equal(toolCategory("mount_project"), "lifecycle");
assert.equal(toolCategory("search_code"), "search");
assert.equal(toolCategory("get_repo_map"), "structure");
assert.equal(toolCategory("read_symbol"), "symbol");
assert.equal(toolCategory("trace_calls"), "chain");
assert.equal(toolCategory("lsp_hover"), "lsp");

const mountEntities = entitiesOf(ops[0]);
assert.equal(mountEntities.project, "E:/proj");
assert.deepEqual(entitiesOf(ops[1]).files, ["src/lib.rs"]);
const chainEntities = entitiesOf(ops[2]);
assert.ok(chainEntities.symbols.length >= 2, "trace body yields symbols");
assert.ok(chainEntities.chains.length >= 1, "trace body yields chain edges");

const graph = buildGraph(ops);
const kinds = graph.nodes.map((node) => node.kind);
assert.equal(graph.nodes.filter((node) => node.kind === "tool").length, 4);
assert.ok(kinds.includes("project"), "mount yields a project node");
assert.ok(kinds.includes("file"), "search/trace yield file nodes");
assert.ok(kinds.includes("symbol"), "trace yields symbol nodes");
assert.ok(graph.edges.some((edge) => edge.kind === "chain"), "chain edges present");
assert.ok(graph.edges.some((edge) => edge.kind === "touch"), "touch edges present");
const duplicate = graph.nodes.filter((node) => node.kind === "file" && node.path === "src/lib.rs");
assert.equal(duplicate.length, 1, "files are deduplicated across calls");

// --- incremental change marks ----------------------------------------------
const deltaOp = {
  callId: "c5", tool: "sync_project", argsRaw: JSON.stringify({ path: "E:/proj" }),
  startedAt: 5, ms: 9, ok: true,
  text: "modified src/lib.rs, added src/new.ts, removed old/gone.py",
};
assert.equal(toolCategory("sync_project"), "delta");
assert.equal(isDeltaTool("sync_project"), true);
assert.equal(isDeltaTool("mount_project"), false);
assert.deepEqual(entitiesOf(deltaOp).changed, ["src/lib.rs", "src/new.ts", "old/gone.py"]);
const gdDelta = { ...deltaOp, text: "# sync_project files_read=1 files_hashed=0 files_parsed=0 files_written=0 failed=1 failed_files=1 failed_files_truncated=0\nscene/player.gd" };
assert.deepEqual(entitiesOf(gdDelta).changed, [], "failed syncs are not successful changes");
assert.deepEqual(entitiesOf(gdDelta).failed, ["scene/player.gd"], "GDScript failure paths remain visible for diagnosis");
assert.equal(entitiesOf(gdDelta).syncStats.files_parsed, 0);
const compactFailures = {
  ...gdDelta,
  text: ["# sync_project files_read=2 files_hashed=1 files_parsed=1 files_written=0 failed=2 failed_files=2 failed_files_truncated=0", "scene/player.gd", String.raw`src/special\tfile.rs`].join("\n"),
};
assert.deepEqual(entitiesOf(compactFailures).failed, ["scene/player.gd", "src/special\tfile.rs"], "compact output decodes escaped failed paths without confusing them for changes");
assert.equal(entitiesOf(compactFailures).syncStats.files_read, 2);
const jsonFailures = { ...compactFailures, text: JSON.stringify({ files_read: 2, files_hashed: 1, files_parsed: 0, files_written: 0, failed: 1, failed_files: ["scene/player.gd"], failed_files_truncated: false }) };
assert.deepEqual(entitiesOf(jsonFailures).failed, ["scene/player.gd"], "JSON sync reports preserve failed-file diagnostics");
assert.equal(entitiesOf(jsonFailures).syncStats.files_written, 0);
const withDelta = buildGraph(ops.concat([deltaOp]));
const changedNode = withDelta.nodes.filter((node) => node.kind === "file" && node.path === "src/lib.rs")[0];
assert.ok(changedNode && changedNode.changed === true, "sync-touched file carries the change mark");
assert.ok(withDelta.edges.some((edge) => edge.kind === "change"), "change edges are drawn");
assert.ok(withDelta.changed.includes("src/new.ts"));
const withFailure = buildGraph(ops.concat([gdDelta]));
const failedNode = withFailure.nodes.find((node) => node.kind === "file" && node.path === "scene/player.gd");
assert.ok(failedNode && failedNode.failed && !failedNode.changed, "failed paths are not presented as successful changes");
assert.ok(withFailure.edges.some((edge) => edge.kind === "failed"), "failure edges are distinct from successful change edges");
const recovered = buildGraph(ops.concat([gdDelta, { ...deltaOp, text: "modified scene/player.gd" }]));
const recoveredNode = recovered.nodes.find((node) => node.kind === "file" && node.path === "scene/player.gd");
assert.ok(recoveredNode && recoveredNode.changed && !recoveredNode.failed, "a later successful sync supersedes an earlier failed status");
const failureModel = X.buildModel([compactFailures]);
const failureOpInspector = JSON.stringify(X.Inspector({
  model: failureModel, focus: { type: "op", id: "c5" }, hover: null, onPick() {}, onHover() {},
}));
const failedFileInspector = JSON.stringify(X.Inspector({
  model: failureModel, focus: { type: "ent", id: "file:scene/player.gd" }, hover: null, onPick() {}, onHover() {},
}));
assert.ok(failureOpInspector.includes("同步失败") && failureOpInspector.includes("files_read"),
  "sync work counters and failure paths are visible in the DSH inspector");
assert.ok(failedFileInspector.includes("保留旧索引"), "failed-file detail explains that the previous index is retained");

// --- 项目归属：相对路径的检索/读符号也要算进「当时挂载的项目」 -------------
// 否则一选项目，星图只剩一个核心点：search_code 返回的是 crates/x/y.rs 这种相对路径，
// 前缀匹配不到任何项目根。
{
  const rows = X.buildModel([
    { callId: "p1", tool: "mount_project", argsRaw: JSON.stringify({ path: "E:/proj-a" }), startedAt: 1, ms: 5, ok: true, text: "{}" },
    // 相对路径：前缀匹配会落空，必须靠时间轴落到 proj-a
    { callId: "p2", tool: "search_code", argsRaw: JSON.stringify({ query: "x" }), startedAt: 2, ms: 5, ok: true, text: '@"src/core/lib.rs"\n1\t1-2\t1\t"s"\t"body"' },
    { callId: "p3", tool: "mount_project", argsRaw: JSON.stringify({ path: "E:/proj-b" }), startedAt: 3, ms: 5, ok: true, text: "{}" },
    { callId: "p4", tool: "search_code", argsRaw: JSON.stringify({ query: "y" }), startedAt: 4, ms: 5, ok: true, text: '@"app/config.ts"' },
    // 带绝对路径的调用：优先级高于"当时挂载的项目"
    { callId: "p5", tool: "sync_project", argsRaw: JSON.stringify({ path: "E:/proj-a" }), startedAt: 5, ms: 5, ok: true, text: "modified E:/proj-a/a.rs" },
  ]).rows;
  const owned = X.projectTimeline(rows, ["e:/proj-a", "e:/proj-b"]);
  assert.equal(owned.get("p1"), "e:/proj-a", "mount sets the project");
  assert.equal(owned.get("p2"), "e:/proj-a", "a relative path falls back to the project mounted at that moment");
  assert.equal(owned.get("p4"), "e:/proj-b", "the fallback follows the newest mount");
  assert.equal(owned.get("p5"), "e:/proj-a", "a declared path wins over the running mount");
  const scoped = rows.filter((row) => owned.get(row.key) === "e:/proj-a");
  assert.equal(scoped.length, 3, "scoping keeps mount+relative search for that project");
  const scopedFiles = X.buildModel(scoped.map((row) => row.op));
  assert.ok(scopedFiles.files.size >= 1, "the scoped model still has files to draw");
}

const positions = layout(graph.nodes, graph.edges, 1200, 760);
assert.equal(positions.size, graph.nodes.length, "every node is placed");
for (const value of positions.values()) {
  assert.ok(Number.isFinite(value.x) && Number.isFinite(value.y), "layout coordinates are finite");
}

// --- rendering smoke --------------------------------------------------------
const chipTree = header.component({});
assert.ok(chipTree && chipTree.type, "chip must render");
const viewTree = view.component({ sessionId: "session-test-1234" });
assert.ok(viewTree && viewTree.type, "view must render");
const serialized = JSON.stringify(viewTree);
assert.ok(serialized.includes("dci-stage"), "graph stage expected");
assert.ok(serialized.includes("等待 AI 的第一次 dsh-codeidx 调用"), "empty state expected");
assert.ok(!serialized.includes("dci-split"), "no draggable divider bars in the tree");
// 空态下舞台渲染的是空提示，不在 IndexView 里；星图单独渲染来验证「居中」控件。
const scenario = exportsObject.__test.buildModel(ops);
const starTree = exportsObject.__test.StarMap({ model: scenario, focus: null, hover: null, onPick() {}, onHover() {}, resetKey: "e:/proj" });
assert.ok(JSON.stringify(starTree).includes("dci-recenter"), "the star map offers a recentre control");
assert.ok(serialized.includes("dci-left"), "the left column wraps switcher + timeline");
// --- 星图几何：极坐标统计图，中心必须落在盒子正中，行星按轨道均匀分布 ----
for (const box of [{ w: 900, h: 420 }, { w: 520, h: 720 }, { w: 1200, h: 300 }, { w: 700, h: 700 }]) {
  const geo = exportsObject.__test.radialLayout(scenario, box);
  assert.equal(geo.cx, box.w / 2, "layout centre x = half width (" + box.w + "x" + box.h + ")");
  assert.equal(geo.cy, box.h / 2, "layout centre y = half height (" + box.w + "x" + box.h + ")");
  // 正圆：半径只跟短边有关，且有上限，环必须"小"
  const short = Math.min(box.w, box.h);
  assert.ok(geo.R1 <= Math.max(84, Math.round(short * 0.24)) + 1 && geo.R1 <= 220,
    "ring radius stays a small fraction of the short side (" + box.w + "x" + box.h + " -> " + geo.R1 + ")");
  assert.ok(geo.R1 < short / 2, "ring fits inside the panel");
  for (const value of geo.pos.values()) {
    assert.ok(Number.isFinite(value.x) && Number.isFinite(value.y), "grabbed coordinates stay finite");
  }
  const fileOrbits = geo.orbits && geo.orbits.files ? geo.orbits.files : [];
  assert.ok(fileOrbits.length >= 1, "at least one file orbit exists when files are present");
  const onOrbit = [...scenario.files.values()].every((file) => {
    const p = geo.pos.get(file.key);
    if (!p) return false;
    return fileOrbits.some((r) => Math.abs(Math.hypot(p.x - geo.cx, p.y - geo.cy) - r) < 0.6);
  });
  assert.ok(onOrbit, "every file sits on a file orbit (" + box.w + "x" + box.h + ")");
  assert.equal(geo.arcs.reduce((sum, arc) => sum + arc.count, 0), scenario.files.size, "directory chart covers every file");
  assert.ok(geo.arcs.every((arc) => arc.a1 > arc.a0), "directory arcs have positive spans");
}

// --- 高密度行星也要分布开：不允许两颗行星挤在同一位置 ---
{
  const X = exportsObject.__test;
  const files = new Map();
  const symbols = new Map();
  const projects = new Map([["E:/dense", { key: "project:E:/dense", path: "E:/dense", name: "dense", touches: [] }]]);
  for (let i = 0; i < 60; i += 1) {
    const path = "src/d" + (i % 5) + "/f" + i + ".ts";
    files.set(path, { key: "file:" + path, kind: "file", path, dir: "src/d" + (i % 5), name: "f" + i + ".ts", touches: [1], changed: false, failed: false, cats: {} });
  }
  for (let i = 0; i < 80; i += 1) {
    const path = "src/d" + (i % 5) + "/f" + (i % 60) + ".ts";
    symbols.set("sym:" + i, { key: "sym:" + i, kind: "symbol", name: "fn" + i, file: path, line: 1, touches: [1] });
  }
  const dense = { files, symbols, projects, chains: [] };
  const geo = X.radialLayout(dense, { w: 900, h: 560 });
  assert.ok(geo.orbits.files.length >= 2, "dense files spread across multiple orbits");
  const points = [...files.values()].concat([...symbols.values()]).map((item) => geo.pos.get(item.key)).filter(Boolean);
  for (let i = 0; i < points.length; i += 1) {
    for (let j = i + 1; j < points.length; j += 1) {
      const gap = Math.hypot(points[i].x - points[j].x, points[i].y - points[j].y);
      assert.ok(gap >= 12, "dense planets stay apart (" + gap.toFixed(1) + ")");
    }
  }
  const chartTree = JSON.stringify(X.StarMap({ model: dense, focus: null, hover: null, onPick() {}, onHover() {}, resetKey: "dense", size: { w: 900, h: 560 } }));
  assert.ok(chartTree.includes("dci-star-legend"), "directory legend is rendered");
  assert.ok(chartTree.includes("%"), "chart carries percentage labels or legend values");
}

// --- 核心点绝不重叠：重叠的命中区会让 hover 乒乓、星图闪烁 ------------------
{
  const X = exportsObject.__test;
  for (const n of [2, 3, 4, 6, 9, 12]) {
    const mountOps = Array.from({ length: n }, (_, i) => ({
      callId: "m" + i,
      tool: "mount_project",
      argsRaw: JSON.stringify({ path: "E:/p" + i }),
      startedAt: 1000 + i,
      ms: 10,
      ok: true,
      text: JSON.stringify({ path: "E:/p" + i, files: 3, symbols: 9 }),
    }));
    const pm = X.buildModel(mountOps);
    assert.equal(pm.projects.size, n, n + " 个项目都在模型里");
    for (const box of [{ w: 900, h: 420 }, { w: 360, h: 240 }, { w: 1200, h: 700 }]) {
      const geo = X.radialLayout(pm, box);
      const dots = [...pm.projects.values()].map((project) => geo.pos.get(project.key));
      for (let i = 0; i < dots.length; i += 1) {
        for (let j = i + 1; j < dots.length; j += 1) {
          const gap = Math.hypot(dots[i].x - dots[j].x, dots[i].y - dots[j].y);
          assert.ok(gap >= 2 * geo.projectR,
            n + " 个项目 / " + box.w + "x" + box.h + "：核心点不允许重叠（间距 " + gap.toFixed(1) + " < " + (2 * geo.projectR) + "）");
        }
      }
      // 命中区（半径 projectR+6）之间也要留缝，否则 hover 会在两个点之间来回跳
      for (let i = 0; i < dots.length; i += 1) {
        for (let j = i + 1; j < dots.length; j += 1) {
          const gap = Math.hypot(dots[i].x - dots[j].x, dots[i].y - dots[j].y);
          assert.ok(gap > 2 * (geo.projectR + 1),
            n + " 个项目：命中区也不许交叉（" + gap.toFixed(1) + "）");
        }
      }
    }
  }
}

// 舞台静止时变换必须是单位矩阵：任何残留的偏移都意味着"没居中"
const mapTree = view.component({ sessionId: "geometry" });
assert.ok(mapTree && mapTree.type, "view still renders with the adaptive stage");
// 直接渲染 StarMap（空态视图里没有星图），检查环的形状与静止变换
const sizedStar = JSON.stringify(exportsObject.__test.StarMap({
  model: scenario, focus: null, hover: null, onPick() {}, onHover() {},
  resetKey: "geometry", size: { w: 900, h: 420 },
}));
assert.ok(sizedStar.includes('"circle"'), "rings are drawn as circles");
assert.ok(!sizedStar.includes('"ellipse"'), "rings are never ellipses");
assert.ok(sizedStar.includes("translate(450 210) scale(1) translate(-450 -210)"),
  "at rest the map transform is the identity about the panel centre (900x420 -> 450,210)");

console.log("ok: 3 slots, graph projection (" + graph.nodes.length + " nodes / " + graph.edges.length + " edges), layout, adaptive geometry, render verified");
