const path=require("path");let loaded;global.window={__ModuleLoader__:{load:d=>{loaded=d}},addEventListener(){},removeEventListener(){}};
global.document={querySelector:()=>null,createElement:()=>({dataset:{}}),head:{appendChild(){}}};
const R={createElement:(t,p,...c)=>({t,p,c}),useState:i=>[typeof i==="function"?i():i,()=>{}],useEffect(){},useMemo:f=>f(),useRef:i=>({current:i})};
require(path.join(__dirname,"..","lib","client.js"));const X=loaded.factory(id=>R).__test;
// 展开函数组件，得到纯元素树（便于 JSON 断言）
function expand(n){
  if(n===null||n===undefined)return n;
  if(Array.isArray(n))return n.map(expand);
  if(typeof n!=="object")return n;
  if(typeof n.t==="function")return expand(n.t({...(n.p||{})}));
  return {t:n.t,p:n.p,c:(n.c||[]).map(expand)};
}
function walk(n){if(Array.isArray(n))return n.forEach(walk);if(!n||typeof n!=="object")return;if(typeof n.t==="function"){walk(n.t({...n.p}));return}(n.c||[]).forEach(walk)}
const ops=[{callId:"c1",tool:"mount_project",argsRaw:'{"path":"E:/proj"}',startedAt:1000,finishedAt:1800,ms:800,ok:true,text:'{"path":"E:/proj"}'},
{callId:"c2",tool:"search_code",argsRaw:'{"query":"dispatch"}',startedAt:2000,finishedAt:2012,ms:12,ok:true,text:'@"src/lib.rs"\n@"src/a/b.ts"'},
{callId:"c3",tool:"trace_calls",argsRaw:'{"symbol":"dispatch"}',startedAt:3000,finishedAt:3040,ms:40,ok:true,text:'dispatch @"src/lib.rs":46\n  route @"src/lib.rs":17\n    forge @"src/x.rs":35'},
{callId:"c4",tool:"sync_project",argsRaw:'{}',startedAt:4000,ms:null,ok:null,text:"modified src/lib.rs"},
{callId:"c5",tool:"read_symbol",argsRaw:'{}',startedAt:5000,finishedAt:5003,ms:3,ok:false,text:"err"}];
const m=X.buildModel(ops);console.log("files",m.files.size,"syms",m.symbols.size,"chains",m.chains.length);
for(const f of [null,{type:"op",id:"c3"},{type:"ent",id:"file:src/lib.rs"},{type:"ent",id:"sym:src/lib.rs#route"},{type:"ent",id:"project:E:/proj"}]){
 const p={model:m,focus:f,hover:null,onPick(){},onHover(){}};walk(R.createElement(X.StarMap,p));walk(R.createElement(X.SwimLanes,p));walk(R.createElement(X.Inspector,p));}
walk(R.createElement(X.StarMap,{model:X.buildModel([]),focus:null,hover:null,onPick(){},onHover(){}}));
// 顶层三件（视图 / 顶栏胶囊 / 插件页配置页）：挂载与首帧渲染不得抛错。
walk(R.createElement(X.IndexView,{sessionId:"session-test"}));
walk(R.createElement(X.IndexView,{}));
walk(R.createElement(X.CodeidxChip,{}));
walk(R.createElement(X.SettingsRow,{view:"summary"}));
walk(R.createElement(X.SettingsRow,{view:"page"}));
walk(R.createElement(X.SettingsRow,{view:"page",form:{state:{status:"loading"}}}));
walk(R.createElement(X.SettingsRow,{view:"page",form:{state:{status:"ready",writable:true,value:{panel:true},revision:1},mutate:async()=>true}}));
// --- 项目归属：两个项目不能被算成同一个 ---
const roots=[X.normalizePath("E:/proj-a"),X.normalizePath("E:/proj-b")].sort((a,b)=>b.length-a.length);
if(X.projectOfRow({ent:{project:"E:/proj-b",files:[],changed:[]}},roots)!=="e:/proj-b")throw new Error("mount 自带 path 归属错");
if(X.projectOfRow({ent:{project:"",files:["E:/proj-a/src/x.rs"],changed:[]}},roots)!=="e:/proj-a")throw new Error("按文件根归属错");
if(X.projectOfRow({ent:{project:"",files:["E:/other/x.rs"],changed:[]}},roots)!=="")throw new Error("未知路径不该被硬塞进项目");
if(X.normalizePath("\\\\?\\E:\\PROJ-A\\")!=="e:/proj-a")throw new Error("Windows 前缀归一错");

