import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { browserEnvironment, projectRoot } from '../../scripts/browser-environment.mjs';
import { validateWebStoreListing } from '../../scripts/webstore-listing.mjs';

test('browser setup and test execution reuse a prepared workspace cache, honoring overrides', async () => {
  const workspace = await mkdtemp(path.join(tmpdir(), 'extension-tooling-'));
  try {
    const root = path.join(workspace, 'project');
    await mkdir(root);
    assert.equal(
      browserEnvironment({}, root).PLAYWRIGHT_BROWSERS_PATH,
      path.join(root, '.cache/ms-playwright'),
    );
    const shared = path.join(workspace, '.cache/ms-playwright');
    await mkdir(shared, { recursive: true });
    assert.equal(browserEnvironment({}, root).PLAYWRIGHT_BROWSERS_PATH, shared);
    assert.equal(
      browserEnvironment({ PLAYWRIGHT_BROWSERS_PATH: '/custom/browser-cache' }, root)
        .PLAYWRIGHT_BROWSERS_PATH,
      '/custom/browser-cache',
    );
    assert.equal(
      browserEnvironment({ PLAYWRIGHT_BROWSERS_PATH: '0' }, root).PLAYWRIGHT_BROWSERS_PATH,
      '0',
    );
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

const listing = await readFile(path.join(projectRoot, 'CHROMEWEBSTORE.md'), 'utf8');
const manifest = JSON.parse(await readFile(path.join(projectRoot, 'public/manifest.json'), 'utf8'));

test('store listing matches shipped metadata and permission inventory', () => {
  validateWebStoreListing(listing, manifest);
});

test('changing product identity or version requires updating the listing', () => {
  for (const [key, value] of [
    ['name', 'Another extension'],
    ['description', 'A new description'],
    ['version', '2.0.0'],
    ['minimum_chrome_version', '144'],
  ]) {
    assert.throws(
      () => validateWebStoreListing(listing, { ...manifest, [key]: value }),
      /differs from the manifest/,
    );
  }
});

test('new required, optional, and host access cannot ship without a store justification', () => {
  for (const type of [
    'permissions',
    'optional_permissions',
    'host_permissions',
    'optional_host_permissions',
  ]) {
    const permission = type.includes('host') ? 'https://example.com/*' : 'tabs';
    assert.throws(
      () =>
        validateWebStoreListing(listing, {
          ...manifest,
          [type]: [...(manifest[type] ?? []), permission],
        }),
      /every manifest permission/,
    );
  }
});

test('removed permissions, duplicate justifications, and empty reasons are rejected', () => {
  assert.throws(
    () =>
      validateWebStoreListing(listing, {
        ...manifest,
        permissions: manifest.permissions.filter((permission) => permission !== 'storage'),
      }),
    /every manifest permission/,
  );
  const row = listing.split('\n').find((line) => /^\|\s*storage\s*\|/.test(line));
  assert.ok(row, 'The fixture listing must contain the storage justification.');
  assert.throws(
    () => validateWebStoreListing(listing.replace(row, `${row}\n${row}`), manifest),
    /every manifest permission/,
  );
  assert.throws(
    () => validateWebStoreListing(listing.replace(row, '| storage | permissions | |'), manifest),
    /Explain why storage/,
  );
});
