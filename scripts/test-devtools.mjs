import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import path from 'node:path';
import { projectRoot } from './browser-environment.mjs';

const client = new Client({ name: 'extension-builder-verification', version: '1.0.0' });
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [path.join(projectRoot, 'scripts/chrome-devtools-mcp.mjs'), ...process.argv.slice(2)],
  cwd: projectRoot,
  stderr: 'inherit',
  env: Object.fromEntries(Object.entries(process.env).filter(([, value]) => value !== undefined)),
});
const server = createServer((_request, response) => {
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  response.end(
    '<!doctype html><html lang="en"><head><title>DevTools fixture</title></head><body><p id="fixture">This page must remain outside the filter.</p></body></html>',
  );
});

async function tool(name, args = {}) {
  const result = await client.callTool({ name, arguments: args }, undefined, { timeout: 30_000 });
  const output = result.content
    .filter((item) => item.type === 'text')
    .map((item) => item.text)
    .join('\n');
  assert.ok(!result.isError, `${name} failed: ${output}`);
  return output;
}

function pageId(output, url) {
  const line = output.split('\n').find((entry) => entry.includes(`(${url})`));
  const id = Number(line?.match(/^(\d+):/)?.[1]);
  assert.ok(id > 0, `Page not reported by MCP: ${url}\n${output}`);
  return id;
}

function evaluated(output) {
  const json = output.match(/```json\s*([\s\S]*?)```/)?.[1];
  assert.ok(json, `Expected a JSON evaluation result: ${output}`);
  return JSON.parse(json);
}

try {
  await client.connect(transport);
  const { tools } = await client.listTools();
  for (const name of [
    'install_extension',
    'list_extensions',
    'reload_extension',
    'trigger_extension_action',
    'evaluate_script',
    'uninstall_extension',
  ]) {
    assert.ok(
      tools.some((item) => item.name === name),
      `Missing extension tool: ${name}`,
    );
  }
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}/fixture`;
  const installed = await tool('install_extension', { path: path.join(projectRoot, 'dist') });
  const id = installed.match(/Id: ([a-p]{32})/)?.[1];
  assert.ok(id, 'The extension installation must return its ID.');
  assert.match(await tool('list_extensions'), new RegExp(id));
  await tool('reload_extension', { id });
  const popupUrl = `chrome-extension://${id}/popup.html`;
  const popupId = pageId(await tool('new_page', { url: popupUrl }), popupUrl);
  const manifest = evaluated(
    await tool('evaluate_script', {
      pageId: popupId,
      function: '() => chrome.runtime.getManifest()',
    }),
  );
  assert.equal(manifest.name, 'YouTube Censoring');
  assert.deepEqual(manifest.permissions, ['storage']);
  assert.ok(
    !manifest.host_permissions?.length,
    'Verify the shipped manifest without test host access.',
  );
  const pages = await tool('list_pages');
  const workerId = pages
    .split('\n')
    .find((line) => line.includes(`chrome-extension://${id}/background.js`))
    ?.split(':')[0];
  assert.ok(workerId, 'The extension service worker must be visible to MCP.');
  assert.equal(
    evaluated(
      await tool('evaluate_script', {
        serviceWorkerId: workerId,
        function: '() => chrome.runtime.getManifest().name',
      }),
    ),
    'YouTube Censoring',
  );
  console.log(
    'Verified MCP installation, listing, reload, extension page, and service-worker evaluation.',
  );

  const fixtureId = pageId(await tool('new_page', { url }), url);
  assert.deepEqual(
    manifest.content_scripts.map((script) => script.matches),
    [['https://www.youtube.com/*'], ['https://www.youtube.com/*']],
  );
  const accessProbe = `async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    try {
      await chrome.tabs.sendMessage(tab.id,'report');
      return true;
    } catch { return false; }
  }`;
  await tool('select_page', { pageId: fixtureId, bringToFront: true });
  assert.equal(
    evaluated(await tool('evaluate_script', { pageId: popupId, function: accessProbe })),
    false,
  );
  await tool('trigger_extension_action', { id });
  assert.equal(
    evaluated(await tool('evaluate_script', { pageId: popupId, function: accessProbe })),
    false,
  );
  assert.equal(
    evaluated(
      await tool('evaluate_script', {
        pageId: popupId,
        function: '() => document.querySelector("#preMs").value',
      }),
    ),
    '150',
  );
  assert.equal(
    evaluated(
      await tool('evaluate_script', {
        pageId: popupId,
        function: '() => document.querySelector("#status").textContent',
      }),
    ),
    'Waiting for a video',
  );
  console.log(
    'Verified native toolbar action, popup defaults and no content script access outside YouTube.',
  );
  await tool('uninstall_extension', { id });
  assert.ok(
    !(await tool('list_extensions')).includes(id),
    'The test extension must be uninstalled.',
  );
  console.log('Chrome DevTools MCP verification passed; isolated test extension removed.');
} finally {
  await client.close();
  await transport.close();
  if (server.listening)
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
}