// --- 饼图：切片与图例行都可点，点中给类别 ---
const donutRows=X.buildModel([
 {callId:"d1",tool:"search_code",argsRaw:"{}",startedAt:1,ms:1,ok:true,text:"@"+"a"},
 {callId:"d2",tool:"read_symbol",argsRaw:"{}",startedAt:2,ms:1,ok:true,text:"{}"},
 {callId:"d3",tool:"mount_project",argsRaw:"{}",startedAt:3,ms:1,ok:true,text:"{}"}]).rows;
const pickedDonut=[];
const donutTree=X.Donut({rows:donutRows,focus:{type:"cat",id:"search"},hover:null,
  onPick:(next)=>pickedDonut.push(next),onHover:()=>{}});
if(pickedDonut.length!==0)throw new Error("渲染不应触发 onPick");
// 找到切片（带 onPick 的 path）并真的点它
const clickables=[];
(function collect(node){if(Array.isArray(node))return node.forEach(collect);if(!node||typeof node!=="object")return;
  if(node.p&&typeof node.p.onClick==="function")clickables.push(node);
  if(node.t&&typeof node.t==="function")return collect(node.t({...node.p}));
  (node.c||[]).forEach(collect)})(donutTree);
if(clickables.length!==donutRows.length && clickables.length<3)throw new Error("饼图切片/图例应可点，实际 "+clickables.length);
clickables[0].p.onClick({});
if(!pickedDonut[0]||pickedDonut[0].type!=="cat"||typeof pickedDonut[0].id!=="string")throw new Error("点饼图必须回传 {type:'cat',id}");
if(clickables[0].p.role!=="button")throw new Error("切片要有 button 语义");

// --- 多项目视图：切换面板要列出两个项目 ---
const multi=X.buildModel([
 {callId:"m1",tool:"mount_project",argsRaw:'{"path":"E:/proj-a"}',startedAt:1,ms:1,ok:true,text:'{"path":"E:/proj-a"}'},
 {callId:"m2",tool:"search_code",argsRaw:'{"query":"x"}',startedAt:2,ms:1,ok:true,text:'@"E:/proj-a/src/x.rs"'},
 {callId:"m3",tool:"mount_project",argsRaw:'{"path":"E:/proj-b"}',startedAt:3,ms:1,ok:true,text:'{"path":"E:/proj-b"}'},
 {callId:"m4",tool:"read_symbol",argsRaw:'{"file_path":"E:/proj-b/src/y.rs"}',startedAt:4,ms:1,ok:true,text:'{"file":"E:/proj-b/src/y.rs","name":"y"}'}]);
const multiTree=JSON.stringify(R.createElement(X.StarMap,{model:multi,focus:{type:"cat",id:"search"},hover:null,onPick(){},onHover(){}}));
if(!multiTree.includes("proj-a")||!multiTree.includes("proj-b"))throw new Error("多项目应同时出现在星图(全部视图)");

// --- 项目切换面板：列出全部项目、点谁就选谁 ---
const pickedProject=[];
const switcher=X.ProjectSwitcher({items:[
  {path:"e:/proj-b",name:"proj-b",ops:3,files:new Set(["b/x.rs"]),failed:0},
  {path:"e:/proj-a",name:"proj-a",ops:7,files:new Set(["a/x.rs","a/y.rs"]),failed:1}],
  project:"e:/proj-b",total:10,onPick:(next)=>pickedProject.push(next)});
const switchButtons=[];
(function collect(node){if(Array.isArray(node))return node.forEach(collect);if(!node||typeof node!=="object")return;
  if(node.t&&typeof node.t==="function")return collect(node.t({...node.p}));
  if(node.p&&typeof node.p.onClick==="function")switchButtons.push(node);
  (node.c||[]).forEach(collect)})(switcher);
