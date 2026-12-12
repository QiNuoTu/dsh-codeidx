// CI: 清单与 JSON 一致性校验（跨平台，不依赖 bin/ 与 models/）
const fs = require("fs");
const path = require("path");
const assert = require("assert");

const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));

const pkg = JSON.parse(read("package.json"));
assert.equal(pkg.name, "dsh-codeidx");
assert.equal(pkg.version, "0.2.1");
assert.equal(pkg.engines.dsh, ">=0.2.0 <0.3.0");
if (exists("engine/Cargo.toml")) {
  const engineManifest = read("engine/Cargo.toml");
  assert.match(engineManifest, /version\s*=\s*"0\.2\.3"/, "vendored engine workspace version");
  const lock = read("engine/Cargo.lock");
  for (const crate of ["codeidx-ast", "codeidx-lsp", "codeidx-mcp", "codeidx-project", "codeidx-protocol", "codeidx-store", "codeidx-tui"]) {
    assert.match(lock, new RegExp(`name = "${crate}"\\r?\\nversion = "0\\.2\\.3"`), crate + " lock version mismatch");
  }
}
for (const [name, version] of Object.entries(pkg.optionalDependencies)) assert.equal(version, pkg.version, name + " version mismatch");
assert.ok(exists(pkg.dsh.bundle.patch.replace(/^\.\//, "")), "bundle patch missing");
for (const [key, value] of Object.entries(pkg.exports)) {
  if (typeof value !== "string" || value.includes("*")) continue;
  const rel = value.replace(/^\.\//, "");
  assert.ok(exists(rel), "export missing: " + key + " -> " + rel);
}
for (const lang of ["zh", "en"]) JSON.parse(read("locale/" + lang + ".json"));
assert.ok(exists("CHANGELOG.md"), "CHANGELOG.md missing");
console.log("manifest ok");
