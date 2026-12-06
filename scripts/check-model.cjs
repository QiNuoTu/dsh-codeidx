// 嵌入模型检测的回归。
//
// 模型不随 npm 包分发，缺了它插件照常启动、只是没有向量检索——所以「判断它到底在不在」
// 这件事本身就是用户可见的行为，值得在 CI 的三个平台上都跑一遍。
//
// 覆盖：齐全 / 完全没装 / 半截下载 / 下载后齐全，以及缺模型时子进程带 HF_HUB_OFFLINE=1
// （否则引擎会尝试联网拉取，HF 不通时挂载表现为长时间无响应）。
"use strict";
const { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } = require("node:fs");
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
    workspace: { path: "/tmp" },
  };
  apply(ctx);
  const route = recorded.routes.find((r) => r.kind === "prefix");
  assert.ok(route, "status API route was not registered (is bin/<engine> present?)");
  return {
    entry: recorded.mcp[recorded.mcp.length - 1],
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

(async () => {
  if (STUB) {
    writeFileSync(EXE, "stub");
    chmodSync(EXE, 0o755);
  }
  const temps = [];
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

    console.log("ok: embedding-model detection (installed / missing / partial / repaired)");
  } finally {
    for (const dir of temps) rmSync(dir, { recursive: true, force: true });
    if (STUB) rmSync(EXE, { force: true });
    delete process.env.HF_HOME;
  }
})().catch((error) => {
  console.error("FAILED: " + error.message);
  process.exit(1);
});
