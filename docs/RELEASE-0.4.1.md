# dsh-codeidx v0.4.1

发布日期：2026-12-29

新增 ARM64 Linux 发行包：`@thatgfsj/dsh-codeidx-linux-arm64` 与 Release 资产 `dsh-codeidx-0.4.1-linux-arm64.zip`。

## 平台

- 插件版本升至 **0.4.1**；引擎仍为上游 codeidx **v0.2.3**，本次无引擎二进制行为变更；要求 DSH `^0.4.0-rc.1`、Node.js `>=22`。
- 新增 `linux-arm64`（glibc ≥ 2.39，Ubuntu 24.04+ 基线）：在 GitHub 托管的 `ubuntu-24.04-arm` runner 上原生构建，并执行强制真实向量冒烟（`STRICT_SMOKE_PASS`）。
- 现有 `win32-x64`、`linux-x64`、`darwin-arm64` 平台与行为不变。

## Android 说明

原生 Android（Termux）暂不可用：DSH 启动强依赖 `node-addon-require-builtin`，其预编译包只覆盖 darwin / linux / win32，没有 Android；在 Android 上请通过 proot-distro 等 arm64 glibc Linux 用户态（如 Ubuntu 24.04 arm64）安装，对应 `linux-arm64` 包。

## 安装与验证

- npm：`npm install dsh-codeidx@0.4.1`（自动选择当前平台子包）。
- Release zip：下载 `dsh-codeidx-0.4.1-<platform>.zip` 并核对同名的 `.sha256`。
- 发布流程见仓库 `RELEASE.md`。
