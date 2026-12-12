import { existsSync } from 'node:fs';
import path from 'node:path';

export const projectRoot = path.resolve(import.meta.dirname, '..');

// Reuse a prepared workspace cache; otherwise keep downloads inside the project.
// Installation and execution must select the same path before loading Playwright.
export function browserEnvironment(environment = process.env, root = projectRoot) {
  const sharedCache = path.resolve(root, '..', '.cache', 'ms-playwright');
  return {
    ...environment,
    PLAYWRIGHT_BROWSERS_PATH:
      environment.PLAYWRIGHT_BROWSERS_PATH ??
      (existsSync(sharedCache) ? sharedCache : path.join(root, '.cache', 'ms-playwright')),
  };
}
