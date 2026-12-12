// Content-first sync blackbox: node scripts/bb_sync_hash.mjs <codeidx-mcp>
import assert from 'node:assert/strict';
import { mkdtemp, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { McpStdioClient } from './bb_client.mjs';

const bin = process.argv[2];
if (!bin) throw new Error('usage: bb_sync_hash.mjs <codeidx-mcp>');
const root = await mkdtemp(join(tmpdir(), 'codeidx-sync-hash-'));
const file = join(root, 'main.py');
const client = new McpStdioClient(resolve(bin), { env: { CODEIDX_DISABLE_VECTOR: '1' } });
const body = (result, label) => {
  assert.equal(result.isError, false, `${label}: ${result.text}`);
  assert.ok(result.json, `${label}: expected JSON response, got ${result.text}`);
  return result.json;
};
const tool = (name, args = {}) => client.tool(name, { path: root, ...args });

try {
  await writeFile(file, 'def old_mark(): return 1\n');
  await client.initialize();
  body(await tool('mount_project', { auto_sync: false, enable_vector: false }), 'mount');

  const unchanged = body(await tool('sync_project'), 'unchanged sync');
  assert.equal(unchanged.files_read, 1, JSON.stringify(unchanged));
  assert.equal(unchanged.files_hashed, 1, JSON.stringify(unchanged));
  assert.equal(unchanged.files_parsed, 0, JSON.stringify(unchanged));
  assert.equal(unchanged.files_written, 0, JSON.stringify(unchanged));

  const before = await stat(file);
  await writeFile(file, 'def new_mark(): return 1\n');
  await utimes(file, before.atime, before.mtime);
  const modified = body(await tool('sync_project'), 'same-size, same-mtime edit');
  assert.equal(modified.modified, 1, JSON.stringify(modified));
  assert.equal(modified.files_read, 1, JSON.stringify(modified));
  assert.equal(modified.files_hashed, 1, JSON.stringify(modified));
  assert.equal(modified.files_parsed, 1, JSON.stringify(modified));
  assert.equal(modified.files_written, 1, JSON.stringify(modified));
  const newHit = body(await tool('search_code', { query: 'new_mark', mode: 'keyword' }), 'new symbol search');
  assert.match(newHit.results, /main\.py/);

  await writeFile(file, Buffer.from('def lost_mark(): return 1\0\n'));
  const failed = body(await tool('sync_project'), 'binary rewrite');
  assert.equal(failed.failed, 1, JSON.stringify(failed));
  assert.deepEqual(failed.failed_files, ['main.py'], JSON.stringify(failed));
  assert.equal(failed.files_parsed, 0, JSON.stringify(failed));
  assert.equal(failed.files_written, 0, JSON.stringify(failed));
  const retained = body(await tool('search_code', { query: 'new_mark', mode: 'keyword' }), 'retained old index');
  assert.match(retained.results, /main\.py/);
  assert.doesNotMatch(retained.results, /lost_mark/);

  assert.deepEqual(client.stdoutPollution, []);
  console.log('PASS hash-first sync counters, same-metadata edit detection, and failed-file snapshot retention');
} finally {
  if (!client.exited) await client.kill();
  await rm(root, { recursive: true, force: true });
}
