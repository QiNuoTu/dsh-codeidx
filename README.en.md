<p align="center">
  <img src="icon.svg" alt="dsh-codeidx" width="96">
</p>

<h1 align="center">dsh-codeidx</h1>

<p align="center">
  <a href="https://github.com/QiNuoTu/dsh-codeidx/releases"><img src="https://img.shields.io/badge/version-0.4.1-blue" alt="version 0.4.1"></a>
  <a href="#install"><img src="https://img.shields.io/badge/DSH-%5E0.4.0--rc.1-6e40c9" alt="DSH ^0.4.0-rc.1"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/QiNuoTu/dsh-codeidx?color=green" alt="license GPL-3.0-or-later"></a>
  <a href="#overview"><img src="https://img.shields.io/badge/MCP%20tools-14-brightgreen" alt="14 MCP tools"></a>
  <a href="#known-limits"><img src="https://img.shields.io/badge/platform-win32--x64%20%7C%20linux--x64%20%7C%20linux--arm64%20%7C%20darwin--arm64-0078D4" alt="platform win32-x64 / linux-x64 / linux-arm64 / darwin-arm64"></a>
  <a href="package.json"><img src="https://img.shields.io/badge/node-%3E%3D22-339933" alt="node &gt;=22"></a>
  <a href="https://github.com/QiNuoTu/dsh-codeidx/stargazers"><img src="https://img.shields.io/github/stars/QiNuoTu/dsh-codeidx" alt="GitHub stars"></a>
  <a href="https://github.com/QiNuoTu/dsh-codeidx/commits"><img src="https://img.shields.io/github/last-commit/QiNuoTu/dsh-codeidx" alt="last commit"></a>
</p>

<p align="center">Wires the codeidx local code index into DeepSeek Harness: 14 index tools for the AI, a live "Index" observation panel for you.</p>

<p align="center"><b>What it does for the AI</b>: it swaps "read the whole repo" for "pull exactly what is needed" — the model uses the repo map to locate files, symbol search to land straight on definitions and implementations, and call chains to see what calls what, then pulls only the matched symbol bodies into context. On a large repository that means fewer file sweeps, fewer guessed paths, fewer hallucinations, and tokens spent on real code.</p>

<p align="center"><a href="README.md">中文</a> · <a href="CHANGELOG.md">Changelog</a> · <a href="docs/RELEASE-0.4.1.en.md">0.4.1 release notes</a> · <a href="#install">Install</a> · <a href="#panel">Panel</a> · <a href="#known-limits">Known limits</a></p>

![Index panel: star map view](docs/images/panel-star-map.png)

## Overview

dsh-codeidx is **designed exclusively for DeepSeek Harness**: it is not a general-purpose codeidx distribution, but the layer that assembles codeidx into DSH — MCP registration, per-session ledger, and the visualization panel all depend on DSH's host capabilities and cannot run standalone outside DSH. To use codeidx on the command line or in another tool, take the [upstream](#engine-source) directly.

Plugin version **0.4.1** includes the upstream codeidx engine **v0.2.3**, vendored under `engine/`. This repo retains its DSH distribution customizations — multi-platform builds, static ONNX Runtime linking, the packaged model, panel integration, and strict smoke gates. When installed from this repo the engine and embedding model ship with the package, so installation needs no extra downloads; npm installs can download the embedding model from the plugin settings page with one click.

**Runtime**: supports DeepSeek Harness `^0.4.0-rc.1` (see `engines.dsh` in `package.json`, i.e. the DSH 0.4.0 series), **DSH 0.3.0 and earlier baselines are no longer supported**, and Node.js `>=22`; engines are published per platform: Windows x64, Linux x64 / arm64, macOS arm64 (Apple Silicon).

