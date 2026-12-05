/**
 * 视觉预览：把 lib/client.js 的组件树渲染成静态 HTML，交给无头浏览器截图。
 *
 * 用途：`屏幕上看不到的东西（染色、对比度、布局）用真实渲染确认，而不是靠读代码猜。
 *
 *   node scripts/preview.cjs [输出目录]
 *
 * 产出 out/index.html + 各面板分块。截图（Windows，Edge）：
 *   msedge --headless=new --disable-gpu --hide-scrollbars --window-size=1400,1900 \
 *          --screenshot=out/preview.png file:///.../out/index.html
 *
 * 说明：这里的 React 是"够用就好"的替身——useState 只取初值、useEffect 不执行、
 * useMemo 直接算。所以它只验证「渲染结果」，不验证交互副作用。
 */
const { readFileSync, writeFileSync, mkdirSync } = require("node:fs");
const { dirname, join, resolve } = require("node:path");

const ROOT = resolve(dirname(__filename), "..");
const OUT = resolve(process.argv[2] || join(ROOT, ".preview"));

// ---- 浏览器环境替身 -------------------------------------------------------
const store = new Map();
const listeners = new Map();
global.window = {
  __ModuleLoader__: { load: (definition) => { global.__loaded = definition; } },
  localStorage: {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
  },
  addEventListener: (name, fn) => { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(fn); },
  removeEventListener: (name, fn) => { listeners.get(name)?.delete(fn); },
  location: { href: "http://127.0.0.1/preview" },
};
global.document = {
  querySelector: () => null,
  createElement: () => ({ dataset: {}, setAttribute() {} }),
  head: { appendChild() {} },
  body: { style: {} },
  addEventListener() {},
  removeEventListener() {},
};
global.navigator = { language: "zh-CN" };

// useOpsStream 用 useState([]) 起手、再用 effect 拉数据；effect 不执行，所以这里
// 让"空数组初值"直接吃种子数据，IndexView 才能带着真实调用渲染出来。
let SEED_OPS = null;
const seedState = (initial) => {
  if (Array.isArray(initial) && initial.length === 0 && SEED_OPS) return SEED_OPS;
  return typeof initial === "function" ? initial() : initial;
};
const React = {
  createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
  useState: (initial) => [seedState(initial), () => {}],
  useEffect: () => {},
  useMemo: (factory) => factory(),
  useCallback: (fn) => fn,
  useRef: (initial) => ({ current: initial }),
  useSyncExternalStore: (_subscribe, snapshot) => snapshot(),
  Fragment: "#fragment",
};

require(join(ROOT, "lib", "client.js"));
const X = global.__loaded.factory((id) => {
  if (id === "react") return React;
  throw new Error("unexpected module request: " + id);
}).__test;
const opKey = (o) => String(o.callId || o.startedAt || "");

