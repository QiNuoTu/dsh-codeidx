# 发布流程

一次发布 = 打 tag（或手动触发）→ CI 在四平台各自编译引擎、跑强制真实向量冒烟、打包 → 汇成一个 GitHub Release；**推 tag 时还会发到 npm**（插件主包 + 四个平台子包）。目标版本：插件 **0.4.1** / 上游引擎 **0.2.3**。全部步骤在 CI 里完成，本地不需要交叉编译。

## 触发

两种方式等价，产物一致：

1. **推 tag**（常规）：`git tag v0.4.1 && git push origin v0.4.1`。
2. **手动**（重发/补发）：Actions → **Release** → *Run workflow* → 填版本号（不含 `v`，例如 `0.4.1`）。目标 tag 已存在时沿用，发布 Job 用 `gh release upload --clobber` 覆盖资产。

**手动触发只构建、不发 npm**（`npm` job 的条件是 `startsWith(github.ref, 'refs/tags/v')`）。想先预演再发，就用手动触发跑一遍。

## 发布说明

每个版本的 GitHub Release 正文放在 `docs/RELEASE-<版本>.md`（例如 `docs/RELEASE-0.4.1.md`）。`release` job 会优先用 `gh release create --notes-file` 读取它；文件不存在时才回退 `--generate-notes`。更新已有 Release 资产时也会同步更新说明。

发布新版本前先补该文件，并在 `CHANGELOG.md` 记录同一组改动；`scripts/check-manifest.cjs` 会校验当前版本对应的发布说明存在。

## 版本一致性

`package.json` 的 `version` 必须与 tag 完全相等（`v` + version）。不一致时 `解析版本` 步骤直接失败，不会产出半截资产。发布新版本 = 先改 `package.json` 并提交，再打 tag。

## 流水线

### 1. `check` — 静态检查（windows / ubuntu）

`node --check` 遍历 `lib/*.js`、`scripts/*.cjs`、`scripts/*.mjs` 和引擎黑盒脚本，再跑四个自检脚本：

```bash
node scripts/check-manifest.cjs   # 清单 / 打包依赖
node scripts/check-graph.cjs      # 台账投影与布局
node scripts/check-render.cjs     # 面板渲染
node scripts/check-model.cjs      # 嵌入模型检测（齐全 / 没装 / 半截 / 补齐）+ 一键下载自动换源
node scripts/verify.mjs            # 当前平台引擎 + DSH 注册、台账、API 契约
```

### 2. `build` — 四平台打包

| platform | runner | 引擎产物 |
|---|---|---|
| `win32-x64` | `windows-latest` | `engine/target/release/codeidx-mcp.exe` |
| `linux-x64` | `ubuntu-24.04` | `engine/target/release/codeidx-mcp` |
| `linux-arm64` | `ubuntu-24.04-arm`（arm64） | `engine/target/release/codeidx-mcp` |
| `darwin-arm64` | `macos-15`（arm64） | `engine/target/release/codeidx-mcp` |

每个平台都按同一顺序走：

1. `cargo build --release --bin codeidx-mcp`（`engine/Cargo.toml` 里 fastembed 用 `ort-download-binaries-rustls-tls`：ORT 随构建下载并**静态链接**，产物自包含）。
2. 把引擎拷进 `bin/`（Unix 加 `chmod +x`）。
3. **Linux 额外**做 glibc 基线检查：二进制引用的最高 `GLIBC_x.y` 不得高于构建机自身的 glibc。
   > ORT 的预编译静态库由较新工具链构建（引用 `__isoc23_*` 与 GCC 13 的 libstdc++ 符号），在 ubuntu-22.04（glibc 2.35）上**链接会失败**；而 `ubuntu-latest` 会一路漂到更新的 glibc（实测 2.43），把基线推得过高。所以 Linux 构建机**钉死 `ubuntu-24.04`**：能链接 ORT 静态库，同时基线停在 glibc 2.39。
   > 代价：Linux 发行版需要 glibc ≥ 2.39（Ubuntu 24.04+ / Debian 13+ / Fedora 40+）。要覆盖更老的发行版，得自己用对应工具链重编 ORT 静态库。`linux-arm64` 使用 GitHub 托管的 `ubuntu-24.04-arm` runner 原生构建，glibc 基线与 x64 同为 2.39；Android 手机上的 proot-distro 等 arm64 glibc Linux 用户态使用这个包。
4. **强制冒烟** `scripts/smoke-strict.mjs`：真实向量 + 混合检索，任何降级都算失败（见下）。
5. `scripts/package-release.cjs <platform>` 打出 zip 与 `.sha256`，并跑一遍 `check-manifest`。
6. 上传 artifact `release-<platform>`。
7. `scripts/npm-stage.mjs <platform>` 暂存该平台的 npm 子包并 `npm pack`，上传 artifact `npm-<platform>`。

### 3. `release` — 汇总发布 GitHub Release

下载全部 artifact（`merge-multiple`），`gh release create` 建 Release；已存在则 `--clobber` 覆盖同名资产。

### 4. `npm` — 发布到 npm（仅推 tag 时）

