# Building and releasing

## Build

```bash
cd desktop
bun install
bun run dist        # bundles, packages nsis + portable, writes release/
bun run checksums   # writes release/SHA256SUMS.txt
```

`bun run dist` runs the bundler first, so `dist/` always matches the code in the
tree. Installed with `bun install` once, `electron-builder` needs no network
after that unless it has to fetch an Electron version it has not cached.

## Artifacts

| File | What it is |
| --- | --- |
| `TurboCode-<version>-Setup.exe` | Installer: per-user, no admin prompt, pick the folder, desktop shortcut |
| `TurboCode-<version>-Portable.exe` | Unpacks to a temporary folder and runs; nothing is installed |
| `SHA256SUMS.txt` | One SHA-256 line per artifact |

Verify a download before running it:

```powershell
Get-FileHash .\TurboCode-1.0.1-Setup.exe -Algorithm SHA256
```

Compare against the matching line in `SHA256SUMS.txt`.

## The SmartScreen warning

The installers are not signed. Windows shows "Windows protected your PC" on
first run of an unknown publisher's installer:

1. **More info**
2. **Run anyway**

Reputation builds up per publisher signature, not per app: signing is the only
way to remove the warning. That needs a code-signing certificate, which is a
purchase, not a code change.

## What a build must pass

```bash
cd desktop
bun test harness            # harness, workspace, terminal, MCP, errors
bun scripts/build.ts
./node_modules/.bin/electron . --smoke-test
```

The smoke test exits non-zero unless the window came up with the preload bridge
live, the interface drew, all renderer scripts loaded, and the parser initialised
from the wasm file beside the executable. Run the packaged build once too:

```bash
./release/win-unpacked/TurboCode.exe --smoke-test
```

The packaged run is the one that catches a missing file: the development run can
find dependencies in `node_modules` that an installed copy does not have.

## Requirements

- Windows 10 or later, x64.
- 64 MB free disk for the app, plus room for conversations.
- A provider: a local server on this computer, or a key for a hosted endpoint.

## Updates

There is no auto-update channel. The app makes exactly one kind of network
request — the model request for a turn — and adding a background update check
would break that rule. New versions are installed over the old one; connections
and conversations in `%APPDATA%\TurboCode` are kept.
