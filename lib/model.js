/**
 * 嵌入模型（fastembed 的 Xenova/bge-small-zh-v1.5）状态检测与一键下载。
 *
 * Host API（lib/index.js）和命令行脚本（scripts/fetch-model.cjs）共用这一份实现，
 * 文件清单、来源顺序和缓存布局只在这里维护。
 *
 * 下载顺序：按首选源开始，任一来源失败自动切换到另一个镜像；所有文件写入成功并
 * 校验齐全后才更新 refs/main，半截下载永远不会被当成已安装。
 */
import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

export const MODEL_REPO = "models--Xenova--bge-small-zh-v1.5";
export const MODEL_FILES = ["onnx/model.onnx", "tokenizer.json", "config.json", "special_tokens_map.json", "tokenizer_config.json"];
export const MODEL_URL_MODELSCOPE = "https://modelscope.cn/models/Xenova/bge-small-zh-v1.5";
export const MODEL_URL_HUGGINGFACE = "https://huggingface.co/Xenova/bge-small-zh-v1.5";

/** 两个来源提供同一模型。`rev` 是写进 refs/main 的快照目录名。 */
export const MODEL_SOURCES = {
  modelscope: {
    id: "modelscope",
    label: "魔搭 ModelScope",
    rev: "modelscope-master",
    base: "https://modelscope.cn/models/Xenova/bge-small-zh-v1.5/resolve/master/",
    page: MODEL_URL_MODELSCOPE,
  },
  huggingface: {
    id: "huggingface",
    label: "HuggingFace",
    rev: "main",
    base: "https://huggingface.co/Xenova/bge-small-zh-v1.5/resolve/main/",
    page: MODEL_URL_HUGGINGFACE,
  },
};
export const MODEL_SOURCE_ORDER = ["modelscope", "huggingface"];

function isNonEmptyFile(path) {
  try {
    const stat = statSync(path);
    return stat.isFile() && stat.size > 0;
  } catch {
    return false;
  }
}

/** 按首选源生成自动回退顺序：auto 走默认顺序，指定源则优先该源、失败再回退另一个。 */
export function modelSourceOrder(prefer = "auto") {
  if (prefer === "auto" || !prefer) return MODEL_SOURCE_ORDER.slice();
  if (!Object.prototype.hasOwnProperty.call(MODEL_SOURCES, prefer)) {
    throw new Error("未知下载源: " + prefer);
  }
  return [prefer, ...MODEL_SOURCE_ORDER.filter((id) => id !== prefer)];
}

/**
 * 嵌入模型是否就位。模型不随 npm 包分发，缺了它插件照常工作、只是没有向量检索；
 * 逐项核对文件而不是只看目录在不在——半截下载同样算「没装」。
 */
export function modelStatusIn(cacheDir) {
  const dir = cacheDir;
  const repo = join(dir, MODEL_REPO);
  let revision = null;
  try {
    const text = readFileSync(join(repo, "refs", "main"), "utf8").trim();
    if (text) revision = text;
  } catch {
    /* 没有 refs/main 就是没装 */
  }
  const snapshot = revision ? join(repo, "snapshots", revision) : "";
  const missing = snapshot ? MODEL_FILES.filter((rel) => !isNonEmptyFile(join(snapshot, rel))) : MODEL_FILES.slice();
  const source = revision
    ? Object.keys(MODEL_SOURCES).find((id) => MODEL_SOURCES[id].rev === revision) || null
    : null;
  return {
    installed: Boolean(snapshot) && missing.length === 0,
    dir,
    repo: MODEL_REPO,
    revision,
    source,
    missing,
    sources: MODEL_SOURCE_ORDER.map((id) => ({
      id,
      label: MODEL_SOURCES[id].label,
      revision: MODEL_SOURCES[id].rev,
      url: MODEL_SOURCES[id].page,
    })),
    download: {
      script: "node scripts/fetch-model.cjs",
      scriptHuggingFace: "node scripts/fetch-model.cjs --source huggingface",
      modelscope: MODEL_URL_MODELSCOPE,
      huggingface: MODEL_URL_HUGGINGFACE,
    },
  };
}

function encodeFile(rel) {
  return rel.split("/").map(encodeURIComponent).join("/");
}

