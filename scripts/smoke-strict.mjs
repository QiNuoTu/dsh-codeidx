'use strict';
// Strict smoke: real vector embeddings only. No CODEIDX_DISABLE_VECTOR, no
// enable_vector:false, no fallback-to-keyword. Any degradation is a hard failure.
import { mkdtempSync, cpSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpStdioClient, expect, expectEq } from '../engine/scripts/bb_client.mjs';

const bin = process.argv[2];
if (!bin || !existsSync(bin)) throw Error('usage: node scripts/smoke-strict.mjs <codeidx-mcp-binary>');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const fixture = join(root, 'engine', 'tests', 'fixtures', 'sample-project');
const models = join(root, 'models');
const env = { HF_HOME: models };
if (process.env.CODEIDX_ORT_DYLIB) env.CODEIDX_ORT_DYLIB = process.env.CODEIDX_ORT_DYLIB;
if (process.env.ORT_DYLIB_PATH) env.CODEIDX_ORT_DYLIB = process.env.ORT_DYLIB_PATH;
const client = new McpStdioClient(resolve(bin), { env });
const work = mkdtempSync(join(tmpdir(), 'dsh-codeidx-smoke-'));
cpSync(fixture, work, { recursive: true });
try {
  await client.initialize();
  const m = await client.tool('mount_project', { path: work, enable_vector: true }, { timeoutMs: 300000 });
  expect(!m.isError, 'mount failed: ' + m.text);
  expectEq(m.json?.vector, true, 'vector MUST be enabled (no degradation): ' + m.text);
  expectEq(m.json?.vector_degraded, false, 'vector_degraded MUST be false: ' + m.text);
  expectEq(m.json?.vector_degraded_reason, '', 'no degradation reason allowed: ' + m.text);
  expect(m.json?.symbols > 0, 'symbols indexed');
  const v = await client.tool('search_code', { path: work, query: '组合配置生成标记字符串的函数', mode: 'vector', top_k: 8 }, { timeoutMs: 180000 });
  expect(!v.isError, 'vector search failed: ' + v.text);
  expectEq(v.json?.mode, 'vector', 'vector must not fall back to keyword: ' + v.text);
  expect(String(v.json?.results || '').includes('unicorn_marker_fn'), 'vector result missing unicorn_marker_fn: ' + v.text);
  const h = await client.tool('search_code', { path: work, query: 'unicorn_marker_fn', mode: 'hybrid', top_k: 8 }, { timeoutMs: 180000 });
  expect(!h.isError, 'hybrid search failed: ' + h.text);
  expectEq(h.json?.mode, 'hybrid', 'hybrid must not fall back to keyword: ' + h.text);
  expect(String(h.json?.results || '').includes('src/lib.rs'), 'hybrid result missing definition: ' + h.text);
  expectEq(client.stdoutPollution.length, 0, 'stdout pollution');
  console.log('STRICT_SMOKE_PASS real vector+hybrid, no degradation');
} finally {
  if (!client.exited) await client.kill('SIGTERM');
  rmSync(work, { recursive: true, force: true });
}