// ---- 元素树 → HTML -------------------------------------------------------
const VOID = new Set(["br", "hr", "img", "input", "link", "meta"]);
const esc = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const cssName = (key) => (key.startsWith("--") ? key : key.replace(/[A-Z]/g, (c) => "-" + c.toLowerCase()));
// SVG 里 React 会把驼峰属性写成 kebab-case（strokeWidth -> stroke-width）；这里也一样，
// 否则浏览器把 strokeWidth 当未知属性丢掉，渲染结果会偏低（这次就被它骗过一次）。
// 少数属性必须保留驼峰（HTML 解析器有专门的修正表）。
const KEEP_CAMEL = new Set([
  "viewBox", "preserveAspectRatio", "gradientUnits", "gradientTransform", "patternUnits",
  "patternContentUnits", "patternTransform", "refX", "refY", "markerWidth", "markerHeight",
  "markerUnits", "clipPathUnits", "textLength", "startOffset", "spreadMethod", "pathLength",
  "lengthAdjust", "baseFrequency", "numOctaves", "stdDeviation", "filterUnits", "maskUnits",
  "attributeName", "repeatCount", "keySplines", "keyTimes", "calcMode",
]);
function svgName(key) {
  if (KEEP_CAMEL.has(key)) return key;
  if (!/[A-Z]/.test(key)) return key;
  return cssName(key);
}
function styleText(style) {
  return Object.entries(style)
    .filter(([, value]) => value !== undefined && value !== null && value !== false)
    .map(([key, value]) => cssName(key) + ":" + (typeof value === "number" ? value : String(value))).join(";");
}
function attrs(props) {
  const parts = [];
  for (const [key, value] of Object.entries(props)) {
    if (key === "key" || key === "ref" || key === "children" || key === "dangerouslySetInnerHTML") continue;
    if (typeof value === "function" || value === undefined || value === null || value === false) continue;
    const name = key === "className" ? "class" : key === "htmlFor" ? "for" : svgName(key);
    if (key === "style") {
      const text = styleText(value);
      if (text) parts.push('style="' + esc(text) + '"');
      continue;
    }
    if (value === true) { parts.push(name); continue; }
    if (/^on[A-Z]/.test(key)) continue;
    parts.push(name + '="' + esc(value) + '"');
  }
  return parts.length ? " " + parts.join(" ") : "";
}
function html(node) {
  if (node === null || node === undefined || node === false || node === true) return "";
  if (Array.isArray(node)) return node.map(html).join("");
  if (typeof node === "string" || typeof node === "number") return esc(node);
  if (typeof node.type === "function") return html(node.type({ ...node.props, children: node.children }));
  if (node.type === "#fragment") return node.children.map(html).join("");
  const tag = node.type;
  const body = node.children.map(html).join("");
  return "<" + tag + attrs(node.props) + ">" + (VOID.has(tag) ? "" : body + "</" + tag + ">");
}

// ---- 样例数据 -------------------------------------------------------------
const op = (callId, tool, args, text, startedAt, ms, ok) => ({
  callId, tool, argsRaw: JSON.stringify(args), text,
  startedAt, finishedAt: ms === null ? null : startedAt + ms, ms, ok,
});
const FILE_LINES = (paths) => paths.map((p) => '@"' + p + '"').join("\n");
const SEARCH_HITS = (path, rows) => '@"' + path + '"\n' + rows.join("\n");

const ops = [
  op("c1", "mount_project", { path: "E:/proj-a" }, JSON.stringify({ path: "E:/proj-a", files: 42, symbols: 620 }), 1000, 780, true),
  op("c2", "search_code", { query: "dispatch" }, SEARCH_HITS("src/core/lib.rs", ["1\t40-52\t9.1\t\"dispatch\"\t\"fn dispatch(x)\""]), 2100, 12, true),
  op("c3", "read_symbol", { symbol: "dispatch", file_path: "src/core/lib.rs" }, JSON.stringify({ file: "src/core/lib.rs", name: "dispatch", start_line: 40 }), 2400, 8, true),
  op("c4", "trace_calls", { symbol: "dispatch" }, 'dispatch @"src/core/lib.rs":40\n  route @"src/core/router.rs":17\n    forge @"src/core/forge.rs":35', 2600, 40, true),
  op("c5", "sync_project", { path: "E:/proj-a" }, "modified src/core/lib.rs\nmodified src/core/router.rs", 3000, 210, true),
  op("c6", "search_code", { query: "nothing" }, "no hits", 3200, 5, false),
  op("c7", "mount_project", { path: "E:/proj-b" }, JSON.stringify({ path: "E:/proj-b", files: 9, symbols: 88 }), 4000, 120, true),
  op("c8", "search_code", { query: "config" }, FILE_LINES(["app/config.ts", "app/env.ts"]), 4200, 30, true),
  op("c9", "get_repo_map", {}, FILE_LINES(["app/config.ts"]), 4400, null, null),
  op("c10", "mount_project", { path: "E:/proj-c" }, JSON.stringify({ path: "E:/proj-c", files: 1, symbols: 3 }), 4600, 90, true),
  op("c11", "lsp_hover", { file_path: "x.ts", line: 3 }, "language server not found", 4700, 6, false),
];

