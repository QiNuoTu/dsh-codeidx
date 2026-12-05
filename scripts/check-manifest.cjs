// CI: 清单与 JSON 一致性校验（跨平台，不依赖 bin/ 与 models/）
const fs = require("fs");
const path = require("path");
const assert = require("assert");

const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));

const pkg = JSON.parse(read("package.json"));
assert.equal(pkg.name, "dsh-codeidx");
assert.equal(pkg.engines.dsh, ">=0.2.0 <0.3.0");
assert.ok(exists(pkg.dsh.bundle.patch.replace(/^\.\//, "")), "bundle patch missing");
for (const [key, value] of Object.entries(pkg.exports)) {
  if (typeof value !== "string" || value.includes("*")) continue;
  const rel = value.replace(/^\.\//, "");
  assert.ok(exists(rel), "export missing: " + key + " -> " + rel);
}
for (const lang of ["zh", "en"]) JSON.parse(read("locale/" + lang + ".json"));
console.log("manifest ok");
