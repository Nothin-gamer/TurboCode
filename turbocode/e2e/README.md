# TurboCode E2E Tests

End-to-end tests for the TurboCode CLI binary. Tests verify that the compiled binary works correctly by interacting with it via tmux.

## Architecture

Two testing approaches are supported:

### 1. Direct tmux tests (fast, deterministic)

Use the `TurboCodeSession` class to start the binary in tmux, send commands, capture output, and assert directly.

```typescript
import { describe, test, expect, afterEach } from 'bun:test'
import { TurboCodeSession, requireTurboCodeBinary } from '../utils'

describe('My Feature', () => {
  let session: TurboCodeSession | null = null

  afterEach(async () => {
    if (session) await session.stop()
    session = null
  })

  test('works correctly', async () => {
    const binary = requireTurboCodeBinary()
    session = await TurboCodeSession.start(binary)

    await session.send('/help')
    const output = await session.capture(2)

    expect(output).toContain('Shortcuts')
  }, 60_000)
})
```

### 2. SDK agent-driven tests (AI-powered verification)

Use the TurboCode SDK to run a testing agent that interacts with TurboCode via custom tmux tools. The agent reasons about the CLI output and verifies complex behaviors.

```typescript
import { describe, test, expect, afterEach } from 'bun:test'
import { TurboCodeClient } from '@turbocode/sdk'
import { turbocodeTesterAgent } from '../agent/turbocode-tester'
import { createTurboCodeTmuxTools, requireTurboCodeBinary } from '../utils'

describe('Agent Test', () => {
  let cleanup: (() => Promise<void>) | null = null

  afterEach(async () => {
    if (cleanup) await cleanup()
    cleanup = null
  })

  test('verifies startup', async () => {
    const apiKey = process.env.TURBOCODE_API_KEY
    if (!apiKey) return // Skip if no API key

    const binary = requireTurboCodeBinary()
    const tmuxTools = createTurboCodeTmuxTools(binary)
    cleanup = tmuxTools.cleanup

    const client = new TurboCodeClient({ apiKey })
    const result = await client.run({
      agent: turbocodeTesterAgent.id,
      prompt: 'Start TurboCode and verify the branding is correct.',
      agentDefinitions: [turbocodeTesterAgent],
      customToolDefinitions: tmuxTools.tools,
      handleEvent: () => {},
    })

    expect(result.output.type).not.toBe('error')
  }, 180_000)
})
```

### 3. Live smoke against production

`tests/live-turn.e2e.test.ts` is the one file here that talks to the real backend:
it navigates the landing picker to DeepSeek V4.1 Flash, starts a session, sends a
prompt, waits for the answer, then runs `/end-session` and checks the backend shows
no open session. It skips unless `TURBOCODE_SMOKE_API_KEY` (or
`TURBOCODE_API_KEY`) is set, and needs a binary built with the production public
env. It is not in `turbocode-e2e.yml` — `.github/workflows/prod-smoke.yml`
runs it on a schedule and before each release.

```bash
NEXT_PUBLIC_CB_ENVIRONMENT=prod NEXT_PUBLIC_TURBOCODE_APP_URL=https://www.turbocode.com \
NEXT_PUBLIC_TURBOCODE_APP_URL=https://turbocode.com NEXT_PUBLIC_SUPPORT_EMAIL=support@turbocode.com \
NEXT_PUBLIC_POSTHOG_API_KEY=test NEXT_PUBLIC_POSTHOG_HOST_URL=http://127.0.0.1:9 \
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=test NEXT_PUBLIC_STRIPE_CUSTOMER_PORTAL=http://127.0.0.1:9 \
NEXT_PUBLIC_WEB_PORT=3000 bun turbocode/cli/build.ts 0.0.0-smoke
TURBOCODE_API_KEY=<your token> bun test turbocode/e2e/tests/live-turn.e2e.test.ts --timeout=300000
```

The CLI runs with its own `TURBOCODE_CONFIG_DIR`, so your real profile is untouched.

## Prerequisites

- **tmux** must be installed: `brew install tmux` (macOS) or `sudo apt-get install tmux` (Ubuntu)
- **TurboCode binary** must be built: `bun turbocode/cli/build.ts 0.0.0-dev`
- **SDK built** (for agent tests): `cd sdk && bun run build`
- **TURBOCODE_API_KEY** (for agent tests only): Set this environment variable

## Running Tests

### Build the binary first

```bash
bun turbocode/cli/build.ts 0.0.0-dev
```

### Run all tests

```bash
bun test turbocode/e2e/tests/
```

### Run a specific test

```bash
bun test turbocode/e2e/tests/version.e2e.test.ts
bun test turbocode/e2e/tests/startup.e2e.test.ts
bun test turbocode/e2e/tests/help-command.e2e.test.ts
bun test turbocode/e2e/tests/agent-startup.e2e.test.ts
```

### Use a custom binary path

```bash
TURBOCODE_BINARY=/path/to/turbocode bun test turbocode/e2e/tests/
```

## Adding New Tests

1. Create a new file in `turbocode/e2e/tests/` with the naming convention `<feature>.e2e.test.ts`
2. Add an `e2e - <name>` step to the `build-and-e2e-turbocode` job in
   `.github/workflows/turbocode-e2e.yml`, with the same `if:` as its siblings so it
   still runs when another suite fails. Keep it off the network: that job has no
   credentials, so anything that needs a real backend belongs in `prod-smoke.yml`.

## CI Workflow

The `.github/workflows/turbocode-e2e.yml` workflow:

1. **Builds** the TurboCode binary once (linux-x64) and smoke-boots it
2. **Runs each suite as its own step** in that same job, against that binary
3. **Uploads tmux session logs** on failure for debugging
4. **Builds and smoke-boots on Windows** in a separate job (no tmux there)

Triggers: pull requests to `main`, `great-db-merge-v2`, `great-db-merge-v3`, or
`agentic-ads-revamp`; pushes to `main`; manual `workflow_dispatch`; and
`workflow_call` from `turbocode-release.yml` before each release.

## Utilities Reference

### `TurboCodeSession`

| Method | Description |
|--------|-------------|
| `TurboCodeSession.start(binaryPath)` | Start binary in tmux, returns session |
| `session.send(text)` | Send text input (presses Enter) |
| `session.sendKey(key)` | Send special key (e.g. `'C-c'`, `'Escape'`) |
| `session.capture(waitSec?)` | Capture terminal output |
| `session.captureLabeled(label, waitSec?)` | Capture and save to session logs |
| `session.waitForText(pattern, timeoutMs?)` | Poll until text appears |
| `session.stop()` | Stop session and clean up |

### `createTurboCodeTmuxTools(binaryPath)`

Creates SDK custom tools for agent-driven testing:
- `start_turbocode` - Launch the CLI
- `send_to_turbocode` - Send text input
- `capture_turbocode_output` - Capture terminal output
- `stop_turbocode` - Stop and clean up

### Helper functions

| Function | Description |
|----------|-------------|
| `requireTurboCodeBinary()` | Get binary path, throws if not found |
| `getTurboCodeBinaryPath()` | Get binary path (may not exist) |
