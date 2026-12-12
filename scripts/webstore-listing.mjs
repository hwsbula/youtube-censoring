import assert from 'node:assert/strict';

export function validateWebStoreListing(markdown, manifest) {
  for (const [label, expected] of [
    ['Extension Name', manifest.name],
    ['Short Description', manifest.description],
    ['Version', manifest.version],
    ['Minimum Chrome Version', manifest.minimum_chrome_version],
  ]) {
    const actual = markdown.match(new RegExp(`^\\*\\*${label}:\\*\\* (.+)$`, 'm'))?.[1]?.trim();
    assert.equal(actual, expected, `Update CHROMEWEBSTORE.md: ${label} differs from the manifest.`);
  }

  const section = markdown.split('## Permissions Justification\n')[1]?.split('\n## ')[0];
  assert.ok(section, 'CHROMEWEBSTORE.md needs a Permissions Justification section.');
  const documented = [];
  for (const line of section.split('\n')) {
    if (!line.startsWith('|')) continue;
    const [, permission, type, justification] = line.split('|').map((cell) => cell.trim());
    if (permission === 'Permission' || /^-+$/.test(permission)) continue;
    assert.ok(
      justification?.length >= 30,
      `Explain why ${permission} is needed in CHROMEWEBSTORE.md.`,
    );
    documented.push(`${type}:${permission}`);
  }
  const declared = [
    'permissions',
    'optional_permissions',
    'host_permissions',
    'optional_host_permissions',
  ].flatMap((type) => (manifest[type] ?? []).map((permission) => `${type}:${permission}`));
  assert.deepEqual(
    documented.sort(),
    declared.sort(),
    'CHROMEWEBSTORE.md must justify every manifest permission exactly once, including optional/host access.',
  );
}
