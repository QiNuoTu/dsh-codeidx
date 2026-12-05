// Build the release zip from this checkout. Run: node scripts/package-release.cjs
// Stages a clean plugin directory (no docs/, no .git), runs verify.mjs inside it,
// then zips via PowerShell Compress-Archive and prints the SHA-256.
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.join(__dirname, "..");
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
const VERSION = pkg.version;
const NAME = "dsh-codeidx-" + VERSION + "-win-x64";
const DIST = path.join(ROOT, "dist");
const STAGE = path.join(DIST, "dsh-codeidx");

const FILES = [
  "package.json", "cordis.patch.yml", "icon.svg", "README.md", "LICENSE",
  "lib/index.js", "lib/client.js", "lib/panel.css",
  "locale/zh.json", "locale/en.json",
  "scripts/attach-profile.ps1", "scripts/detach-profile.ps1", "scripts/fetch-model.cjs",
  "scripts/verify.mjs", "scripts/check-graph.cjs", "scripts/check-render.cjs", "scripts/preview.cjs",
  "scripts/package-release.cjs",
  "bin/codeidx-mcp.exe", "bin/onnxruntime.dll", "bin/onnxruntime_providers_shared.dll",
];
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
for (const rel of FILES) copyTree(rel);
copyTree(MODEL_DIR);

// verify inside the staged copy
execFileSync(process.execPath, [path.join(STAGE, "scripts", "verify.mjs")], { stdio: "inherit" });

const zip = path.join(DIST, NAME + ".zip");
// stdio must stay "inherit": under the DSH sandbox, capturing a child's
// piped output fails with EPERM. Compress-Archive writes the zip itself.
execFileSync("pwsh", ["-NoProfile", "-Command",
  "Compress-Archive -Path '" + STAGE.replace(/'/g, "''") + "' -DestinationPath '" + zip.replace(/'/g, "''") + "' -CompressionLevel Optimal"], { stdio: "inherit" });
// Hash via Node crypto: capturing another program's piped stdio is blocked
// under the DSH sandbox (EPERM), and this keeps the script shell-free.
const { createHash } = require("crypto");
const hash = createHash("sha256").update(fs.readFileSync(zip)).digest("hex");
fs.writeFileSync(zip + ".sha256", hash + "  " + NAME + ".zip\n");
console.log("zip: " + zip);
console.log("sha256: " + hash);