SEED_OPS = ops;
const model = X.buildModel(ops);
const columns = { left: 260, right: 330 };

const wrap = (markup, height) => '<div class="dci-view" style="height:' + height + 'px;border-radius:8px;overflow:hidden">' + markup + "</div>";
const projectItems = [
  { path: "e:/proj-a", name: "proj-a", ops: 6, files: new Set(["src/core/lib.rs", "src/core/router.rs"]), failed: 1, running: 0, lastAt: 9 },
  { path: "e:/proj-b", name: "proj-b", ops: 3, files: new Set(["app/config.ts"]), failed: 0, running: 1, lastAt: 8 },
];

// 项目清单（ProjectSwitcher 只需要这些字段）
function projectItemsForProbe() {
  return [...model.projects.values()].map((project, index) => ({
    path: project.path,
    name: project.name,
    ops: model.rows.filter((row) => row.ent.project === project.path).length + index + 1,
    files: new Set(model.rows.flatMap((row) => (row.ent.project === project.path ? row.ent.files : []))),
    failed: 0,
  }));
}

// 时间线行：和 IndexView 里同构的标记，用来验证"能不能滚"
const riverRows = Array.from({ length: 40 }, (_, i) => {
  const row = model.rows[i % model.rows.length];
  const cat = (model.rows.length && X.toolCategory(row.op.tool)) || "search";
  return '<div class="dci-op" data-state="ok" style="--c:' + (row.cat ? "#4f8cff" : "#4f8cff") + '">'
    + '<span class="n">' + (i + 1) + "</span><span class=\"t\">" + esc(row.op.tool) + "</span>"
    + '<span class="ms">' + (typeof row.op.ms === "number" ? row.op.ms + "ms" : "…") + "</span>"
    + '<span class="a">row ' + (i + 1) + " " + esc(cat) + "</span></div>";
}).join("");

const leftColumn = `
<div class="dci-view" style="height:340px">
  <div class="dci-main">
    <div class="dci-left">
      ${html(React.createElement(X.ProjectSwitcher, { items: projectItemsForProbe(), project: "", total: ops.length, onPick() {} }))}
      <div class="dci-river" data-probe="river">
        <div class="dci-river-head">时间线 · 最新在上 · 40</div>
        ${riverRows}
      </div>
    </div>
    <div class="dci-stage"></div>
    <div class="dci-insp"></div>
  </div>
</div>`;

const centerBlock = `
<div class="dci-stage" data-probe="stage" style="width:900px;height:420px">
  ${html(React.createElement(X.StarMap, { model, focus: null, hover: null, onPick() {}, onHover() {}, resetKey: "probe", size: { w: 900, h: 420 } }))}
</div>`;