`needs: build`，四平台全部成功才会跑；条件是推 `v*` 标签。步骤：

1. 校验标签与 `package.json` 版本一致；
2. 下载 `npm-*` artifact，`npm pack` 出主包；
3. 断言四个平台子包 + 主包共五个 tarball 都在；主包版本为插件 0.4.1，平台包版本与其一致；
4. **先发平台子包，最后发主包**；已发布的版本自动跳过，所以失败后可以直接重跑；
5. 认证用仓库 Secrets 的 `NPM_TOKEN`（npm Automation token，可绕过 2FA）。

**主包不带 `bin/` 与 `models/`**：引擎按平台拆成 `@thatgfsj/dsh-codeidx-<platform>` 子包（`optionalDependencies` 让 npm 只装当前平台那一个），模型由用户在插件设置页一键下载，或按 README 自行下载。

平台子包挂在 `@thatgfsj` scope 下是有原因的：不带 scope 的一串相似新包名（`dsh-codeidx-linux-x64` / `-linux-arm64` / `-win32-x64` / `-darwin-arm64`）会被 npm 的启发式判成抢注，直接 403 `Package name triggered spam detection`。用户可见的安装命令仍然是 `npm install dsh-codeidx`。`scripts/verify.mjs` 会断言这两点，别把 `bin`/`models` 加回 `files`。

## 冒烟门槛（`scripts/smoke-strict.mjs`）

只认"真跑通"，不接受任何兜底：

- `mount_project(enable_vector: true)` 必须返回 `vector: true`、`vector_degraded: false`、`vector_degraded_reason: ""`、`symbols > 0`；
- `search_code(mode: "vector")` 的 `mode` 必须仍是 `vector`（降级成 keyword 即失败），且命中夹具里的 `unicorn_marker_fn`；
- `search_code(mode: "hybrid")` 同上，命中 `src/lib.rs`；
- 子进程 stdout 不允许出现任何非 JSON-RPC 行（pollution 断言）。

通过时输出 `STRICT_SMOKE_PASS real vector+hybrid, no degradation`。夹具是 `engine/tests/fixtures/sample-project`，模型取仓库里的 `models/`（`HF_HOME` 指过去）。

## 产物

每个平台两个文件，共八个资产：

```
dsh-codeidx-<版本>-win32-x64.zip / .zip.sha256
dsh-codeidx-<版本>-linux-x64.zip / .zip.sha256
dsh-codeidx-<版本>-linux-arm64.zip / .zip.sha256
dsh-codeidx-<版本>-darwin-arm64.zip / .zip.sha256
```

zip 内是可直接安装的插件目录（`bin/`、`models/`、`lib/`、`scripts/`、`package.json`、`cordis.patch.yml` 等）；sha256 文件是 `<hash>  <文件名>` 两列格式，`sha256sum -c` 可直接校验。

**不发布 darwin-x64**：上游 ORT 预编译产物只覆盖 arm64，Intel Mac 需要自行构建引擎替换 `bin/`（[Thatgfsj-little/codeidx#4](https://github.com/Thatgfsj-little/codeidx/issues/4)）。

npm 侧每个平台多一个 tarball，加主包共五个：

```
thatgfsj-dsh-codeidx-linux-x64-<版本>.tgz      # @thatgfsj/dsh-codeidx-linux-x64
thatgfsj-dsh-codeidx-linux-arm64-<版本>.tgz    # @thatgfsj/dsh-codeidx-linux-arm64
thatgfsj-dsh-codeidx-win32-x64-<版本>.tgz      # @thatgfsj/dsh-codeidx-win32-x64
thatgfsj-dsh-codeidx-darwin-arm64-<版本>.tgz   # @thatgfsj/dsh-codeidx-darwin-arm64
dsh-codeidx-<版本>.tgz                          # 主包（不带 scope），不含 bin/ 与 models/
```

## 发布后验证

1. Actions 页确认 `Release` 工作流四个矩阵任务全部 success，且每个都展开看过 *强制冒烟* 步骤日志里有 `STRICT_SMOKE_PASS`。
2. Releases 页确认八个资产齐全、文件名版本号对得上。
3. 抽一个平台校验哈希：

   ```bash
   gh release download v<版本> -p '*linux-x64.zip*'
   sha256sum -c dsh-codeidx-<版本>-linux-x64.zip.sha256
   ```

4. 解压 win zip，跑 `pwsh -File scripts/attach-profile.ps1`，确认插件页出现 `dsh-codeidx` 行并能打开（详见 README 的「安装」）。
5. npm 侧：`npm view dsh-codeidx version` 与四个 scope 子包 `npm view @thatgfsj/dsh-codeidx-<platform> version` 都应等于新版本；检查 tarball/安装时确认主包为 `0.4.1`，引擎子包与 `optionalDependencies` 版本一致，再在空目录 `npm install dsh-codeidx@0.4.1` 验证引擎能启动。

## 回滚

Release 资产用 `--clobber` 覆盖，历史不会被覆盖掉，但也没有版本目录。回滚 = 用旧版本号重跑一次工作流（`package.json` 版本要一起回退），或直接 `gh release delete v<版本>` 后重发。
