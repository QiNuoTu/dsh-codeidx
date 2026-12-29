<p align="center">  
  <img src="icon.svg" alt="dsh-codeidx" width="96">  
</p>

<h1 align="center">dsh-codeidx</h1>

<p align="center">
  <a href="https://github.com/QiNuoTu/dsh-codeidx/releases"><img src="https://img.shields.io/badge/version-0.4.1-blue" alt="version 0.4.1"></a>
  <a href="#安装"><img src="https://img.shields.io/badge/DSH-%5E0.4.0--rc.1-6e40c9" alt="DSH ^0.4.0-rc.1"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/QiNuoTu/dsh-codeidx?color=green" alt="license GPL-3.0-or-later"></a>
  <a href="#简介"><img src="https://img.shields.io/badge/MCP%20tools-14-brightgreen" alt="14 MCP tools"></a>
  <a href="#已知约束"><img src="https://img.shields.io/badge/platform-win32--x64%20%7C%20linux--x64%20%7C%20linux--arm64%20%7C%20darwin--arm64-0078D4" alt="platform win32-x64 / linux-x64 / linux-arm64 / darwin-arm64"></a>
  <a href="package.json"><img src="https://img.shields.io/badge/node-%3E%3D22-339933" alt="node &gt;=22"></a>
  <a href="https://github.com/QiNuoTu/dsh-codeidx/stargazers"><img src="https://img.shields.io/github/stars/QiNuoTu/dsh-codeidx" alt="GitHub stars"></a>
  <a href="https://github.com/QiNuoTu/dsh-codeidx/commits"><img src="https://img.shields.io/github/last-commit/QiNuoTu/dsh-codeidx" alt="last commit"></a>
</p>

<p align="center">把 codeidx 本地代码索引接进 DeepSeek Harness：AI 得到 14 个索引工具，你得到一个实时的「索引」观测面板。</p>

<p align="center"><b>它对 AI 有什么用</b>：把「整库通读」换成「按需精确取用」——AI 先用仓库地图定位文件、用符号检索直接命中定义与实现、用调用链摸清上下游，只把命中的符号正文读进上下文，于是大仓库里少翻文件、少猜路径、少幻觉，token 花在真正的代码上。</p>

<p align="center"><a href="README.en.md">English</a> · <a href="CHANGELOG.md">更新日志</a> · <a href="docs/RELEASE-0.4.1.md">0.4.1 发布说明</a> · <a href="#安装">安装</a> · <a href="#面板">面板</a> · <a href="#已知约束">已知约束</a></p>

![索引面板：星图视图](docs/images/panel-star-map.png)

## 简介