const blocks = [
  ["左栏：切换器固定 + 时间线独立滚动（应有滚动条）", leftColumn],
  ["星图面板 900×420：核心点应落在正中", centerBlock],
  ["泳道 + 下方类别统计柱状图", wrap(html(React.createElement(X.SwimLanes, { model, focus: null, hover: null, onPick() {}, onHover() {} })), 430)],
  ["KPI 行在窄容器里自动换行（420px 宽）", '<div style="width:420px">' + wrap(html(React.createElement(X.IndexView, { sessionId: "narrow", ops })), 260) + "</div>"],
  ["挂载的项目切换器（选中 / 未选中 / 有失败）", wrap('<div style="padding:10px">' +
    html(React.createElement(X.ProjectSwitcher, { items: projectItems, project: "e:/proj-a", total: 11, onPick() {} })) + "</div>", 180)],
  ["整块视图（注入了数据的星图）", wrap(html(React.createElement(X.IndexView, { sessionId: "preview", ops })), 560)],
  ["选中 project-a 后的星图（时间轴归属，含相对路径调用）", (() => {
    const roots = [];
    for (const row of model.rows) { const p = row.ent && row.ent.project ? X.normalizePath(row.ent.project) : ""; if (p && !roots.includes(p)) roots.push(p); }
    const owned = X.projectTimeline(model.rows, roots);
    const scoped = ops.filter((o) => owned.get(opKey(o)) === "e:/proj-a");
    const scopedModel = X.buildModel(scoped);
    console.log("scoped proj-a: ops=" + scoped.length + " files=" + scopedModel.files.size +
      " symbols=" + scopedModel.symbols.size + " chains=" + scopedModel.chains.length +
      " projects=" + scopedModel.projects.size);
    // .dci-stage 才是星图的定位祖先（position:relative）；缺了它 inset:0 会按整页定位。
    return wrap('<div class="dci-stage" style="position:relative;height:100%">' +
      html(React.createElement(X.StarMap, { model: scopedModel, focus: null, hover: null, onPick() {}, onHover() {} })) +
      '<div style="position:absolute;left:8px;bottom:6px;font:10px ui-monospace,monospace;color:#9aa6b6;z-index:5">scoped ops=' +
      scoped.length + " files=" + scopedModel.files.size + " symbols=" + scopedModel.symbols.size + " chains=" + scopedModel.chains.length + "</div></div>", 460);
  })()],
  ["泳道（半透明条纹 + 分类色）", wrap(html(React.createElement(X.SwimLanes, { model, focus: null, hover: null, onPick() {}, onHover() {} })), 340)],
  ["会话概览（饼图 + 排行）", wrap('<div style="overflow:auto;height:100%">' + html(React.createElement(X.Inspector, { model, focus: null, onPick() {}, onHover() {} })) + "</div>", 440)],
  ["类别选中态（type=cat）", wrap('<div style="overflow:auto;height:100%">' + html(React.createElement(X.Inspector, { model, focus: { type: "cat", id: "search" }, onPick() {}, onHover() {} })) + "</div>", 320)],
];

const tokens = `<style>
body{--dsw-static-neutral-bluish-00:rgb(255,255,255);--dsw-static-neutral-bluish-75:rgb(241,243,245);--dsw-static-neutral-bluish-700:rgb(97,102,107);--dsw-static-neutral-bluish-850:rgb(44,44,46);--dsw-static-neutral-bluish-875:rgb(35,35,36);--dsw-static-neutral-bluish-950:rgb(21,21,23);--dsw-static-neutral-bluish-1000:rgb(15,17,21);
--dsw-alias-bg-base:var(--dsw-static-neutral-bluish-950);--dsw-alias-bg-layer-1:var(--dsw-static-neutral-bluish-875);--dsw-alias-bg-layer-2:var(--dsw-static-neutral-bluish-850);--dsw-alias-bg-layer-3:rgb(52,52,55);--dsw-alias-bg-overlay:rgb(38,38,40);
--dsw-alias-label-primary:rgb(228,232,237);--dsw-alias-label-secondary:rgb(170,176,184);--dsw-alias-label-tertiary:rgba(228,232,237,.55);--dsw-alias-label-quaternary:rgba(228,232,237,.35);
--dsw-alias-border-l1:rgba(255,255,255,.08);--dsw-alias-border-l2:rgba(255,255,255,.12);--dsw-alias-border-l3:rgba(255,255,255,.18);--dsw-alias-border-l4:rgba(255,255,255,.26);
--dsw-alias-brand-primary:rgb(65,118,230);--dsw-alias-interactive-bg-hover:rgba(255,255,255,.07);--dsw-alias-state-error-primary:rgb(242,90,90);--dsw-alias-state-success-primary:rgb(62,207,142);--dsw-alias-state-warn-primary:rgb(242,193,78);--dsw-alias-state-business-primary:rgb(65,118,230);
--dsw-radius-sm:6px;--dsw-radius-md:8px;--dsw-radius-lg:12px;--ds-font-family-code:ui-monospace,SFMono-Regular,Menlo,monospace;
/* 与 lib/panel.css 同一套类别色，挂到 body 上，让不在 .dci-view 祖先下的预览块也能解析 */
--dci-accent-lifecycle:#3ecf8e;--dci-accent-delta:#f2a03d;--dci-accent-search:#4f8cff;--dci-accent-structure:#a78bfa;--dci-accent-symbol:#f2c14e;--dci-accent-chain:#ff7a59;--dci-accent-lsp:#2dd4bf;--dci-accent-provenance:#f472b6;--dci-accent-other:#8a8f98;--dci-ok:#3ecf8e;--dci-warn:#f2c14e;--dci-bad:#ef6461;
--dci-lane-even:color-mix(in srgb, var(--dsw-alias-label-primary) 5%, transparent);--dci-lane-odd:color-mix(in srgb, var(--dsw-alias-label-primary) 10%, transparent);
background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-family:system-ui,sans-serif;margin:0;padding:16px}
body[data-ds-dark-theme]{}
.dc-block{margin:0 0 18px;border:1px dashed rgba(255,255,255,.15);border-radius:10px;overflow:hidden;position:relative}
.dc-title{font:600 12px/1 ui-monospace,monospace;color:#9aa6b6;padding:8px 10px;background:rgba(255,255,255,.04)}
</style>`;

