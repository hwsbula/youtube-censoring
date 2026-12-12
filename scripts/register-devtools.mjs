import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { projectRoot } from './browser-environment.mjs';

const name = process.argv[2] ?? process.env.CODEX_DEVTOOLS_SERVER_NAME ?? 'chrome-devtools';
assert.match(name, /^[a-zA-Z0-9_-]+$/, 'Use a simple MCP server name.');
const launcher = path.join(projectRoot, 'scripts/chrome-devtools-mcp.mjs');
const current = spawnSync('codex', ['mcp', 'list', '--json'], { encoding: 'utf8' });
if (current.error) throw current.error;
assert.equal(current.status, 0, current.stderr);
const existing = JSON.parse(current.stdout).find((server) => server.name === name);
if (existing) {
  assert.ok(
    existing.enabled &&
      existing.transport.command === 'node' &&
      JSON.stringify(existing.transport.args) === JSON.stringify([launcher]),
    `MCP server ${name} already uses another configuration. Preserve it; run npm run devtools:register -- <unique-name> for this checkout.`,
  );
  console.log(`Codex MCP server ${name} already points to this checkout.`);
} else {
  const result = spawnSync('codex', ['mcp', 'add', name, '--', 'node', launcher], {
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, 'Codex MCP registration failed.');
}
