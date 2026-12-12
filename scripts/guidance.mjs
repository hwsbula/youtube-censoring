import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { projectRoot } from './browser-environment.mjs';

const result = spawnSync(
  process.execPath,
  [
    path.join(
      projectRoot,
      'node_modules/modern-web-guidance/skills/modern-web-guidance/modern-web.mjs',
    ),
    ...process.argv.slice(2),
  ],
  {
    cwd: projectRoot,
    env: { ...process.env, DISABLE_TELEMETRY: '1' },
    stdio: 'inherit',
  },
);
if (result.error) throw result.error;
process.exit(result.status ?? 1);
