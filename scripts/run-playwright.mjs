import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { browserEnvironment, projectRoot } from './browser-environment.mjs';

const result = spawnSync(
  process.execPath,
  [
    path.join(projectRoot, 'node_modules', '@playwright', 'test', 'cli.js'),
    ...process.argv.slice(2),
  ],
  { cwd: projectRoot, env: browserEnvironment(), stdio: 'inherit' },
);
if (result.error) throw result.error;
process.exit(result.status ?? 1);