dsh-codeidx **专为 DeepSeek Harness 设计**：它不是 codeidx 的通用发行版，而是把 codeidx 装配进 DSH 的那一层——MCP 注册、会话台账、可视化面板都依赖 DSH 的宿主能力，脱离 DSH 无法单独运行。想在命令行或别的工具里用 codeidx，请直接取[上游](#引擎来源)。

插件版本为 **0.4.1**，包含上游 codeidx 引擎 **v0.2.3**。引擎源码 vendored 在 `engine/`；本仓库保留 DSH 发行定制（多平台构建、ONNX Runtime 静态链接、包内模型、面板和冒烟门槛）。从仓库安装时引擎和嵌入模型随包提供，装完即用，不需要额外下载；从 npm 安装时可在插件设置页一键下载嵌入模型。

**运行环境**：支持 DeepSeek Harness `^0.4.0-rc.1`（见 `package.json` 的 `engines.dsh`，即 DSH 0.4.0 系列），**不再支持 DSH 0.3.0 及更早基线**；Node.js `>=22`；引擎按平台分发：Windows x64、Linux x64 / arm64、macOS arm64（Apple Silicon）。

**0.4.1 更新要点**：新增 Linux arm64 发行包（`@thatgfsj/dsh-codeidx-linux-arm64` 与 Release zip），在 GitHub 托管的 `ubuntu-24.04-arm` runner 上原生构建并跑强制真实向量冒烟。Android 手机请通过 proot-distro 等 arm64 glibc Linux 用户态使用该包；原生 Android（Termux）暂不可用，因为 DSH 本体启动依赖的 `node-addon-require-builtin` 尚无 Android 预编译绑定。引擎仍为 v0.2.3，插件功能无变化。详见 [0.4.1 发布说明](docs/RELEASE-0.4.1.md)。

**给 AI**：注册 `codeidx-mcp`（stdio）为 MCP 服务，工具全名 `mcp__dsh-codeidx__*`，共 14 个：

| 查询目标     | 工具                                                                       |
| -------- | ------------------------------------------------------------------------ |
| 项目生命周期   | `mount_project`、`unmount_project`、`list_mounted_projects`、`sync_project` |
| 仓库与文件结构  | `get_repo_map`、`get_file_outline`                                        |
| 找代码与读取实现 | `search_code`、`read_symbol`                                              |
| 调用链      | `trace_calls`                                                            |
| 树对比与产物溯源 | `compare_trees`、`inspect_artifact`                                       |
| LSP      | `lsp_definition`、`lsp_references`、`lsp_hover`                            |

索引全部在 SQLite `:memory:`，不向项目目录写缓存；停用插件即撤回工具。参数与返回格式见 `engine/README.md`（上游文档随源码一起 vendored）。

`mount_project` 自 0.2.2 起是**异步**的：调用最多等 `wait_ms`（默认 30 s），没建完就返回 `status=mounting` 与进度，后台继续构建；用同一路径再调一次即接续同一任务，不会重复构建。v0.2.3 起，同一 MCP 连接在等待期间仍可查询 `list_mounted_projects` 或调用 `unmount_project` 取消；响应按 JSON-RPC ID 匹配，取消后可立即重挂。

**给你**：会话视图栏的「索引」标签页，只读观测 AI 的每次挂载、检索、读符号、查链路。数据从宿主会话事件流实时推送（SSE），插件重载后从会话日志回填旧记录。

![动态演示](docs/images/panel-live.gif)

## 安装

三种方式，任选一种。

### npm

```sh
npm install dsh-codeidx
```

主包只带插件本体；引擎按平台拆成子包 `@thatgfsj/dsh-codeidx-linux-x64` / `-linux-arm64` / `-win32-x64` / `-darwin-arm64`（只是内部依赖，不用手动装），npm 只装与当前平台匹配的那一个。**模型不随 npm 包分发**，可在插件设置页一键下载（见[嵌入模型](#嵌入模型只有向量检索需要)）——不装也能用，只是没有向量检索。

支持 Linux x64 / arm64（glibc ≥ 2.39）、Windows x64、macOS Apple Silicon；Intel Mac 暂无预编译包（见 [#8](https://github.com/QiNuoTu/dsh-codeidx/issues/8) 相关议题与 [Thatgfsj-little/codeidx#4](https://github.com/Thatgfsj-little/codeidx/issues/4)）。Android 手机请使用 proot-distro 等 arm64 glibc Linux 用户态（如 Ubuntu 24.04 arm64），对应 `linux-arm64` 包；原生 Android（Termux）暂不可用，原因见 [0.4.1 发布说明](docs/RELEASE-0.4.1.md) 的 Android 说明。

### DSH 插件页

在 DSH **插件页**的安装框里粘贴仓库地址，一键安装：

```
https://github.com/QiNuoTu/dsh-codeidx
```

`owner/repo` 简写（`QiNuoTu/dsh-codeidx`）和 `github:` 形态同样可用。安装器走 pnpm 拉取仓库，引擎与模型都在仓库里，装完热加载；带客户端 UI，刷新页面即可看到「索引」标签页。需要本机 PATH 上有 git。

### Release 包

也可以下载 [Releases](https://github.com/QiNuoTu/dsh-codeidx/releases) 里对应平台的包，解压后接入：

| 平台 | 包名 |
| --- | --- |
| Windows x64 | `dsh-codeidx-0.4.1-win32-x64.zip` |
| Linux x64 | `dsh-codeidx-0.4.1-linux-x64.zip` |
| Linux arm64 | `dsh-codeidx-0.4.1-linux-arm64.zip` |
| macOS arm64 | `dsh-codeidx-0.4.1-darwin-arm64.zip` |

每个 zip 旁边有同名 `.sha256`，`sha256sum -c` 可直接校验。Windows 解压后运行：

```powershell
pwsh -File scripts/attach-profile.ps1     # 加 link: 依赖 + 选中 bundle + 建联接，幂等
pwsh -File scripts/detach-profile.ps1     # 出问题时全部撤回
```

Linux / macOS 暂无对应的 attach 脚本，按同样三件事手动接入：profile 的 `package.json` 里加 `"dsh-codeidx": "link:<解压目录>"`、把 `dsh-codeidx` 加进 `dsh.profile.bundles`、在 profile 的 `node_modules` 下建软链。

装好后在插件页把 `dsh-codeidx` 这一行打开（`enabled`）。

### 嵌入模型（只有向量检索需要）

关键词检索装完就能用；**向量检索需要一份 ONNX 嵌入模型**（bge-small-zh-v1.5，约 90MB）。从仓库安装或下载 Release 包时模型已随包提供，可跳过这一节。

没装模型时插件照常启动，14 个工具都能用，只是向量检索不可用：插件设置页、顶栏胶囊和面板「会话概览」都会提示缺模型与下载方式。

一键下载：打开 DSH 插件页，在 `dsh-codeidx` 行的配置页点击「一键下载」即可。默认按魔搭 ModelScope → HuggingFace 自动尝试，任一来源失败会自动换源；也可以在「下载源」下拉框手动选择自动 / 魔搭 / HuggingFace（手动源优先，失败仍会回退另一个镜像）。进度显示在配置页，模型落到 `~/.cache/codeidx-mcp`（与引擎读取的缓存一致）。

![插件设置页：嵌入模型一键下载](docs/images/panel-model-download.png)

命令行等价方式（默认自动换源，落到 `~/.cache/codeidx-mcp`）：

```sh
node scripts/fetch-model.cjs                       # 自动：魔搭 → HuggingFace
node scripts/fetch-model.cjs --source modelscope   # 魔搭优先，失败回退 HuggingFace
node scripts/fetch-model.cjs --source huggingface  # HuggingFace 优先，失败回退魔搭
node scripts/fetch-model.cjs --dir D:/models       # 换缓存目录（用时设 HF_HOME 指向同一目录）
```

手动下载：同一份模型两个地址任选其一——魔搭 <https://modelscope.cn/models/Xenova/bge-small-zh-v1.5>、HuggingFace <https://huggingface.co/Xenova/bge-small-zh-v1.5>。

需要这 5 个文件：

```
onnx/model.onnx
tokenizer.json
config.json
special_tokens_map.json
tokenizer_config.json
```

按 hf-hub 的缓存布局摆放。`<cache>` 默认 `~/.cache/codeidx-mcp`；`<rev>` 魔搭来源写 `modelscope-master`，HuggingFace 来源写 `main`：

```
<cache>/models--Xenova--bge-small-zh-v1.5/refs/main          # 文件内容就是 <rev>
<cache>/models--Xenova--bge-small-zh-v1.5/snapshots/<rev>/onnx/model.onnx
<cache>/models--Xenova--bge-small-zh-v1.5/snapshots/<rev>/tokenizer.json
<cache>/models--Xenova--bge-small-zh-v1.5/snapshots/<rev>/config.json
<cache>/models--Xenova--bge-small-zh-v1.5/snapshots/<rev>/special_tokens_map.json
<cache>/models--Xenova--bge-small-zh-v1.5/snapshots/<rev>/tokenizer_config.json
```

放好后不用重装插件，下一次挂载就会用上向量；在插件设置页重新下载后同样无需重装。

## 使用

让 AI 挂个项目试试：

> 用 dsh-codeidx 挂载 E:/path/to/repo，然后搜一下 parse_config 在哪定义。

它的每一次调用都会实时出现在面板里。顶栏胶囊显示 MCP 连接状态与工具数。

### 面板

- **KPI 条**：调用数、成功率、执行中、P50/P95 耗时、文件/符号/链路计数、Δ 改动、调用节奏火花线。
- **时间线（左栏）**：每次调用一行，最新在上，类别染色，失败标红。顶部的项目切换器把整个面板切到某个挂载项目。
- **星图（舞台默认）**：星环是一张极坐标统计图——中心是项目，目录按文件数占比画成占比圆环、百分比刻度与同心网格；目录扇区与左上角图例可用鼠标悬停/点击选中目录（再点、Esc 或点空白取消），选中扇区向内/向外径向生长并高亮该目录的文件与符号，右侧检查器显示目录摘要；文件、符号按数量分布在多条同心轨道上并沿整圈均匀等分（圆点大小 = 被碰次数），数据密集时目录环自动向内收缩把径向空间让给轨道，避免局部拥挤；调用链向圆心聚束。滚轮缩放、拖动平移、双击复位。
- **泳道**：按类别分道的时间甘特，底部钉一张类别统计柱状图（柱高 = 调用数，红段 = 失败）。
- **检查器（右栏）**：无选中时是会话概览（类别环形图、热点文件、最慢调用、失败清单）；选中后显示完整参数与结果正文。悬停高亮，点击固定筛选，Esc 取消。

![主题适配](docs/images/panel-theme.png)

![泳道视图](docs/images/panel-swimlane.png)

面板颜色取自 DSH 主题令牌，暗色亮色都适配。开关在插件页该行的配置页（`Config.panel`），保存即生效，标签页与顶栏胶囊的增删需刷新页面；关掉面板不影响 AI 用工具。

## 引擎来源

`engine/` 下是 vendored 的 codeidx 引擎源码，**不是本仓库原创**：

| | |
| --- | --- |
| 上游仓库 | [Thatgfsj-little/codeidx](https://github.com/Thatgfsj-little/codeidx)（延续自 [Thatgfsj/codeidx](https://github.com/Thatgfsj/codeidx)） |
| 当前基线 | v0.2.3 |
| 许可证 | GPL-3.0-or-later，与上游一致 |
| 本仓库的改动 | DSH 发行与宿主定制：ONNX Runtime 静态链接、嵌入模型缓存指向包内 `models/`、DSH 面板与 MCP/API 集成；引擎核心已同步上游 v0.2.3。 |
| 问题该提到哪 | 索引、检索、LSP、性能等**引擎行为**的问题提到[上游](https://github.com/Thatgfsj-little/codeidx/issues)；安装、面板、MCP 注册等 **DSH 集成**的问题提到[本仓库](https://github.com/QiNuoTu/dsh-codeidx/issues)。 |

引擎本身也以 npm 包形式单独分发（`@thatgfsj/codeidx`，主包 + 4 个平台子包），可脱离 DSH 使用。

## 已知约束

- **平台**：Releases 按 `win32-x64` / `linux-x64` / `linux-arm64` / `darwin-arm64` 四平台分发，包里的引擎都静态链接了 ONNX Runtime，自包含、不额外依赖系统库。Linux 包（x64 与 arm64）在 Ubuntu 24.04 上构建，需要 glibc ≥ 2.39（Ubuntu 24.04+ / Debian 13+ / Fedora 40+）；Intel Mac 不提供预编译包，需自己按 [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) 构建引擎替换 `bin/`。原生 Android（Termux）暂不可用：DSH 启动依赖的 `node-addon-require-builtin` 没有 Android 预编译绑定；Android 手机上的 proot-distro 等 arm64 glibc Linux 环境使用 `linux-arm64` 包。
- **向量挂载耗时**：`enable_vector: true` 在挂载时嵌入整库，实测 120 文件/1705 符号约 118 s。这不再会撞上宿主的调用超时——异步挂载会在 `wait_ms` 用尽时带着进度返回，同一连接仍可查询/取消，后台把活干完后可接续或立即重挂。仍建议大仓库先不带向量挂载，需要语义检索时再开。
- **LSP**：定义/引用/hover 依赖本机语言服务器，按上游文档另行安装。

## 开发

```powershell
node scripts/verify.mjs        # 清单 / 打包依赖 / MCP 注册 / 台账 / Config 契约
node scripts/check-graph.cjs   # 台账投影与布局
node scripts/check-render.cjs  # 面板渲染
node scripts/check-model.cjs   # 嵌入模型检测与一键下载自动换源
node scripts/package-release.cjs  # 构建 Release zip（dist/）
```

构建细节、接口鉴权与实现坑位见 [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)，发布流程见 [RELEASE.md](RELEASE.md)。

## 许可证

[GPL-3.0-or-later](LICENSE)，与上游一致。
