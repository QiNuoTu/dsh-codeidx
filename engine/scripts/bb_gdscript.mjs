// GDScript blackbox smoke: node scripts/bb_gdscript.mjs <codeidx-mcp>
// Exercises the published MCP surface without a Godot LSP or embedding model.
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpStdioClient } from './bb_client.mjs';

const bin = process.argv[2];
if (!bin) throw new Error('usage: bb_gdscript.mjs <codeidx-mcp>');
const here = dirname(fileURLToPath(import.meta.url));
const fixture = resolve(here, '../tests/fixtures/gdscript-project');
const work = mkdtempSync(join(tmpdir(), 'codeidx-gdscript-'));
cpSync(fixture, work, { recursive: true });
const client = new McpStdioClient(resolve(bin), {
  env: { CODEIDX_DISABLE_VECTOR: '1' },
});

try {
  await client.initialize();
  const mount = await client.tool('mount_project', {
    path: work,
    auto_sync: false,
    enable_vector: false,
  });
  assert.equal(mount.isError, false, mount.text);
  assert.equal(mount.json?.mounted, true, mount.text);
  assert.equal(mount.json?.vector, false, mount.text);
  assert.ok(mount.json?.symbols >= 20, mount.text);

  const outline = await client.tool('get_file_outline', { path: work, file_path: 'player.gd' });
  assert.equal(outline.isError, false, outline.text);
  assert.ok(outline.json?.symbols.some((item) => item.name === 'Player' && item.kind === 'class'), outline.text);
  assert.ok(outline.json?.symbols.some((item) => item.name === 'apply_health' && item.kind === 'method'), outline.text);
  assert.ok(outline.json?.symbols.some((item) => item.name === 'MOVING' && item.kind === 'const'), outline.text);

  const search = await client.tool('search_code', {
    path: work,
    query: 'health_changed',
    mode: 'keyword',
    top_k: 10,
  });
  assert.equal(search.isError, false, search.text);
  assert.match(search.json?.results ?? '', /player\.gd/);

  const source = await client.tool('read_symbol', {
    path: work,
    file_path: 'player.gd',
    symbol_name: 'apply_health',
  });
  assert.equal(source.isError, false, source.text);
  assert.match(source.json?.code ?? '', /health_changed\.emit/);

  const calls = await client.tool('trace_calls', {
    path: work,
    file_path: 'player.gd',
    symbol: 'apply_health',
    direction: 'up',
    max_depth: 2,
    refine_lsp: false,
  });
  assert.equal(calls.isError, false, calls.text);
  assert.deepEqual(
    calls.json?.roots?.[0]?.children?.map((item) => item.location.symbol),
    ['_ready', 'reset'],
    calls.text,
  );

  const lsp = await client.tool('lsp_hover', {
    path: work,
    file_path: 'player.gd',
    line: 1,
    character: 1,
  });
  assert.equal(lsp.isError, true, lsp.text);
  assert.match(lsp.text, /not configured for gdscript/);

  const unmount = await client.tool('unmount_project', { path: work });
  assert.equal(unmount.isError, false, unmount.text);
  assert.equal(unmount.json?.unmounted, true, unmount.text);
  assert.deepEqual(client.stdoutPollution, []);
  console.log('PASS GDScript mount, outline, search, source, static callflow, and explicit LSP degradation');
} finally {
  if (!client.exited) await client.kill();
  rmSync(work, { recursive: true, force: true });
}
