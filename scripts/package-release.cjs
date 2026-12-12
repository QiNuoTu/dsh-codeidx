// Build a release zip for a target platform.
// Usage: node scripts/package-release.cjs [win32-x64|linux-x64|darwin-arm64]
//   - win32-x64: uses the bundled bin/codeidx-mcp.exe + onnxruntime DLLs.
//   - unix targets: expects bin/codeidx-mcp to be pre-built and staged (CI builds from engine/).
// The plugin host JS is identical on every platform; only the engine binary differs.
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.join(__dirname, "..");
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
const VERSION = pkg.version;
const TARGET = process.argv[2] || process.platform + "-" + process.arch;
const PLATFORMS = ["win32-x64", "linux-x64", "darwin-arm64"];
if (!PLATFORMS.includes(TARGET)) throw Error("unsupported target: " + TARGET + " (one of " + PLATFORMS.join(", ") + ")");

const NAME = "dsh-codeidx-" + VERSION + "-" + TARGET;
const DIST = path.join(ROOT, "dist");
const STAGE = path.join(DIST, "dsh-codeidx");
const IS_WIN = TARGET === "win32-x64";

const COMMON_FILES = [
  "package.json", "cordis.patch.yml", "icon.svg", "README.md", "README.en.md", "LICENSE",
  "lib/index.js", "lib/client.js", "lib/panel.css",
  "locale/zh.json", "locale/en.json",
  "scripts/attach-profile.ps1", "scripts/detach-profile.ps1", "scripts/fetch-model.cjs",
  "scripts/verify.mjs", "scripts/check-graph.cjs", "scripts/check-render.cjs", "scripts/check-manifest.cjs",
  "scripts/preview.cjs", "scripts/package-release.cjs",
  // 文档：README 里指向的相对链接（RELEASE.md / docs/DEVELOPMENT.md / docs/images/*）
  // 在解压后的包里也要能打开，否则就是死链。
  "RELEASE.md", "CHANGELOG.md", "docs",
];
const BIN_FILES = IS_WIN
  ? ["bin/codeidx-mcp.exe", "bin/onnxruntime.dll", "bin/onnxruntime_providers_shared.dll"]
  : ["bin/codeidx-mcp"];
const MODEL_DIR = "models/models--Xenova--bge-small-zh-v1.5";

function copyTree(rel) {
  const src = path.join(ROOT, rel);
  const stat = fs.statSync(src);
  const dest = path.join(STAGE, rel);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) copyTree(path.join(rel, entry));
  } else {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

fs.rmSync(DIST, { recursive: true, force: true });
for (const rel of COMMON_FILES.concat(BIN_FILES)) copyTree(rel);
copyTree(MODEL_DIR);
if (!IS_WIN) fs.chmodSync(path.join(STAGE, "bin", "codeidx-mcp"), 0o755);

// 兜底：若引擎是以共享库方式链接 ORT 构建的（ort-sys 的 copy-dylibs），
// ORT 共享库会落在 engine/target/release 里，一并塞进 bin/。
// 发行构建走静态链接（见 engine/Cargo.toml），这里通常什么都不做。
const targetDir = path.join(ROOT, "engine", "target", "release");
if (fs.existsSync(targetDir)) {
  for (const name of fs.readdirSync(targetDir)) {
    if (/^(lib)?onnxruntime.*\.(dll|so[^.]*|dylib)$/.test(name)) {
      const src = path.join(targetDir, name);
      if (fs.statSync(src).isFile()) {
        fs.copyFileSync(src, path.join(STAGE, "bin", name));
        console.log("staged ORT lib: " + name);
      }
    }
  }
}

// Static manifest checks run on all platforms; full verify (which launches the
// engine) is only meaningful where a matching engine binary is staged.
execFileSync(process.execPath, [path.join(STAGE, "scripts", "check-manifest.cjs")], { stdio: "inherit" });

const zip = path.join(DIST, NAME + ".zip");
if (process.platform === "win32") {
  execFileSync("pwsh", ["-NoProfile", "-Command",
    "Compress-Archive -Path '" + STAGE.replace(/'/g, "''") + "' -DestinationPath '" + zip.replace(/'/g, "''") + "' -CompressionLevel Optimal"], { stdio: "inherit" });
} else {
  execFileSync("tar", ["-a", "-c", "-f", zip, "-C", DIST, "dsh-codeidx"], { stdio: "inherit" });
}
const { createHash } = require("crypto");
const hash = createHash("sha256").update(fs.readFileSync(zip)).digest("hex");
fs.writeFileSync(zip + ".sha256", hash + "  " + NAME + ".zip\n");
console.log("zip: " + zip);
console.log("sha256: " + hash);