**What's new in 0.4.1**: adds a Linux arm64 release (`@thatgfsj/dsh-codeidx-linux-arm64` and the release zip), built natively on GitHub's `ubuntu-24.04-arm` runner with the strict real-vector smoke gate. On Android phones use it through an arm64 glibc Linux userland such as proot-distro; native Android (Termux) is not usable yet because DSH itself requires `node-addon-require-builtin`, which has no Android prebuilt binding. The engine is still v0.2.3 and plugin behaviour is unchanged. See the [0.4.1 release notes](docs/RELEASE-0.4.1.en.md).

**For the AI**: registers `codeidx-mcp` (stdio) as an MCP server. Full tool names `mcp__dsh-codeidx__*`, 14 tools:

| Goal | Tools |
|---|---|
| Project lifecycle | `mount_project`, `unmount_project`, `list_mounted_projects`, `sync_project` |
| Repo & file structure | `get_repo_map`, `get_file_outline` |
| Find code & read implementations | `search_code`, `read_symbol` |
| Call chains | `trace_calls` |
| Tree compare & artifact provenance | `compare_trees`, `inspect_artifact` |
| LSP | `lsp_definition`, `lsp_references`, `lsp_hover` |

All indexes live in SQLite `:memory:`; nothing is written into project directories. Disabling the plugin withdraws the tools. Arguments and output formats: `engine/README.md` (the upstream docs are vendored with the source).

Since 0.2.2 `mount_project` is **asynchronous**: a call waits at most `wait_ms` (30 s by default), and if the index is not ready it returns `status=mounting` plus progress while the build continues in the background. Calling again with the same path joins the same job instead of rebuilding. In v0.2.3 the same MCP connection can still query `list_mounted_projects` or cancel with `unmount_project` during a wait; responses match JSON-RPC IDs, and cancellation allows an immediate remount.

**For you**: the "Index" tab in the session view bar — read-only observation of every mount, search, symbol read, and call-chain query. Data is pushed live from the host's session event feed (SSE); after a plugin reload the ledger backfills from the persisted session log.

![Live demo](docs/images/panel-live.gif)

## Install

Three ways; pick one.

### npm

```sh
npm install dsh-codeidx
```

