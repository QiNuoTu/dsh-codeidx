# dsh-codeidx v0.4.1

Release date: 2026-12-29

Adds the ARM64 Linux release package: `@thatgfsj/dsh-codeidx-linux-arm64` and the Release asset `dsh-codeidx-0.4.1-linux-arm64.zip`.

## Platforms

- Plugin version is now **0.4.1**; the engine remains upstream codeidx **v0.2.3** with no engine binary behaviour changes; requires DSH `^0.4.0-rc.1` and Node.js `>=22`.
- Adds `linux-arm64` (glibc >= 2.39, Ubuntu 24.04+ baseline): built natively on GitHub's `ubuntu-24.04-arm` runner and verified by the strict real-vector smoke gate (`STRICT_SMOKE_PASS`).
- The existing `win32-x64`, `linux-x64`, and `darwin-arm64` platforms are unchanged.

## Android note

Native Android (Termux) is not usable yet: DSH hard-depends on `node-addon-require-builtin` at boot, and its prebuilt packages cover only darwin / linux / win32, not Android. On Android, install inside an arm64 glibc Linux userland such as proot-distro (for example Ubuntu 24.04 arm64); that uses the `linux-arm64` package.

## Install and verify

- npm: `npm install dsh-codeidx@0.4.1` (picks the matching platform package automatically).
- Release zip: download `dsh-codeidx-0.4.1-<platform>.zip` and verify the matching `.sha256`.
- See `RELEASE.md` for the release process.
