import { cp, mkdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { projectRoot } from './browser-environment.mjs';

// Copy the official skills and their references from the locked packages.
// Refresh on every setup so descriptions and tools always use the same version.
const packages = {
  'modern-web-guidance': ['modern-web-guidance', 'chrome-extensions'],
  'chrome-devtools-mcp': ['chrome-devtools', 'chrome-devtools-cli'],
};
const destination = path.join(projectRoot, '.agents', 'skills');
await mkdir(destination, { recursive: true });
for (const [packageName, skills] of Object.entries(packages)) {
  const source = path.join(projectRoot, 'node_modules', packageName);
  const metadata = JSON.parse(await readFile(path.join(source, 'package.json'), 'utf8'));
  for (const name of skills) {
    const skill = path.join(source, 'skills', name);
    await readFile(path.join(skill, 'SKILL.md'), 'utf8');
    await rm(path.join(destination, name), { recursive: true, force: true });
    await cp(skill, path.join(destination, name), { recursive: true });
    console.log(`Installed ${name} from ${packageName}@${metadata.version} into .agents/skills/.`);
  }
}