The main package only carries the plugin itself. The engine ships as per-platform packages (`@thatgfsj/dsh-codeidx-linux-x64` / `-linux-arm64` / `-win32-x64` / `-darwin-arm64`, internal dependencies you never name yourself) and npm installs only the one matching your platform. **The model is not part of any npm package** — download it with one click on the plugin settings page (see [Embedding model](#embedding-model-vector-search-only)); without it everything works except vector search.

Supported: Linux x64 / arm64 (glibc ≥ 2.39), Windows x64, macOS Apple Silicon. No prebuilt Intel Mac package yet (see [Thatgfsj-little/codeidx#4](https://github.com/Thatgfsj-little/codeidx/issues/4)). On Android phones use the `linux-arm64` package through an arm64 glibc Linux userland such as proot-distro (for example Ubuntu 24.04 arm64); native Android (Termux) is not usable yet — see the Android section of the [0.4.1 release notes](docs/RELEASE-0.4.1.en.md).

### DSH Plugins page

Paste the repository URL into the install box on the DSH **Plugins page** — one click:

```
https://github.com/QiNuoTu/dsh-codeidx
```

The `owner/repo` shorthand (`QiNuoTu/dsh-codeidx`) and `github:` form work too. The installer fetches the repo via pnpm; engine and model are included, and the plugin hot-loads after install. Refresh the page to see the Index tab. Requires git on PATH.

### Release zip

Alternatively, download the package for your platform from [Releases](https://github.com/QiNuoTu/dsh-codeidx/releases), extract, and wire it up:

| Platform | Package |
| --- | --- |
| Windows x64 | `dsh-codeidx-0.4.1-win32-x64.zip` |
| Linux x64 | `dsh-codeidx-0.4.1-linux-x64.zip` |
| Linux arm64 | `dsh-codeidx-0.4.1-linux-arm64.zip` |
| macOS arm64 | `dsh-codeidx-0.4.1-darwin-arm64.zip` |

Every zip has a matching `.sha256` file; `sha256sum -c` verifies it directly. On Windows, run:

```powershell
pwsh -File scripts/attach-profile.ps1     # link: dependency + bundle selection + junction; idempotent
pwsh -File scripts/detach-profile.ps1     # revert everything if something breaks
```

Linux and macOS have no attach script yet — do the same three things by hand: add `"dsh-codeidx": "link:<extracted dir>"` to the profile's `package.json`, add `dsh-codeidx` to `dsh.profile.bundles`, and create a symlink for it under the profile's `node_modules`.

Then enable the `dsh-codeidx` row on the Plugins page.

### Embedding model (vector search only)

Keyword search works right after install; **vector search needs an ONNX embedding model** (bge-small-zh-v1.5, ~90MB). Installing from this repo or from a Release zip already includes it, so you can skip this section.

Without the model the plugin still starts and all 14 tools work — only vector search is unavailable. The plugin settings page, the header chip, and the panel's session overview all say the model is missing and how to get it.

One-click download: open the DSH Plugins page, then the config page for the `dsh-codeidx` row, and click **Download**. It tries ModelScope first and automatically falls back to HuggingFace on failure; you can also pick Auto / ModelScope / HuggingFace in the download-source selector (a manual choice is tried first and still falls back to the other mirror). Progress is shown on the page, and the model lands in `~/.cache/codeidx-mcp` (the cache the engine reads).

![Plugin settings: one-click embedding model download](docs/images/panel-model-download.png)

Equivalent CLI commands (automatic fallback by default, into `~/.cache/codeidx-mcp`):

```sh
node scripts/fetch-model.cjs                       # auto: ModelScope → HuggingFace
node scripts/fetch-model.cjs --source modelscope   # prefer ModelScope, fall back to HuggingFace
node scripts/fetch-model.cjs --source huggingface  # prefer HuggingFace, fall back to ModelScope
node scripts/fetch-model.cjs --dir D:/models       # custom cache root (point HF_HOME at it too)
```

Manual download — the same model is mirrored on ModelScope <https://modelscope.cn/models/Xenova/bge-small-zh-v1.5> and HuggingFace <https://huggingface.co/Xenova/bge-small-zh-v1.5>. You need these five files:

```
onnx/model.onnx
tokenizer.json
config.json
special_tokens_map.json
tokenizer_config.json
```

Lay them out the way hf-hub expects. `<cache>` defaults to `~/.cache/codeidx-mcp`; `<rev>` is `modelscope-master` for the ModelScope source and `main` for HuggingFace:

```
<cache>/models--Xenova--bge-small-zh-v1.5/refs/main          # file content is <rev>
<cache>/models--Xenova--bge-small-zh-v1.5/snapshots/<rev>/onnx/model.onnx
<cache>/models--Xenova--bge-small-zh-v1.5/snapshots/<rev>/tokenizer.json
<cache>/models--Xenova--bge-small-zh-v1.5/snapshots/<rev>/config.json
<cache>/models--Xenova--bge-small-zh-v1.5/snapshots/<rev>/special_tokens_map.json
<cache>/models--Xenova--bge-small-zh-v1.5/snapshots/<rev>/tokenizer_config.json
```

No need to reinstall the plugin afterwards: the next mount picks up the vectors. Re-downloading from the plugin settings page works the same way.

## Usage

Try asking your agent:

> Mount E:/path/to/repo with dsh-codeidx, then find where parse_config is defined.

Every call appears in the panel as it happens. The top-bar capsule shows MCP connection state and tool count.

### Panel

- **KPI strip**: calls, success rate, in-flight, P50/P95 latency, file/symbol/link counts, Δ changes, call-rhythm sparkline.
- **Timeline (left)**: one row per call, newest first, category colors, failures in red. The project switcher on top scopes the whole panel to one mounted project.
- **Star map (default stage)**: the ring is a polar statistical chart — projects at the center, directory shares drawn as a proportion ring with percentage ticks and concentric gridlines. Directory slices and the top-left legend are clickable: select a directory to highlight its files and symbols (click again, Esc, or click empty space to clear), grow the selected slice radially inward and outward, and show the directory summary in the inspector. Files and symbols are spread across multiple concentric orbits and evenly divided around each full circle (dot size = touch count); when data is dense the directory ring shrinks inward to give radial room to the orbits, avoiding local crowding. Call chains bundle toward the center. Wheel zoom, drag pan, double-click reset.
- **Swimlanes**: a time Gantt by category with a pinned category bar chart at the bottom (height = calls, red cap = failures).
- **Inspector (right)**: session overview when nothing is selected (category donut, hot files, slowest calls, failures); full arguments and result text when something is. Hover highlights, click pins the filter, Esc clears.

![Theme adaptation](docs/images/panel-theme.png)

![Swimlane view](docs/images/panel-swimlane.png)

Colors come from DSH theme tokens, so dark and light themes both work. The panel toggle lives on the plugin's config page (`Config.panel`); saving applies immediately, adding/removing the tab and capsule needs a page refresh. Turning the panel off never affects the AI's tools.

## Engine source

`engine/` holds vendored codeidx engine source — **it is not written here**:

| | |
| --- | --- |
| Upstream | [Thatgfsj-little/codeidx](https://github.com/Thatgfsj-little/codeidx) (continues [Thatgfsj/codeidx](https://github.com/Thatgfsj/codeidx)) |
| Baseline | v0.2.3 |
| License | GPL-3.0-or-later, same as upstream |
| Changes made here | DSH distribution and host integration: static ONNX Runtime, packaged embedding-model cache, DSH panel and MCP/API integration; the core engine is synchronized to upstream v0.2.3. |
| Where to report | **Engine** behaviour — indexing, search, LSP, performance — goes [upstream](https://github.com/Thatgfsj-little/codeidx/issues). **DSH integration** — install, panel, MCP registration — goes [here](https://github.com/QiNuoTu/dsh-codeidx/issues). |

The engine ships separately on npm as well (`@thatgfsj/codeidx`: launcher plus four platform packages) and runs without DSH.

## Known limits

- **Platform**: Releases cover `win32-x64` / `linux-x64` / `linux-arm64` / `darwin-arm64`; every bundled engine statically links ONNX Runtime, so the packages are self-contained with no extra system dependency. The Linux packages (x64 and arm64) are built on Ubuntu 24.04 and need glibc >= 2.39 (Ubuntu 24.04+, Debian 13+, Fedora 40+). There is no Intel Mac build — build the engine yourself per [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) and drop it into `bin/`. Native Android (Termux) is not usable yet because DSH requires `node-addon-require-builtin`, which has no Android prebuilt binding; use the `linux-arm64` package inside an arm64 glibc Linux environment such as proot-distro on Android.
- **Vector mount latency**: `enable_vector: true` embeds the whole repo at mount time; measured ~118 s for 120 files / 1,705 symbols. Async mount returns progress after `wait_ms`, and the same connection can still query or cancel; a later call can join or immediately remount after cancellation. Mounting large repos without vectors first is still the safer default.
- **LSP**: definition/references/hover need local language servers, installed separately per upstream docs.

## Development

```powershell
node scripts/verify.mjs        # manifest / bundled deps / MCP registration / ledger / Config contract
node scripts/check-graph.cjs   # ledger projection & layout
node scripts/check-render.cjs  # panel rendering
node scripts/check-model.cjs   # embedding-model detection + one-click download fallback
node scripts/package-release.cjs  # build the release zip (dist/)
```

Build details, API authentication, and implementation pitfalls: [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) (Chinese). Release process: [RELEASE.md](RELEASE.md).

## License

[GPL-3.0-or-later](LICENSE), same as upstream.
