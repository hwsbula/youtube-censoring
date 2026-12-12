import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { browserEnvironment, projectRoot } from './browser-environment.mjs';

const environment = browserEnvironment();
process.env.PLAYWRIGHT_BROWSERS_PATH = environment.PLAYWRIGHT_BROWSERS_PATH;
const extra = process.argv.slice(2);
const connecting = extra.some((argument) =>
  /^--(?:auto-?connect|autoConnect|browser-?url|browserUrl|ws-?endpoint|wsEndpoint)(?:=|$)/.test(
    argument,
  ),
);
const args = [
  '--categoryExtensions',
  '--experimentalIncludeAllPages',
  '--no-usage-statistics',
  '--no-performance-crux',
  `--workspace=${projectRoot}`,
  `--workspace=${tmpdir()}`,
];
if (!connecting) {
  const { chromium } = await import('@playwright/test');
  const executable = environment.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ?? chromium.executablePath();
  if (!existsSync(executable)) {
    throw new Error(`Browser missing at ${executable}. Run npm run browser:install first.`);
  }
  args.push('--headless', '--isolated', `--executablePath=${executable}`);
}

const configDirectory = connecting
  ? undefined
  : await mkdtemp(path.join(tmpdir(), 'extension-devtools-config-'));
const child = spawn(
  process.execPath,
  [
    path.join(
      projectRoot,
      'node_modules/chrome-devtools-mcp/out/Default/gen/src/bin/chrome-devtools-mcp.js',
    ),
    ...args,
    ...extra,
  ],
  {
    cwd: projectRoot,
    env: {
      ...environment,
      ...(configDirectory ? { XDG_CONFIG_HOME: configDirectory } : {}),
      CHROME_DEVTOOLS_MCP_NO_CONFIG_DISCOVERY: '1',
      CHROME_DEVTOOLS_MCP_NO_UPDATE_CHECKS: '1',
    },
    stdio: 'inherit',
  },
);
const signals = ['SIGINT', 'SIGTERM'];
const forwardSignal = (signal) => child.kill(signal);
for (const signal of signals) process.on(signal, forwardSignal);
try {
  process.exitCode = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code) => resolve(code ?? 1));
  });
} finally {
  for (const signal of signals) process.off(signal, forwardSignal);
  if (configDirectory) await rm(configDirectory, { recursive: true, force: true });
}