const rows=switchButtons.filter(n=>n.p.className==="dci-project");
const allChip=switchButtons.find(n=>n.p.className==="dci-project-all");
if(rows.length!==2)throw new Error("应有两个项目行，实际 "+rows.length);
if(!allChip)throw new Error("「全部」按钮应存在");
if(switchButtons.length!==3)throw new Error("可点元素应正好 3 个（2 项目 + 全部），实际 "+switchButtons.length);
if(rows[0].p["data-on"]!=="true")throw new Error("当前项目要高亮");
if(rows[0].p["aria-selected"]!=="true")throw new Error("当前项目要有 aria-selected");
rows[1].p.onClick({});
if(pickedProject[0]!=="e:/proj-a")throw new Error("点第二个项目应切换过去，实际 "+pickedProject[0]);
allChip.p.onClick({});
if(pickedProject[1]!=="")throw new Error("「全部」应回传空串");
if(allChip.p["data-on"]!=="false")throw new Error("未选全部时不该高亮");
// 「全部」必须在标题行里（标题右侧），而不是列表里单占一行
const headNodes=[];
(function findHead(node){if(Array.isArray(node))return node.forEach(findHead);if(!node||typeof node!=="object")return;
  if(node.t&&typeof node.t==="function")return findHead(node.t({...node.p}));
  if(node.p&&node.p.className==="dci-projects-head")headNodes.push(node);
  (node.c||[]).forEach(findHead)})(switcher);
if(headNodes.length!==1)throw new Error("应有唯一的标题行");
const headHtml=JSON.stringify(headNodes[0]);
if(!headHtml.includes("dci-project-all"))throw new Error("「全部」应嵌在「挂载的项目」同一行里");
if(headHtml.includes("dci-project\""))throw new Error("标题行里不该塞项目行");

// 把「渲染后的」元素树摊平成字符串（直接 stringify 未渲染的节点看不到子元素）
function renderText(node){if(node==null||node===true||node===false)return "";if(Array.isArray(node))return node.map(renderText).join("");
  if(typeof node!=="object")return String(node);
  if(typeof node.t==="function")return renderText(node.t({...node.p}));
  return node.t+" "+(node.p&&node.p.className?node.p.className:"")+" "+renderText(node.c);}
const mapTree=renderText(R.createElement(X.StarMap,{model:multi,focus:null,hover:null,onPick(){},onHover(){},size:{w:900,h:420}}));
if(!mapTree.includes("dci-map-stats"))throw new Error("规模统计应作为面板右上角覆盖层");
if(mapTree.includes("core-sub"))throw new Error("环下方不该再有统计文字");
if(!mapTree.includes("dci-star-legend"))throw new Error("星图应显示目录占比图例");
if(!/dci-map-stats[\s\S]{0,400}文件/.test(mapTree))throw new Error("统计应包含文件数");
// 星图里所有实体（文件/符号/核心点）都必须收进同一个组做命中判定
{
  const tree = R.createElement(X.StarMap, { model: m, focus: null, hover: null, onPick() {}, onHover() {}, size: { w: 800, h: 420 } });
  let entityGroup = 0, perNode = 0, hits = 0;
  (function scan(n) {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) return n.forEach(scan);
    if (typeof n.t === "function") return scan(n.t({ ...(n.p || {}) }));
    const p = n.p || {};
    if (n.t === "g" && typeof p.onMouseMove === "function") entityGroup += 1;
    if (n.t === "circle" && p.fill === "transparent") hits += 1;
    // svg 自身的 onMouseLeave 是"结束平移"，不算逐节点 hover
    if (n.t !== "g" && n.t !== "svg" && (p.onMouseEnter || p.onMouseLeave)) perNode += 1;
    scan(n.c);
  })(tree);
  if (entityGroup !== 1) throw new Error("星图实体只能由 1 个组接管 hover，实际 " + entityGroup);
  if (perNode !== 0) throw new Error("实体节点不许各自挂 enter/leave（重叠时乒乓闪烁），实际 " + perNode);
  if (hits < 4) throw new Error("每个实体都要有透明命中区，实际 " + hits);
}

