// Download fastembed's Xenova/bge-small-zh-v1.5 ONNX embedding model into the
// hf-hub cache layout fastembed reads: <cache>/models--<org>--<name>/refs/main
// + snapshots/<rev>/<file>. Nothing else is written.
//
// Usage:
//   node scripts/fetch-model.cjs                      # ModelScope -> ~/.cache/codeidx-mcp
//   node scripts/fetch-model.cjs --source huggingface  # HuggingFace mirror of the same model
//   node scripts/fetch-model.cjs --dir D:/models       # custom cache root
//
// The model is NOT shipped in the npm package: without it the plugin still runs,
// it just has no vector search. Re-running this script is safe (it skips files
// that already downloaded).
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");

const REPO = "models--Xenova--bge-small-zh-v1.5";
const FILES = [
  "onnx/model.onnx",
  "tokenizer.json",
  "config.json",
  "special_tokens_map.json",
  "tokenizer_config.json",
];

/** 两个来源提供同一模型。`rev` 是写进 refs/main 的快照目录名。 */
const SOURCES = {
  modelscope: {
    rev: "modelscope-master",
    base: "https://modelscope.cn/models/Xenova/bge-small-zh-v1.5/resolve/master/",
  },
  huggingface: {
    rev: "main",
    base: "https://huggingface.co/Xenova/bge-small-zh-v1.5/resolve/main/",
  },
};

function parseArgs(argv) {
  const options = { source: "modelscope", dir: path.join(os.homedir(), ".cache", "codeidx-mcp") };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (flag === "--source") {
      if (!value || !SOURCES[value]) {
        throw Error("--source must be one of: " + Object.keys(SOURCES).join(", "));
      }
      options.source = value;
      i += 1;
    } else if (flag === "--dir") {
      if (!value) throw Error("--dir needs a path");
      options.dir = path.resolve(value);
      i += 1;
    } else if (flag === "--help" || flag === "-h") {
      console.log("usage: node scripts/fetch-model.cjs [--source modelscope|huggingface] [--dir <cache root>]");
      process.exit(0);
    } else {
      throw Error("unknown argument: " + flag);
    }
  }
  return options;
}

(async () => {
  const options = parseArgs(process.argv.slice(2));
  const source = SOURCES[options.source];
  const cache = options.dir;
  const snapshot = path.join(cache, REPO, "snapshots", source.rev);
  fs.mkdirSync(path.join(cache, REPO, "refs"), { recursive: true });
  fs.mkdirSync(snapshot, { recursive: true });
  fs.writeFileSync(path.join(cache, REPO, "refs", "main"), source.rev);
  console.log("source: " + options.source);
  console.log("cache root: " + cache);

  for (const file of FILES) {
    const dest = path.join(snapshot, file);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    if (fs.existsSync(dest) && fs.statSync(dest).size > 0) {
      console.log("skip " + file + " (" + fs.statSync(dest).size + " bytes)");
      continue;
    }
    const url = source.base + file.split("/").map(encodeURIComponent).join("/");
    const t0 = Date.now();
    const res = await fetch(url, { signal: AbortSignal.timeout(1800000) });
    if (!res.ok) throw new Error("HTTP " + res.status + " for " + file + " (" + url + ")");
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
    if (written === 0) {
      fs.rmSync(dest + ".part", { force: true });
      throw new Error("downloaded 0 bytes for " + file);
    }
    fs.renameSync(dest + ".part", dest);
    console.log("ok " + file + " " + written + " bytes in " + Math.round((Date.now() - t0) / 1000) + "s");
  }
  console.log("模型已就位。下次挂载项目时即启用向量检索，不需要重装插件。");
})().catch((error) => {
  console.error("FAILED: " + error.message);
  process.exit(1);
});
