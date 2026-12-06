# TurboCode

**The largest free AI coding agent, used by over a million developers.** Free unlimited usage of powerful coding models funded by ads — no subscription, no credit card, no API key. Start in seconds.

An AI coding agent that runs in your terminal, on [Desktop](https://turbocode.com) (macOS, Windows, Linux), in your [browser](https://turbocode.com/app), and on [iOS and Android](https://turbocode.com/mobile) — describe what you want, and TurboCode edits your code, runs commands, and tests changes.

## Install

```bash
npm install -g turbocode
```

## Usage

```bash
cd ~/my-project
turbocode
```

### Older Intel Macs (without AVX2)

The npm launcher automatically switches to the `darwin-x64-baseline` build if
the standard Intel binary exits with an illegal-instruction error (`SIGILL`).
To select that build before the first launch:

```bash
TURBOCODE_BINARY_TARGET=darwin-x64-baseline turbocode
```

For manual installation, download `turbocode-darwin-x64-baseline.tar.gz` from the
[TurboCode CLI releases](https://github.com/TurboCode/turbocode-community/releases?q=turbocode-v)
and keep the extracted `turbocode` binary and `tree-sitter.wasm` together.

## Why TurboCode?

**Free unlimited usage of frontier-level models** — TurboCode's default free model, DeepSeek V4.1 Flash, performs at Claude Opus 5 level on benchmarks (74.2 vs 74.0 on DeepSWE v1.1). The regular CLI picker also includes DeepSeek V4.1 Flash Fast, DeepSeek V4.1 Flash Efficient, Solar Pro 4, Solar Mini 4.5, Beam 1.0, Nemotron 3.5 Lightning, and Glyph Cluster for free, plus optional paid-plan models (GPT-6 Luna on newer accounts, Muse Spark 1.3, Muse Ember, Claude Haiku 5.5 · 100k context, and GPT-6.1 Terra).

**Fast** — 5–10× speed up. 3–5× tokens per second compared to Claude, plus context gathering in seconds.

**Loaded** — 9 specialized subagents including codebase file-picking, code review, web research, and browser testing.

## FAQ

**How can it be free?** TurboCode is supported by ads. Advertisers pay for the models so developers get free unlimited usage with no credit card, subscription, API key, or monthly cap.

**What models do you use?** The regular picker includes DeepSeek V4.1 Flash Fast, DeepSeek V4.1 Flash, DeepSeek V4.1 Flash Efficient, Solar Pro 4, Solar Mini 4.5, Beam 1.0, Nemotron 3.5 Lightning, and Glyph Cluster for free. DeepSeek V4.1 Flash Fast is the default at full access; at limited access the default is DeepSeek V4.1 Flash Efficient (or DeepSeek V4.1 Flash with an optional paid plan). Optional paid plans unlock Muse Spark 1.3, Muse Ember, Claude Haiku 5.5 · 100k context, GPT-6.1 Terra, and (on newer accounts) GPT-6 Luna. Run `/model` in the CLI to see the current picker. Models may serve from a quantized (`Q8_0`) build.

**Which countries is TurboCode available in?** All countries. TurboCode works worldwide in full or limited mode depending on where you are and whether you use a VPN. See [turbocode.com](https://turbocode.com) for details.

**What is limited mode?** Limited mode lets you use TurboCode for free outside full-access countries or while using a VPN. Without a plan it opens DeepSeek V4.1 Flash Fast, DeepSeek V4.1 Flash, DeepSeek V4.1 Flash Efficient, Solar Pro 4, Solar Mini 4.5, Beam 1.0, Nemotron 3.5 Lightning, and Glyph Cluster, with no card or API key required. Optional paid plans unlock additional models.

<!-- BEGIN GENERATED TURBOCODE DATA USE -->

**Is my data used to train AI?** Some models and features collect limited data for advertising, AI training, and sharing or selling with third parties.

**How is my data used and stored?** TurboCode uses your messages, agent traces, and files to run the service and respond to your requests. We may analyze this data, and how you use the app, to personalize ads and train ad models. We do not give separately uploaded files, project files, or connected repositories to advertising providers. Restricted partners may evaluate repositories you connect to TurboCode Cloud, but cannot otherwise use, broadly share, or train on them. See the Privacy Policy for details.

**Does TurboCode read files outside my project?** No, with a few exceptions, such as files an agent reads in the conversation, files you share, and settings like your agent instructions and skills. See the Privacy Policy for details.

See the [Privacy Policy](https://turbocode.com/privacy-policy) for complete details.

<!-- END GENERATED TURBOCODE DATA USE -->

## Links

- [Website](https://turbocode.com)
- [Trust & safety](https://turbocode.com/trust)
- [Documentation](https://turbocode.com/docs)
- [GitHub](https://github.com/TurboCode/turbocode)

> Built on the [TurboCode](https://turbocode.com) platform.