// 泳道下方要有类别统计柱状图
{
  const lanes = JSON.stringify(expand(R.createElement(X.SwimLanes, { model: m, focus: null, hover: null, onPick() {}, onHover() {} })));
  if (lanes.indexOf("dci-bars") < 0) throw new Error("泳道下面应挂类别统计柱状图");
  if (lanes.indexOf("类别统计") < 0) throw new Error("柱状图缺少标题");
}

// 核心点：一个组接管 hover（不能再逐点 enter/leave，否则重叠时会闪）
{
  const many = X.buildModel(Array.from({ length: 4 }, (_, i) => ({ callId: "m" + i, tool: "mount_project",
    argsRaw: JSON.stringify({ path: "E:/q" + i }), startedAt: 1000 + i, ms: 5, ok: true,
    text: JSON.stringify({ path: "E:/q" + i, files: 2, symbols: 4 }) })));
  const tree = R.createElement(X.StarMap, { model: many, focus: null, hover: null, onPick() {}, onHover() {}, size: { w: 800, h: 420 } });
  let groups = 0, hit = 0, dots = 0, perDotHandlers = 0;
  function scan(n) {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) return n.forEach(scan);
    if (typeof n.t === "function") return scan(n.t({ ...n.p }));
    const t = n.t, p = n.p || {};
    if (t === "g" && typeof p.onMouseMove === "function" && typeof p.onMouseLeave === "function") groups += 1;
    if (t === "circle" && p.fill === "transparent") hit += 1;
    if (t === "circle" && String(p.r) === "10" && p.fill && String(p.fill).indexOf("accent-lifecycle") >= 0) dots += 1;
    if (p.onMouseEnter || p.onMouseLeave) {
      const isDot = t === "circle" && String(p.fill).indexOf("accent-lifecycle") >= 0;
      if (isDot) perDotHandlers += 1;
    }
    scan(n.c);
  }
  scan(tree);
  if (groups !== 1) throw new Error("核心点必须只由 1 个组接管 hover，实际 " + groups);
  if (hit !== 4) throw new Error("每个项目都要有一块透明命中区，实际 " + hit);
  if (dots !== 4) throw new Error("项目圆点数量不对，实际 " + dots);
  if (perDotHandlers !== 0) throw new Error("圆点不许各自挂 enter/leave（会乒乓闪烁）");
}

