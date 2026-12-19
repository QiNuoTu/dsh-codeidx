// Download fastembed's Xenova/bge-small-zh-v1.5 ONNX embedding model into the
// hf-hub cache layout fastembed reads: <cache>/models--<org>--<name>/refs/main
// + snapshots/<rev>/<file>. Nothing else is written.
//
// Usage:
//   node scripts/fetch-model.cjs                       # auto: ModelScope -> HuggingFace
//   node scripts/fetch-model.cjs --source modelscope   # prefer ModelScope, fall back to HuggingFace
//   node scripts/fetch-model.cjs --source huggingface  # prefer HuggingFace, fall back to ModelScope
//   node scripts/fetch-model.cjs --dir D:/models       # custom cache root
//
// The model is NOT shipped in the npm package: without it the plugin still runs,
// it just has no vector search. Re-running this script is safe (it skips files
// that already downloaded). Each source failure automatically falls back to the
// next mirror; refs/main is only updated after all five files are complete.
"use strict";
const os = require("os");
const path = require("path");
const { pathToFileURL } = require("url");

const SOURCE_CHOICES = ["auto", "modelscope", "huggingface"];

function parseArgs(argv) {
  const options = { source: "auto", dir: path.join(os.homedir(), ".cache", "codeidx-mcp") };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (flag === "--source") {
      if (!value || !SOURCE_CHOICES.includes(value)) {
        throw Error("--source must be one of: " + SOURCE_CHOICES.join(", "));
      }
      options.source = value;
      i += 1;
    } else if (flag === "--dir") {
      if (!value) throw Error("--dir needs a path");
      options.dir = path.resolve(value);
      i += 1;
    } else if (flag === "--help" || flag === "-h") {
      console.log("usage: node scripts/fetch-model.cjs [--source auto|modelscope|huggingface] [--dir <cache root>]");
      process.exit(0);
    } else {
      throw Error("unknown argument: " + flag);
    }
  }
  return options;
}

(async () => {
  const options = parseArgs(process.argv.slice(2));
  const { downloadModel } = await import(pathToFileURL(path.join(__dirname, "..", "lib", "model.js")).href);
  console.log("source: " + options.source);
  console.log("cache root: " + options.dir);
  let highWater = 0;
  let loggedFile = "";
  const result = await downloadModel({
    cacheDir: options.dir,
    prefer: options.source,
    onProgress(event) {
      if (event.phase === "source") {
        highWater = 0;
        loggedFile = "";
        console.log("try source: " + event.source);
      } else if (event.phase === "file-skip") {
        console.log("skip " + event.file + " (already present)");
      } else if (event.phase === "file-start") {
        highWater = 0;
        loggedFile = event.file;
        console.log("download " + event.file + (event.fileIndex ? " (" + event.fileIndex + "/" + event.fileCount + ")" : ""));
      } else if (event.phase === "file-progress") {
        if (event.file === loggedFile && event.fileBytes - highWater > 10 * 1024 * 1024) {
          highWater = event.fileBytes;
          const total = event.fileTotal ? " / " + (event.fileTotal / 1048576).toFixed(1) + "MB" : "";
          console.log(event.file + " " + (event.fileBytes / 1048576).toFixed(1) + "MB" + total);
        }
      } else if (event.phase === "file-done") {
        console.log("ok " + event.file + " " + event.fileBytes + " bytes");
      } else if (event.phase === "source-failed") {
        console.error("source " + event.source + " failed: " + event.error + " - trying next source");
      }
    },
  });
  console.log("source used: " + result.source);
  console.log("模型已就位。下次挂载项目时即启用向量检索，不需要重装插件。");
})().catch((error) => {
  console.error("FAILED: " + error.message);
  process.exit(1);
});
