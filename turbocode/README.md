# TurboCode

**The free coding agent.** No subscription. No configuration. Start in seconds.

An AI coding agent that runs in your terminal — describe what you want, and TurboCode edits your code.

## Install

```bash
npm install -g turbocode
```

## Usage

```bash
cd ~/my-project
turbocode
```

## Project Structure

```
turbocode/
├── cli/       # CLI build & npm release files
├── e2e/       # End-to-end tests
├── plunk/     # Plunk email tooling
└── web/       # TurboCode website
```

## Building from Source

```bash
# From the repo root
bun turbocode/cli/build.ts 1.0.0
```

---

For everything else — what TurboCode does, how it works, FAQ, and how it relates to TurboCode — see the [repo root README](../README.md). We keep that one up to date as the single source of truth.

## License

MIT