// 饼图 / 图例的悬停要能"自动筛选"：Inspector 只看 hover 也要切到类别视图
{
  // 悬停只做高亮：右侧仍然是"会话概览"，不许切成类别面板
  const hoverCat = R.createElement(X.Inspector, { model: m, stats: m, focus: null, hover: { type: "cat", id: "search" }, onPick() {}, onHover() {} });
  const text = JSON.stringify(expand(hoverCat));
  if (text.indexOf("会话概览") < 0) throw new Error("悬停饼图不应把检查器切走，必须留在会话概览");
  if (text.indexOf("类别 · 检索") >= 0) throw new Error("悬停不应该切到类别面板（只有点击才固定筛选）");
  // 但高亮必须在：被悬停的那个图例行 data-on="true"，其余为 false
  const onRows = (text.match(/\"data-on\":\"true\"/g) || []).length;
  if (onRows !== 1) throw new Error("悬停的类别的图例行应当被高亮，实际 " + onRows);
  // 点击（focus）才固定筛选并切面板
  const pinned = JSON.stringify(expand(R.createElement(X.Inspector, { model: m, stats: m, focus: { type: "cat", id: "search" }, hover: null, onPick() {}, onHover() {} })));
  if (pinned.indexOf("类别 · 检索") < 0) throw new Error("点击饼图应当固定到该类别面板");
  // 概览分支里的图例数量必须等于统计模型的类别数（不受类别筛选影响）
  const overview = JSON.stringify(expand(R.createElement(X.Inspector, { model: X.buildModel([]), stats: m, focus: null, hover: null, onPick() {}, onHover() {} })));
  const donutRows = (overview.match(/dci-donut-row/g) || []).length;
  const statsItems = new Set(m.rows.map((row) => row.cat)).size;
  if (donutRows !== statsItems) throw new Error("饼图图例必须来自不过滤的统计模型，实际 " + donutRows + " / " + statsItems);
}

// --- 星图目录环：可鼠标选中，选中扇区径向生长，密集布局收缩目录环 ---
{
  const pickedDir = [];
  const expanded = expand(R.createElement(X.StarMap, {
    model: multi,
    focus: { type: "dir", id: "E:/proj-a/src" },
    hover: null,
    onPick: (next) => pickedDir.push(next),
    onHover() {},
    size: { w: 900, h: 420 },
  }));
  let selectedArcWidth = 0;
  let arcGroups = 0;
  let clickNode = null;
  (function scan(n) {
    if (Array.isArray(n)) return n.forEach(scan);
    if (!n || typeof n !== "object") return;
    if (typeof n.t === "function") return scan(n.t({ ...(n.p || {}) }));
    const p = n.p || {};
    if (typeof p.key === "string" && p.key.indexOf("arcg:") === 0) {
      arcGroups += 1;
      if (typeof p.onClick !== "function" || typeof p.onMouseEnter !== "function") throw new Error("目录扇区应支持鼠标悬停/点击");
      if (!clickNode) clickNode = n;
    }
    if (p.key === "arc:E:/proj-a/src") selectedArcWidth = Number(p.strokeWidth);
    scan(n.c);
  })(expanded);
  if (arcGroups < 2) throw new Error("目录环应渲染多个可交互扇区，实际 " + arcGroups);
  if (!(selectedArcWidth > 14)) throw new Error("选中扇区应径向生长，实际宽度 " + selectedArcWidth);
  if (!clickNode) throw new Error("目录扇区缺少点击处理");
  clickNode.p.onClick({ stopPropagation() {} });
  if (!pickedDir[0] || pickedDir[0].type !== "dir" || typeof pickedDir[0].id !== "string") throw new Error("点击目录扇区应回传 {type:'dir',id}");

  const pickedLegend = [];
  const legendExpanded = expand(R.createElement(X.StarMap, {
    model: multi, focus: null, hover: null,
    onPick: (next) => pickedLegend.push(next), onHover() {}, size: { w: 900, h: 420 },
  }));
  let legendButton = null;
  (function scanLegend(n) {
    if (Array.isArray(n)) return n.forEach(scanLegend);
    if (!n || typeof n !== "object" || legendButton) return;
    if (typeof n.t === "function") return scanLegend(n.t({ ...(n.p || {}) }));
    const p = n.p || {};
    if (p.className === "dci-star-legend-row" && typeof p.onClick === "function") legendButton = n;
    else scanLegend(n.c);
  })(legendExpanded);
  if (!legendButton) throw new Error("目录图例行应可点击");
  legendButton.p.onClick({});
  if (!pickedLegend[0] || pickedLegend[0].type !== "dir") throw new Error("点击目录图例应回传 dir");

  const denseFiles = new Map();
  for (let i = 0; i < 800; i += 1) {
    const path = "E:/p/src/f" + i + ".ts";
    denseFiles.set(path, { key: "file:" + path, kind: "file", path, dir: "E:/p/src", name: "f" + i + ".ts", touches: [], changed: false, failed: false, cats: {} });
  }
  const denseModel = { files: denseFiles, symbols: new Map(), projects: new Map(), chains: [], entities: new Map(), rows: [] };
  const denseGeo = X.radialLayout(denseModel, 900);
  if (!(denseGeo.ringInset > 0)) throw new Error("高密度星图应把目录环向内收缩，实际 ringInset=" + denseGeo.ringInset);
  const baseGeo = X.radialLayout(multi, 900);
  if (baseGeo.ringInset !== 0) throw new Error("稀疏星图不应无故收缩目录环，实际 ringInset=" + baseGeo.ringInset);
}

const g=X.radialLayout(m,900);for(const v of g.pos.values())if(!isFinite(v.x)||!isFinite(v.y))throw new Error("nan");console.log("render ok");