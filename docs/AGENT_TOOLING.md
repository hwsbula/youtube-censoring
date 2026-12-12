# Agent tooling and browser setup

The reusable setup installs the browser, Google's guidance skills, and Chrome DevTools MCP from the committed npm lockfile. The extension itself has no new runtime dependency or permission.

## Prepare or restore the environment

Run from the repository root with Node.js 24 or 26 and npm 11 or later:

```bash
bash scripts/codex-setup.sh
```

Setup runs `npm ci`, installs matching skills, registers the MCP server when the Codex CLI is available, installs the browser, and runs all source, Playwright, and MCP checks. Registration writes Codex's user configuration; setup needs permission to write that configuration. It does not overwrite an existing different `chrome-devtools` server. For another checkout, use `CODEX_DEVTOOLS_SERVER_NAME=chrome-devtools-other bash scripts/codex-setup.sh`, or register it separately with `npm run devtools:register -- chrome-devtools-other`.

The source scripts are the persistent setup recipe. Enter this command in a reusable Cloud environment's Install script. Saving changes to this checkout does not publish a new Cloud environment version; use the environment's Promote or Publish action when offered. Verify a new task from that saved version before treating it as verified for future tasks.

For an already prepared checkout, `bash scripts/codex-maintenance.sh` checks installed dependencies, refreshes matching skills, and repeats the verification gates without downloading or updating packages.

## One browser path for installation and execution

`scripts/browser-environment.mjs` makes the selection shared by browser installation, E2E tests, and the MCP launcher:

1. Honor an explicit `PLAYWRIGHT_BROWSERS_PATH`, including Playwright's `0` setting.
2. Reuse `.cache/ms-playwright` in the checkout's parent workspace if it already exists.
3. Otherwise use `.cache/ms-playwright` inside this checkout.

This checkout uses its prepared local cache. The path is selected for every child process before Playwright loads; it does not depend on an export from a previous shell. npm downloads also use a writable project cache through `.npmrc`.

```bash
npm run browser:install
npm run test:e2e
```

Use these wrapper commands instead of a bare `npx playwright` command that could select another cache. An explicit `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` also overrides the browser executable for tests and DevTools. The prepared Playwright browser here identifies as Google Chrome for Testing, which DevTools supports. Arbitrary Chromium builds are not guaranteed to work with DevTools.

For Linux dependencies, prepare the image with the browser's required OS packages. `node scripts/run-playwright.mjs install --with-deps chromium` is available in CI/local environments that permit Playwright's package installer. Managed Cloud package installations must follow that environment's approved package-helper workflow.

## Google's guidance skills

`npm run skills:install` copies the official skill directories, including their reference files, from the locked packages into `.agents/skills/`:

| Skill                 | Package               |
| --------------------- | --------------------- |
| `chrome-extensions`   | `modern-web-guidance` |
| `modern-web-guidance` | `modern-web-guidance` |
| `chrome-devtools`     | `chrome-devtools-mcp` |
| `chrome-devtools-cli` | `chrome-devtools-mcp` |

These generated copies are ignored by Git, Prettier, and ESLint. Setup recreates them on a new checkout. Start a new agent session if the client does not refresh its skill catalog during an existing chat; `AGENTS.md` also points directly to the installed skills.

Use the locked local guidance CLI:

```bash
npm run guidance -- search "responsive layout"
npm run guidance -- retrieve "responsive-design"
```

Search and guide retrieval use the packaged local corpus. The wrapper disables guidance telemetry. Its search was verified in this environment. The guidance supplements the explicit Chrome 120+ product baseline and the project's permission policy. Check conflicting API claims against official Chrome documentation before changing working code or adding permissions.

Updates are deliberate: update the development packages and lockfile together, run `npm run skills:install`, and rerun `npm run verify`. Routine builds and maintenance do not fetch `@latest` or silently change skill versions.

## Chrome DevTools MCP

Register this checkout with Codex:

```bash
npm run devtools:register
codex mcp list
```

The server command is `node` with the absolute path to `scripts/chrome-devtools-mcp.mjs`; npm's status messages never enter the MCP protocol stream. The launcher locates its own project root, so callers can start it from any directory. Restart the Codex client or reload its MCP connections to expose the newly registered native tools in a chat. Registration in the Cloud machine's CLI does not prove that every desktop client forwards those remote servers; if it does not, configure the client to run the same launcher on this machine. The SDK verification runs independently of chat tool discovery.

The default launcher enables extension tools and inspection of extension surfaces, uses the installed Chrome for Testing in an isolated headless profile, and restricts file tools to this checkout and the OS temporary directory. Temporary Chrome configuration is cleaned up when the server closes. Usage statistics, update polling, and CrUX requests are disabled. No signed-in personal profile is connected by default.

For a task that explicitly needs an existing signed-in Chrome profile or built-in AI APIs, the launcher accepts the documented connection options, for example:

```bash
node scripts/chrome-devtools-mcp.mjs --autoConnect
node scripts/chrome-devtools-mcp.mjs --browserUrl=http://127.0.0.1:9222
```

These modes omit the isolated-browser launch options. `--autoConnect` requires Chrome 144+, remote debugging enabled at `chrome://inspect/#remote-debugging`, and Chrome's session approval. Connect to the browser on the same machine as the server. Headless tests do not establish built-in AI hardware/model availability or a successful account sign-in.

### Verify the actual server

```bash
npm run test:devtools
```

This SDK-based check negotiates MCP and verifies the extension tools, installs the actual `dist/` manifest, lists and reloads the extension, opens its popup page, evaluates inside its service worker, and uninstalls it afterward. A local fixture verifies the extension cannot communicate with unrelated pages before or after the native toolbar action. The test uses an isolated profile and fixture data.

Chrome's sandbox stays enabled. This machine's restricted command sandbox blocks Chrome's browser namespaces, so the MCP browser gate must run in an approved execution context outside that command sandbox. It passed in that context. A raw `Target closed` launch error in the restricted context is not a successful check; do not add `--no-sandbox`, suppress the test, or weaken the release command. Playwright retains its existing configured browser mode.

On GitHub's Ubuntu runner, Playwright and MCP use the preinstalled `/opt/google/chrome/chrome` under the runner's Chrome AppArmor profile. This retains the runner's existing AppArmor and Chrome sandbox policies. See [Puppeteer's Ubuntu sandbox guidance](https://pptr.dev/troubleshooting#issues-with-apparmor-on-ubuntu).

The toolbar action is exercised through MCP. The Playwright suite checks the popup controls in an extension tab. See [live verification](RELEASE.md) for remaining acceptance checks.

## Store record and release checks

Maintain root [CHROMEWEBSTORE.md](../CHROMEWEBSTORE.md) on every new extension and relevant revision. The build checks name, short description, version, Chrome minimum, and exactly one substantive justification per required/optional API or host permission. Unknown publisher details remain pending; passing the build does not certify publication readiness.

`npm run verify` includes source checks, unit/tooling tests, Playwright scenarios, and the actual MCP verification. `npm run release` requires these gates before generating the extension-only ZIP. CI uses the same wrappers and MCP check. Agent skills, tooling packages, Chrome profiles, and store metadata are outside `dist/` and the extension ZIP.

References: [Chrome's build-with-agents guide](https://developer.chrome.com/docs/extensions/ai/build-with-ai), [Modern Web Guidance](https://developer.chrome.com/docs/modern-web-guidance/get-started), [Chrome DevTools MCP](https://github.com/ChromeDevTools/chrome-devtools-mcp), and [Codex MCP configuration](https://learn.chatgpt.com/docs/extend/mcp?surface=cli).