const css = readFileSync(join(ROOT, "lib", "panel.css"), "utf8");
const page = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
${tokens}<style>${css}</style></head>
<body data-ds-dark-theme>
${blocks.map(([title, markup]) => '<div class="dc-block"><div class="dc-title">' + esc(title) + "</div>" + markup + "</div>").join("\n")}
<script>
(function () {
  var out = {};
  var stage = document.querySelector('[data-probe="stage"]');
  if (stage) {
    var svg = stage.querySelector("svg");
    var core = stage.querySelector('circle[r="15"]');
    var sr = stage.getBoundingClientRect();
    out.stage = { w: Math.round(sr.width), h: Math.round(sr.height) };
    out.viewBox = svg && svg.getAttribute("viewBox");
    out.dataSize = svg && svg.getAttribute("data-size");
    var g = svg && svg.querySelector("g");
    out.gTransform = g && g.getAttribute("transform");
    out.gComputed = g && getComputedStyle(g).transform;
    var ring = stage.querySelector("circle");
    if (ring) out.ring = { r: ring.getAttribute("r"), cx: ring.getAttribute("cx"), cy: ring.getAttribute("cy") };
    out.cores = Array.prototype.map.call(stage.querySelectorAll('circle[r="15"]'), function (node) {
      var r = node.getBoundingClientRect();
      return { attr: [node.getAttribute("cx"), node.getAttribute("cy")],
        screen: [+(r.x + r.width / 2 - sr.x).toFixed(1), +(r.y + r.height / 2 - sr.y).toFixed(1)] };
    });
    var mid = stage.querySelectorAll('circle[r="15"]');
    if (mid.length) core = mid[Math.floor(mid.length / 2)] || core;
    if (core) {
      var cr = core.getBoundingClientRect();
      var cx = cr.x + cr.width / 2 - sr.x, cy = cr.y + cr.height / 2 - sr.y;
      out.core = { x: +cx.toFixed(1), y: +cy.toFixed(1) };
      out.offset = { dx: +(cx - sr.width / 2).toFixed(1), dy: +(cy - sr.height / 2).toFixed(1) };
    }
  }
  var river = document.querySelector('[data-probe="river"]');
  if (river) {
    var style = getComputedStyle(river);
    out.river = { client: river.clientHeight, scroll: river.scrollHeight, overflowY: style.overflowY, flexGrow: style.flexGrow, flexBasis: style.flexBasis };
  }
  document.title = "PROBE " + JSON.stringify(out);
})();
</script>
</body></html>`;

mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, "index.html"), page);
console.log("wrote " + join(OUT, "index.html") + " (" + page.length + " bytes)");
console.log("ops=" + ops.length + " projects=" + model.projects.size + " files=" + model.files.size + " symbols=" + model.symbols.size);