function messageOf(error) {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 下载模型。按首选源顺序依次尝试，任何一步失败都会清理当前 .part 文件并换下一个源。
 * 返回值：{ source, revision, bytes, attempts, model }。全部来源失败时抛出带 attempts 的 Error。
 */
export async function downloadModel(options) {
  const cacheDir = options.cacheDir;
  const prefer = options.prefer || "auto";
  const fetchImpl = options.fetchImpl || ((input, init) => globalThis.fetch(input, init));
  const onProgress = typeof options.onProgress === "function" ? options.onProgress : () => {};
  const order = modelSourceOrder(prefer);
  const attempts = [];

  for (let sourceIndex = 0; sourceIndex < order.length; sourceIndex += 1) {
    const sourceId = order[sourceIndex];
    const source = MODEL_SOURCES[sourceId];
    const snapshot = join(cacheDir, MODEL_REPO, "snapshots", source.rev);
    onProgress({ phase: "source", source: sourceId, sourceIndex, sourceCount: order.length });
    let sourceBytes = 0;
    try {
      for (let fileIndex = 0; fileIndex < MODEL_FILES.length; fileIndex += 1) {
        const rel = MODEL_FILES[fileIndex];
        const dest = join(snapshot, rel);
        mkdirSync(dirname(dest), { recursive: true });
        if (isNonEmptyFile(dest)) {
          const size = statSync(dest).size;
          sourceBytes += size;
          onProgress({ phase: "file-skip", source: sourceId, file: rel, fileIndex: fileIndex + 1, fileCount: MODEL_FILES.length, fileBytes: size, fileTotal: size, sourceBytes });
          continue;
        }
        const url = source.base + encodeFile(rel);
        onProgress({ phase: "file-start", source: sourceId, file: rel, fileIndex: fileIndex + 1, fileCount: MODEL_FILES.length, fileBytes: 0, fileTotal: 0, sourceBytes });
        const response = await fetchImpl(url, {
          headers: { "user-agent": "dsh-codeidx" },
          signal: AbortSignal.timeout(1800000),
        });
        if (!response || !response.ok) {
          throw new Error("HTTP " + (response ? response.status : "?") + " for " + rel + " (" + url + ")");
        }
        if (!response.body) throw new Error("empty response body for " + rel + " (" + url + ")");
        const fileTotal = Number(response.headers.get("content-length") || 0);
        const part = dest + ".part";
        rmSync(part, { force: true });
        let fileBytes = 0;
        const progress = new Transform({
          transform(chunk, _encoding, callback) {
            fileBytes += chunk.length;
            onProgress({ phase: "file-progress", source: sourceId, file: rel, fileIndex: fileIndex + 1, fileCount: MODEL_FILES.length, fileBytes, fileTotal, sourceBytes: sourceBytes + fileBytes });
            callback(null, chunk);
          },
        });
        try {
          await pipeline(Readable.fromWeb(response.body), progress, createWriteStream(part));
        } catch (error) {
          rmSync(part, { force: true });
          throw error;
        }
        if (fileBytes <= 0) {
          rmSync(part, { force: true });
          throw new Error("downloaded 0 bytes for " + rel);
        }
        renameSync(part, dest);
        sourceBytes += fileBytes;
        onProgress({ phase: "file-done", source: sourceId, file: rel, fileIndex: fileIndex + 1, fileCount: MODEL_FILES.length, fileBytes, fileTotal, sourceBytes });
      }
      const missing = MODEL_FILES.filter((rel) => !isNonEmptyFile(join(snapshot, rel)));
      if (missing.length > 0) throw new Error("下载后仍缺文件: " + missing.join(", "));
      const refsDir = join(cacheDir, MODEL_REPO, "refs");
      mkdirSync(refsDir, { recursive: true });
      const refTmp = join(refsDir, "main.tmp-" + process.pid + "-" + Date.now());
      writeFileSync(refTmp, source.rev);
      renameSync(refTmp, join(refsDir, "main"));
      attempts.push({ source: sourceId, ok: true });
      const model = modelStatusIn(cacheDir);
      onProgress({ phase: "done", source: sourceId, revision: source.rev, attempts: attempts.map((item) => ({ ...item })) });
      return { source: sourceId, revision: source.rev, bytes: sourceBytes, attempts: attempts.map((item) => ({ ...item })), model };
    } catch (error) {
      const message = messageOf(error);
      attempts.push({ source: sourceId, ok: false, error: message });
      onProgress({ phase: "source-failed", source: sourceId, error: message, attempts: attempts.map((item) => ({ ...item })) });
    }
  }
  const error = new Error("所有下载源均失败：" + attempts.map((item) => item.source + " — " + item.error).join("; "));
  error.attempts = attempts;
  throw error;
}
