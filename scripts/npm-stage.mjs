// 暂存一个平台的 npm 子包：dsh-codeidx-<platform>。
//
// 主包只带插件本体，引擎二进制按平台拆成子包，由 optionalDependencies 让 npm
// 只装当前平台那一个；模型不进 npm（见 README「嵌入模型」）。
//
// Usage: node scripts/npm-stage.mjs <platform> [dest]
//   platform: linux-x64 | linux-arm64 | win32-x64 | darwin-arm64
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const PLATFORMS = {
  "linux-x64": { os: "linux", cpu: "x64", libc: ["glibc"] },
  "linux-arm64": { os: "linux", cpu: "arm64", libc: ["glibc"] },
  "win32-x64": { os: "win32", cpu: "x64" },
  "darwin-arm64": { os: "darwin", cpu: "arm64" },
};

/** 平台子包挂在已存在的 scope 下：不带 scope 的一串相似包名会被 npm 判为 spam。 */
const SCOPE = "@thatgfsj/";

const platform = process.argv[2];
const dest = resolve(process.argv[3] || join(root, "npm-dist", platform || ""));
const spec = PLATFORMS[platform];
if (!spec) throw Error("usage: node scripts/npm-stage.mjs <" + Object.keys(PLATFORMS).join("|") + "> [dest]");

const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const packageName = SCOPE + "dsh-codeidx-" + platform;
if (!pkg.optionalDependencies || !Object.hasOwn(pkg.optionalDependencies, packageName)) {
  throw Error("package.json optionalDependencies is missing " + packageName);
}
if (!existsSync(join(root, "LICENSE"))) throw Error("LICENSE missing");

const exe = spec.os === "win32" ? "codeidx-mcp.exe" : "codeidx-mcp";
const source = join(root, "bin", exe);
if (!existsSync(source)) throw Error("engine binary missing: " + source);
const size = statSync(source).size;
if (size < 1024 * 1024) throw Error("engine binary looks wrong (" + size + " bytes): " + source);

mkdirSync(join(dest, "bin"), { recursive: true });
copyFileSync(source, join(dest, "bin", exe));
if (spec.os !== "win32") chmodSync(join(dest, "bin", exe), 0o755);
copyFileSync(join(root, "LICENSE"), join(dest, "LICENSE"));

writeFileSync(join(dest, "README.md"), [
  "# dsh-codeidx native engine", "",
  "This package only carries the codeidx engine executable for `" + platform + "`.",
  "Install the plugin with `npm install dsh-codeidx` — it pulls the matching platform package automatically.", "",
  "The embedding model is not part of any npm package; see the plugin README (Embedding model).",
  "Source: https://github.com/QiNuoTu/dsh-codeidx", "",
].join("\n"));

writeFileSync(join(dest, "package.json"), JSON.stringify({
  name: packageName,
  version: pkg.version,
  description: "codeidx engine for dsh-codeidx on " + platform,
  license: pkg.license,
  repository: pkg.repository,
  os: [spec.os],
  cpu: [spec.cpu],
  ...(spec.libc ? { libc: spec.libc } : {}),
  files: ["bin"],
  publishConfig: { access: "public", registry: "https://registry.npmjs.org/" },
}, null, 2) + "\n");

console.log("staged " + packageName + "@" + pkg.version);