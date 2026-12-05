// Download fastembed's Xenova/bge-small-zh-v1.5 ONNX model from ModelScope into
// the hf-hub cache layout fastembed reads: <cache>/models--<org>--<name>/refs/main
// + snapshots/<rev>/<file>. Nothing else is written.
const fs = require("fs");
const os = require("os");
const path = require("path");

const CACHE = path.join(os.homedir(), ".cache", "codeidx-mcp");
const REPO = "models--Xenova--bge-small-zh-v1.5";
const REV = "modelscope-master";
const BASE = "https://modelscope.cn/models/Xenova/bge-small-zh-v1.5/resolve/master/";
const FILES = [
  "onnx/model.onnx",
  "tokenizer.json",
  "config.json",
  "special_tokens_map.json",
  "tokenizer_config.json",
];

(async () => {
  const snapshot = path.join(CACHE, REPO, "snapshots", REV);
  fs.mkdirSync(path.join(CACHE, REPO, "refs"), { recursive: true });
  fs.mkdirSync(snapshot, { recursive: true });
  fs.writeFileSync(path.join(CACHE, REPO, "refs", "main"), REV);

  for (const file of FILES) {
    const dest = path.join(snapshot, file);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    if (fs.existsSync(dest) && fs.statSync(dest).size > 0) {
      console.log("skip " + file + " (" + fs.statSync(dest).size + " bytes)");
      continue;
    }
    const url = BASE + file.split("/").map(encodeURIComponent).join("/");
    const t0 = Date.now();
    const res = await fetch(url, { signal: AbortSignal.timeout(1800000) });
    if (!res.ok) throw new Error("HTTP " + res.status + " for " + file);
    const total = Number(res.headers.get("content-length") || 0);
    const handle = fs.openSync(dest + ".part", "w");
    const reader = res.body.getReader();
    let written = 0;
    let mark = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      fs.writeSync(handle, Buffer.from(value));
      written += value.length;
      if (written - mark > 10 * 1024 * 1024) {
        mark = written;
        console.log(file + " " + (written / 1048576).toFixed(1) + "MB / " + (total / 1048576).toFixed(1) + "MB");
      }
    }
    fs.closeSync(handle);
    fs.renameSync(dest + ".part", dest);
    console.log("ok " + file + " " + written + " bytes in " + Math.round((Date.now() - t0) / 1000) + "s");
  }
  console.log("cache root: " + CACHE);
})().catch((error) => {
  console.error("FAILED: " + error.message);
  process.exit(1);
});
