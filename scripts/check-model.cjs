// 嵌入模型检测的回归。
//
// 模型不随 npm 包分发，缺了它插件照常启动、只是没有向量检索——所以「判断它到底在不在」
// 这件事本身就是用户可见的行为，值得在 CI 的三个平台上都跑一遍。
//
// 覆盖：齐全 / 完全没装 / 半截下载 / 下载后齐全，以及缺模型时子进程带 HF_HUB_OFFLINE=1
// （否则引擎会尝试联网拉取，HF 不通时挂载表现为长时间无响应）。
"use strict";
const { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const assert = require("node:assert");

const ROOT = join(__dirname, "..");
const REPO = "models--Xenova--bge-small-zh-v1.5";
const FILES = ["onnx/model.onnx", "tokenizer.json", "config.json", "special_tokens_map.json", "tokenizer_config.json"];
const EXE = join(ROOT, "bin", process.platform === "win32" ? "codeidx-mcp.exe" : "codeidx-mcp");
const STUB = process.platform !== "win32" && !existsSync(EXE);

function boot(apply) {
  const recorded = { mcp: [], routes: [] };
  const ctx = {
    mcpManager: {
      register(server, entry) { recorded.mcp.push({ server, entry }); return () => {}; },
      list: () => [],
      restart: () => {},
    },
    webServer: { register(route) { recorded.routes.push(route); return () => {}; } },
    effect(factory) { factory(); },
    on() { return () => {}; },
    workspaceRegistry: { list: () => [{ defaultEnvironmentId: "env-tmp" }], environments: { mainDirectory: () => "/tmp" } },
  };
  apply(ctx);
  const route = recorded.routes.find((r) => r.kind === "prefix");
  assert.ok(route, "status API route was not registered (is bin/<engine> present?)");
  return {
    entry: recorded.mcp[recorded.mcp.length - 1],
    resource: route.resource,
    status: async () => (await route.resource(new Request("http://local/dsh-codeidx/api/status"))).json(),
  };
}

function seedModel(root) {
  const snapshot = join(root, REPO, "snapshots", "modelscope-master");
  mkdirSync(join(snapshot, "onnx"), { recursive: true });
  mkdirSync(join(root, REPO, "refs"), { recursive: true });
  writeFileSync(join(root, REPO, "refs", "main"), "modelscope-master");
  return snapshot;
}

function mockFetch(mode) {
  return async (url) => {
    const href = String(url);
    const isModelscope = href.includes("modelscope.cn");
    const isHuggingFace = href.includes("huggingface.co");
    if (mode === "hf-only") {
      if (isModelscope) throw new Error("modelscope blocked");
      if (!isHuggingFace) throw new Error("unexpected url: " + href);
    } else if (mode === "ms-only") {
      if (isHuggingFace) throw new Error("huggingface blocked");
      if (!isModelscope) throw new Error("unexpected url: " + href);
    } else {
      throw new Error("offline");
    }
    const bytes = JSON.stringify({ stub: true, file: href.slice(href.lastIndexOf("/") + 1) });
    return new Response(bytes, {
      status: 200,
      headers: { "content-type": "application/json", "content-length": String(Buffer.byteLength(bytes)) },
    });
  };
}

async function waitDownload(api) {
  for (let i = 0; i < 500; i += 1) {
    const body = await api.status();
    if (body.download && (body.download.state === "done" || body.download.state === "error")) return body;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("model download did not finish");
}

(async () => {
  if (STUB) {
    writeFileSync(EXE, "stub");
    chmodSync(EXE, 0o755);
  }
  const temps = [];
  const realFetch = globalThis.fetch;
  try {
    const { apply } = await import("../lib/index.js");

    // 1) 仓库自带 models/：就位，且不给引擎加 offline 开关。
    delete process.env.HF_HOME;
    if (existsSync(join(ROOT, "models", REPO))) {
      const a = boot(apply);
      const s = await a.status();
      assert.equal(s.model.installed, true, "packaged models/ should count as installed");
      assert.deepEqual(s.model.missing, []);
      assert.ok(!(a.entry.entry.env || {}).HF_HUB_OFFLINE, "installed model must not force offline");
      console.log("ok: packaged models/ detected");
    } else {
      console.log("skip: repo has no models/ (npm-style install) - packaged case not checked");
    }

    // 2) 完全没装：报告缺 5 个文件，并要求引擎离线（避免卡在联网下载）。
    const empty = mkdtempSync(join(tmpdir(), "dsh-codeidx-model-empty-"));
    temps.push(empty);
    process.env.HF_HOME = empty;
    const b = boot(apply);
    const s2 = await b.status();
    assert.equal(s2.model.installed, false, "empty cache must not count as installed");
    assert.deepEqual(s2.model.missing, FILES, "all five files should be reported missing");
    assert.equal((b.entry.entry.env || {}).HF_HUB_OFFLINE, "1", "missing model must force HF_HUB_OFFLINE");
    assert.equal(s2.model.dir, empty, "HF_HOME wins over the packaged cache dir");
    assert.ok(/^https:\/\/modelscope\.cn\//.test(s2.model.download.modelscope), "modelscope url");
    assert.ok(/^https:\/\/huggingface\.co\//.test(s2.model.download.huggingface), "huggingface url");
    console.log("ok: missing model reported with download hints + offline env");

    // 3) 半截下载：refs/main 在但缺 onnx/model.onnx，仍算没装，且指出缺哪个文件。
    const half = mkdtempSync(join(tmpdir(), "dsh-codeidx-model-half-"));
    temps.push(half);
    const halfSnap = seedModel(half);
    for (const rel of FILES.filter((f) => f !== "onnx/model.onnx")) writeFileSync(join(halfSnap, rel), "x");
    process.env.HF_HOME = half;
    const c = boot(apply);
    const s3 = await c.status();
    assert.equal(s3.model.installed, false, "partial download must not count as installed");
    assert.deepEqual(s3.model.missing, ["onnx/model.onnx"], "only the missing file is listed");
    console.log("ok: partial download detected (" + s3.model.missing.join(", ") + ")");

    // 4) 补齐：就位，offline 开关消失（用户下载后不需要重装插件）。
    writeFileSync(join(halfSnap, "onnx", "model.onnx"), "x");
    const d = boot(apply);
    const s4 = await d.status();
    assert.equal(s4.model.installed, true, "complete download must count as installed");
    assert.ok(!(d.entry.entry.env || {}).HF_HUB_OFFLINE, "complete model must not force offline");
    console.log("ok: complete model detected, offline flag dropped");

    // 5) 插件设置的一键下载：首选源失败自动换到下一个镜像。
    const autoDir = mkdtempSync(join(tmpdir(), "dsh-codeidx-model-dl-auto-"));
    temps.push(autoDir);
    process.env.HF_HOME = autoDir;
    globalThis.fetch = mockFetch("hf-only");
    const autoApi = boot(apply);
    const autoStart = await (await autoApi.resource(new Request("http://local/dsh-codeidx/api/model/download?source=auto"))).json();
    assert.equal(autoStart.ok, true, "download action responds ok");
    assert.equal(autoStart.alreadyInstalled, false, "empty cache is not treated as installed");
    const autoDone = await waitDownload(autoApi);
    assert.equal(autoDone.download.state, "done", "auto download finishes after fallback");
    assert.equal(autoDone.download.currentSource, "huggingface", "ModelScope failure falls back to HuggingFace");
    assert.equal(autoDone.download.attempts.length, 2, "both sources are recorded");
    assert.equal(autoDone.download.attempts[0].source, "modelscope");
    assert.equal(autoDone.download.attempts[0].ok, false);
    assert.equal(autoDone.download.attempts[1].source, "huggingface");
    assert.equal(autoDone.download.attempts[1].ok, true);
    assert.equal(autoDone.model.installed, true, "fallback download counts as installed");
    assert.equal(autoDone.model.source, "huggingface");
    assert.equal(autoDone.model.revision, "main");
    assert.equal(readFileSync(join(autoDir, REPO, "refs", "main"), "utf8"), "main");
    for (const rel of FILES) assert.ok(existsSync(join(autoDir, REPO, "snapshots", "main", rel)), "missing " + rel);
    console.log("ok: one-click download falls back ModelScope -> HuggingFace");

    // 6) 手动选择 HuggingFace：首选 HuggingFace，失败后回退魔搭。
    const manualDir = mkdtempSync(join(tmpdir(), "dsh-codeidx-model-dl-manual-"));
    temps.push(manualDir);
    process.env.HF_HOME = manualDir;
    globalThis.fetch = mockFetch("ms-only");
    const manualApi = boot(apply);
    const manualStart = await (await manualApi.resource(new Request("http://local/dsh-codeidx/api/model/download?source=huggingface"))).json();
    assert.equal(manualStart.ok, true);
    const manualDone = await waitDownload(manualApi);
    assert.equal(manualDone.download.state, "done", "manual preferred source falls back");
    assert.equal(manualDone.download.attempts[0].source, "huggingface", "manual source is attempted first");
    assert.equal(manualDone.download.attempts[0].ok, false);
    assert.equal(manualDone.download.attempts[1].source, "modelscope", "fallback reaches ModelScope");
    assert.equal(manualDone.model.source, "modelscope");
    assert.equal(manualDone.model.revision, "modelscope-master");
    console.log("ok: manual source preference attempts chosen mirror first");

    // 7) 所有来源都失败：报告错误，不写 refs/main，不把半截目录算作已安装。
    const failDir = mkdtempSync(join(tmpdir(), "dsh-codeidx-model-dl-fail-"));
    temps.push(failDir);
    process.env.HF_HOME = failDir;
    globalThis.fetch = mockFetch("offline");
    const failApi = boot(apply);
    const failStart = await (await failApi.resource(new Request("http://local/dsh-codeidx/api/model/download?source=auto"))).json();
    assert.equal(failStart.ok, true);
    const failDone = await waitDownload(failApi);
    assert.equal(failDone.download.state, "error", "all-source failure is reported");
    assert.equal(failDone.download.attempts.length, 2, "each attempted source is recorded");
    assert.ok(failDone.download.error, "failure keeps a message");
    assert.equal(failDone.model.installed, false, "failed download must not count as installed");
    assert.ok(!existsSync(join(failDir, REPO, "refs", "main")), "failed download must not write refs/main");
    const invalid = await failApi.resource(new Request("http://local/dsh-codeidx/api/model/download?source=bogus"));
    assert.equal(invalid.status, 400, "unknown source is rejected");
    console.log("ok: all-source failure reported and invalid source rejected");

    console.log("ok: embedding-model detection (installed / missing / partial / repaired) + one-click download fallback");
  } finally {
    globalThis.fetch = realFetch;
    for (const dir of temps) rmSync(dir, { recursive: true, force: true });
    if (STUB) rmSync(EXE, { force: true });
    delete process.env.HF_HOME;
  }
})().catch((error) => {
  console.error("FAILED: " + error.message);
  process.exit(1);
});
