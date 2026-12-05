<p align="center">
  <img src="icon.svg" alt="dsh-codeidx" width="96">
</p>

<h1 align="center">dsh-codeidx</h1>

<p align="center">
  <a href="https://github.com/QiNuoTu/dsh-codeidx/releases"><img src="https://img.shields.io/badge/version-0.1.0-blue" alt="version 0.1.0"></a>
  <a href="#install"><img src="https://img.shields.io/badge/DSH-%3E%3D0.2.0%20%3C0.3.0-6e40c9" alt="DSH &gt;=0.2.0 &lt;0.3.0"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/QiNuoTu/dsh-codeidx?color=green" alt="license GPL-3.0-or-later"></a>
  <a href="#overview"><img src="https://img.shields.io/badge/MCP%20tools-14-brightgreen" alt="14 MCP tools"></a>
  <a href="#known-limits"><img src="https://img.shields.io/badge/platform-win32--x64%20%7C%20linux--x64%20%7C%20darwin--arm64-0078D4" alt="platform win32-x64 / linux-x64 / darwin-arm64"></a>
  <a href="package.json"><img src="https://img.shields.io/badge/node-%3E%3D22-339933" alt="node &gt;=22"></a>
  <a href="https://github.com/QiNuoTu/dsh-codeidx/stargazers"><img src="https://img.shields.io/github/stars/QiNuoTu/dsh-codeidx" alt="GitHub stars"></a>
  <a href="https://github.com/QiNuoTu/dsh-codeidx/commits"><img src="https://img.shields.io/github/last-commit/QiNuoTu/dsh-codeidx" alt="last commit"></a>
</p>

<p align="center">Wires the codeidx local code index into DeepSeek Harness: 14 index tools for the AI, a live "Index" observation panel for you.</p>

<p align="center"><b>What it does for the AI</b>: it swaps "read the whole repo" for "pull exactly what is needed" — the model uses the repo map to locate files, symbol search to land straight on definitions and implementations, and call chains to see what calls what, then pulls only the matched symbol bodies into context. On a large repository that means fewer file sweeps, fewer guessed paths, fewer hallucinations, and tokens spent on real code.</p>

<p align="center"><a href="README.md">中文</a> · <a href="#install">Install</a> · <a href="#panel">Panel</a> · <a href="#known-limits">Known limits</a></p>

![Index panel: star map view](docs/images/panel-star-map.png)

## Overview

dsh-codeidx is a downstream plugin of codeidx: the engine comes from the upstream v0.2.1 baseline and is vendored under `engine/` (this repo only touches what distribution needs — three-platform builds, static ONNX Runtime linking, a strict smoke gate); everything else is the DSH integration — MCP registration, a per-session ledger, and the visualization panel. Engine and embedding model ship with the package, so installation needs no extra downloads.

**Runtime**: supports DeepSeek Harness `>=0.2.0 <0.3.0` (see `engines.dsh` in `package.json`, i.e. DSH 0.2.x) and Node.js `>=22`; engines are published per platform: Windows x64, Linux x64, macOS arm64 (Apple Silicon).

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

**For you**: the "Index" tab in the session view bar — read-only observation of every mount, search, symbol read, and call-chain query. Data is pushed live from the host's session event feed (SSE); after a plugin reload the ledger backfills from the persisted session log.

![Live demo](docs/images/panel-live.gif)

## Install

Paste the repository URL into the install box on the DSH **Plugins page** — one click:

```
https://github.com/QiNuoTu/dsh-codeidx
```

The `owner/repo` shorthand (`QiNuoTu/dsh-codeidx`) and `github:` form work too. The installer fetches the repo via pnpm; engine and model are included, and the plugin hot-loads after install. Refresh the page to see the Index tab. Requires git on PATH.

Alternatively, download the package for your platform from [Releases](https://github.com/QiNuoTu/dsh-codeidx/releases), extract, and wire it up:

| Platform | Package |
| --- | --- |
| Windows x64 | `dsh-codeidx-0.1.0-win32-x64.zip` |
| Linux x64 | `dsh-codeidx-0.1.0-linux-x64.zip` |
| macOS arm64 | `dsh-codeidx-0.1.0-darwin-arm64.zip` |

Every zip has a matching `.sha256` file; `sha256sum -c` verifies it directly. On Windows, run:

```powershell
pwsh -File scripts/attach-profile.ps1     # link: dependency + bundle selection + junction; idempotent
pwsh -File scripts/detach-profile.ps1     # revert everything if something breaks
```

Linux and macOS have no attach script yet — do the same three things by hand: add `"dsh-codeidx": "link:<extracted dir>"` to the profile's `package.json`, add `dsh-codeidx` to `dsh.profile.bundles`, and create a symlink for it under the profile's `node_modules`.

Then enable the `dsh-codeidx` row on the Plugins page.

## Usage

Try asking your agent:

> Mount E:/path/to/repo with dsh-codeidx, then find where parse_config is defined.

Every call appears in the panel as it happens. The top-bar capsule shows MCP connection state and tool count.

### Panel

- **KPI strip**: calls, success rate, in-flight, P50/P95 latency, file/symbol/link counts, Δ changes, call-rhythm sparkline.
- **Timeline (left)**: one row per call, newest first, category colors, failures in red. The project switcher on top scopes the whole panel to one mounted project.
- **Star map (default stage)**: projects at the center, files on the inner ring (dot size = touch count), symbols on the outer ring; directories form colored arcs, call chains bundle toward the center. Wheel zoom, drag pan, double-click reset.
- **Swimlanes**: a time Gantt by category with a pinned category bar chart at the bottom (height = calls, red cap = failures).
- **Inspector (right)**: session overview when nothing is selected (category donut, hot files, slowest calls, failures); full arguments and result text when something is. Hover highlights, click pins the filter, Esc clears.

![Theme adaptation](docs/images/panel-theme.png)

![Swimlane view](docs/images/panel-swimlane.png)

Colors come from DSH theme tokens, so dark and light themes both work. The panel toggle lives on the plugin's config page (`Config.panel`); saving applies immediately, adding/removing the tab and capsule needs a page refresh. Turning the panel off never affects the AI's tools.

## Known limits

- **Platform**: Releases cover `win32-x64` / `linux-x64` / `darwin-arm64`; every bundled engine statically links ONNX Runtime, so the packages are self-contained with no extra system dependency. The Linux package is built on Ubuntu 24.04 and needs glibc >= 2.39 (Ubuntu 24.04+, Debian 13+, Fedora 40+). There is no Intel Mac build — build the engine yourself per [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) and drop it into `bin/`.
- **Vector mount latency**: `enable_vector: true` embeds the whole repo at mount time; measured ~118 s for 120 files / 1,705 symbols. The host caps a single MCP call at 60 s; on timeout the engine still finishes the mount, so a retry hits the ready index. For large repos mount without vectors first.
- **LSP**: definition/references/hover need local language servers, installed separately per upstream docs.

## Development

```powershell
node scripts/verify.mjs        # manifest / bundled deps / MCP registration / ledger / Config contract
node scripts/check-graph.cjs   # ledger projection & layout
node scripts/check-render.cjs  # panel rendering
node scripts/package-release.cjs  # build the release zip (dist/)
```

Build details, API authentication, and implementation pitfalls: [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) (Chinese). Release process: [RELEASE.md](RELEASE.md).

## License

[GPL-3.0-or-later](LICENSE), same as upstream.
