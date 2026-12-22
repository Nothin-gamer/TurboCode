# CONTEXT

Working memory for the TurboCode Desktop build. Every milestone, finding, decision and
trap lives here so work can resume in any session without re-deriving the repo.

Update this file at the end of every milestone. Record what was *verified*, not what was
assumed.

---

## 1. Non-negotiable rules

These come from the account owner and override convenience:

1. **No attribution anywhere in committed content.** No co-author trailers, no
   "written with" footers, no tool names in commit messages, file contents, docs, release
   notes or code comments. Commit messages describe the change and nothing else.
2. **Single contributor.** Only the owner's GitHub account appears as an author.
3. **Never force-push `main`** (repo convention, `AGENTS.md`), except by explicit owner
   instruction; the owner asked on 2026-12-22 to rewrite history and force-push `main` for
   the contributor and naming cleanup.
4. **Product shape:** bring-your-own-API-key. No wallet, no hours, no credits, no
   subscription, no account requirement for inference.
5. **Same harness, same behaviour.** The agent runtime is reused, never reimplemented.

**One documented exception to rule 1:** `LICENSE` and `NOTICE` carry the upstream origin's
copyright and attribution, which the Apache-2.0 license requires to be retained in
redistributed derivative works (§4(c)). These two files stay exactly as they are. Do not
"scrub" them, do not delete them, do not rename the copyright holder. See §8.1.

---

## 2. Product definition

**TurboCode Desktop** — a Windows desktop coding agent where the user supplies their own
model provider key (or a local model endpoint) and works without an account.

What it is:

- The existing TurboCode agent harness, running entirely on the user's machine.
- A chat interface with streaming replies, tool-call cards, inline diffs, a file tree and a
  terminal view.
- A provider setting screen: provider, endpoint, key, model, context window, output cap.

What it is not:

- No sign-in, no session tokens, no hosted run ledger, no credit metering.
- No telemetry sent anywhere.
- No backend service to deploy or pay for.

Target: Windows first. Providers: OpenAI, Anthropic, OpenRouter, and any OpenAI-compatible
endpoint including Ollama / LM Studio for local models.

---

## 3. M0 — Recon (STATUS: COMPLETE)

Performed against the working tree on 2026-12-06. Everything below was read from source.

### 3.1 The harness is fully client-side ✅

This was the biggest open question — whether the agent loop lives in this repo or only on a
remote host. It lives here.

| Concern | Location |
| --- | --- |
| Agent loop / step driver | `packages/agent-runtime/src/run-agent-step.ts` (2,928 lines) |
| Streamed model call | `packages/agent-runtime/src/prompt-agent-stream.ts` |
| Tool-call stream parsing | `packages/agent-runtime/src/tool-stream-parser.ts`, `src/tools/tool-input-stream.ts` |
| Tool execution | `packages/agent-runtime/src/tools/tool-executor.ts`, `src/tools/handlers/` |
| Context compaction | `compaction.ts`, `compact-history.ts`, `compaction-working-set.ts`, `compaction-followup.ts`, `conversation-summary.ts` |
| MCP support | `packages/agent-runtime/src/mcp.ts`, `mcp-constants.ts` |
| Turn review / self-check | `packages/agent-runtime/src/turn-review.ts` |
| Provider clients | provider client modules under `packages/agent-runtime/src/` |
| Public entry point | `sdk/src/run.ts` → `run()` at line 685 (file is 1,975 lines) |

Consequence: "same harness" is achievable by **importing**, not rewriting. This is the
single most important finding and it removes the largest risk from the project.

### 3.2 BYOK is already implemented — and already auth-free ✅

The upstream repo already ships a complete bring-your-own-key subsystem. M1's original
"build a provider layer" task is **mostly done**.

- `sdk/src/byok.ts` (1,364 lines) — `ByokConnectionStore`: `create`, `addModel`, `list`,
  `update`, `remove`, `resolve`, `validate`. Zod-validated, revision-pinned, strict.
- Providers supported today: `openrouter`, `openai-compatible`, and `chatgpt`
  (plan sign-in rather than a key).
- `sdk/src/impl/byok-request.ts` — request shaping per dialect
  (`openrouter` / `anthropic` / `openai`), reasoning-effort mapping.
- `sdk/src/chatgpt.ts`, `sdk/src/impl/chatgpt-responses.ts` — plan sign-in flow.
- `common/src/constants/reasoning-effort.ts` — `byokReasoningEfforts`.
- `common/src/constants/byok.ts` — `BYOK_OPENROUTER_HEADER` (`x-openrouter-api-key`),
  `BYOK_LOCAL_USER_ID = 'byok-local'`, `BYOK_RUN_ID_PREFIX = 'byok-'`.
- Existing test coverage: `byok-provider-compatibility.test.ts`, `byok-lock.test.ts`,
  `byok-reasoning-effort.test.ts`, `byok-run.test.ts`, `byok-compaction.test.ts`,
  plus six CLI command tests under `cli/src/commands/__tests__/byok-*.test.ts`.

**The decisive part** — `sdk/src/run.ts` (~line 1259) documents it directly:

> BYOK is intentionally auth-free: no identity, run ledger, token-count, analytics, or
> helper request is necessary for inference.

and `sdk/src/impl/agent-runtime.ts` (~lines 100–179) swaps every backend dependency when
`byok` is true:

| Runtime concern | BYOK behaviour |
| --- | --- |
| `getUserInfoFromApiKey` | returns `{ id: 'byok-local' }` |
| `fetchAgentFromDatabase` | returns `null` — never fetches remote agent definitions |
| `startAgentRun` / `addAgentStep` / `finishAgentRun` | local UUIDs / no-op |
| `consumeCreditsWithFallback` | succeeds, charges nothing |
| `trackEvent` | no-op |
| `promptAiSdk*` | routed to the user's own provider |
| `databaseAgentCache` | per-process `Map` |

Consequence: **there is no billing or account code to strip.** The hosted paths simply are
not taken. The desktop app is a host for an already-decentralised code path.

### 3.3 Keys are already OS-protected, and the store is injectable ✅

- `sdk/src/byok.ts`: `BYOK_SECRET_SERVICE = 'com.turbocode.byok.v1'`.
- `createBunByokConnectionStore({ directory, environment, secretStore, fetch })` — line 1329.
  - Default secret store uses the runtime's native secrets API.
  - **`secretStore` is an injectable `ByokSecretStore`** (`get` / `set` / `delete`).
- Metadata (`connections.json`-style) is written with `node:fs` to a directory, with a
  cross-process lock file (`connections.lock`, PID-based, 5s timeout, crash recovery via
  `impl/byok-lock.ts`).
- Keys are never returned from `list()`; only `resolve()` yields an in-memory `apiKey`, and
  the resolver makes it non-enumerable.

Consequence: Electron supplies one adapter object (`safeStorage`-backed) and passes it in.
**No SDK fork, no patch to `byok.ts`.** The metadata layer is already plain Node and works
unchanged in the Electron main process.

### 3.4 The harness is Node-compatible ✅

Electron's main process is Node, not Bun, so this mattered. Non-test source that touches
Bun-specific APIs:

- `packages/agent-runtime/src` — **none** (one hit, inside a test).
- `common/src` — only `setup-import/mcp-secrets.ts`, where the native vault is a *default
  parameter* (`vault: Vault = ...`), i.e. overridable.
- `sdk/src` — **none** in source (hits are all tests).

Consequence: the harness runs in the Electron main process directly. **No Bun sidecar, no
extra process, no IPC to a runtime daemon.** The two native-secret defaults must be
overridden, which they are designed to allow.

### 3.5 There is no web UI to reuse ❌

Workspaces in the root `package.json`: `agents`, `cli`, `common`, `evals`, `turbocode`,
`packages/agent-runtime`, `packages/code-map`, `packages/llm-providers`, `scripts/tmux`,
`sdk`.

No renderer, no web app, no DOM UI package. The only UI is `cli/`, a React-via-OpenTUI
terminal interface — different renderer, so its components do not transfer to a DOM tree.

Consequence: the renderer is **new code**. This is the largest remaining work item.
Confirmed with the owner: build an equivalent interface (same layout and interactions), not
a pixel copy.

### 3.6 Current desktop state

`desktop/` holds a placeholder shell:

- `main.cjs` — loads `https://turbocode.com/app` in a `BrowserWindow`; offline fallback page;
  `--smoke-test` flag; single-instance lock; external-link handler.
- `before-build.cjs` — returns `false` so the packer skips collecting root `node_modules`
  (this fixed a hang caused by packing monorepo root deps).
- `package.json` — Electron + `electron-builder`, targets `nsis` and `portable`,
  `extraResources` icon, `build:desktop` root script.
- `bun.lock`, `node_modules/`, `release/` (build output, git-ignored).

The domain it points at is parked and does not serve the app, so this shell currently shows
its offline page. It is replaced by a real app in M1–M3, not extended.

---

## 4. Target architecture

```
┌──────────────────────────────────────────────────────────────┐
│ Electron main process (Node)                                 │
│                                                              │
│  sdk/src/run.ts  run({ ... byok connection ... })            │
│    └─ packages/agent-runtime   agent loop, tools, MCP,        │
│       compaction, subagents                                  │
│         └─ user's provider endpoint (OpenAI / Anthropic /     │
│            OpenRouter / local)                               │
│                                                              │
│  ByokConnectionStore                                         │
│    ├─ metadata  → userData dir (JSON + lock file)             │
│    └─ secrets   → safeStorage adapter  (OS keychain)          │
│                                                              │
│  Session store (SQLite) — threads, messages, token usage      │
└───────────────┬──────────────────────────────────────────────┘
                │ typed IPC (contextIsolation on,
                │ nodeIntegration off, sandbox on)
┌───────────────▼──────────────────────────────────────────────┐
│ Renderer (React + Vite)                                      │
│  chat stream · tool-call cards · diffs · file tree ·         │
│  terminal pane · settings · session history                  │
└──────────────────────────────────────────────────────────────┘
```

Invariants:

- **No network egress except to the provider endpoint the user configured.** No telemetry,
  no update ping that identifies the user, no hosted API.
- **The renderer never holds a key.** It receives provider metadata only; keys are entered
  through a main-process call and never read back.
- **All filesystem and shell access happens in main**, mediated by the existing tool
  executor.
- **Tool-call events cross IPC as data**, never as evaluable code.

---

## 5. Milestones

### M0 — Recon ✅ COMPLETE
Deliverable: this file. Findings in §3.

### M1 — Electron host for the real harness (DONE — see §10)
Replace the URL-loading shell with a process that actually runs the agent.

Tasks:
- [ ] Add `sdk` + `packages/agent-runtime` as workspace deps of `desktop/`.
- [ ] Bundle the harness into the Electron main process (esbuild/Bun build step; externals
      for native modules only).
- [ ] Wire `run()` with a resolved BYOK connection; no account, no API key for the host.
- [ ] Build the event bridge: harness callbacks → IPC → renderer, covering text deltas,
      tool-call start/input/result, step boundaries, compaction notices, errors, abort.
- [ ] Session store (SQLite via `better-sqlite3` or `node:sqlite`) for threads, message
      history and local token accounting.
- [ ] Abort/cancel path that kills in-flight provider requests and child processes.

Acceptance: from a terminal harness or a stub renderer, a prompt against a real provider
produces streamed text plus at least one executed tool call (read a file, edit a file), with
the edit visible on disk.

Risk to watch: the harness is large; bundling may pull Node-only or native deps
(`canvas`, `gif-encoder-2` are root deps — must stay out of the main bundle; the existing
`before-build.cjs` normally handles the packing side).

### M2 — Key vault and provider settings
- [x] `safeStorage`-backed `ByokSecretStore` (`get`/`set`/`delete`) in
      `harness/secure-store.ts`, with no plaintext fallback: a vault failure is an error.
- [x] Injected into `createBunByokConnectionStore({ secretStore })` from `harness/connections.ts`.
- [x] Settings IPC: list / create / update / remove / validate. Editing an entry keeps the
      stored key unless a new one is given, and moving an entry to a new endpoint is refused by
      the store unless the credential is supplied again.
- [x] Built-in validation drives the settings *Test* button.
- [x] Model entry is free text. A reachability probe reports when the endpoint does not list
      the saved model id and offers the ids it does list as one-click replacements.
- [x] ChatGPT plan sign-in is not offered: this app only creates key-based entries, so there is
      no sign-in flow to maintain and no token to refresh.

Acceptance: create a connection, restart the app, run without re-entering the key; key
material is absent from the settings/metadata files and from renderer memory.

### M3 — Renderer UI
The largest item. Build in this order so the app is usable early:
- [x] Shell: title bar with the project chip, sidebar with history, composer, message list.
- [x] Streaming message rendering with a small DOM-building markdown renderer and code blocks.
- [x] Tool-call cards: name, target, status dot, collapsible input and result body.
- [x] File edits render as diffs (`renderer/diff.js`): changed lines with two lines of
      boundary context, a `+n −m` count in the header, and the tool's own result kept below the
      diff. Edits are applied by the tool before it returns, so there is no accept/reject step.
      Undo is separate: see the checkpoints bullet below.
- [x] File checkpoints and undo (`harness/checkpoints.ts`): before `write_file`, `str_replace`
      or `apply_patch` runs, the host captures the target path's current bytes while handling the
      `tool_call` event (first capture of a path in a turn wins, so later edits in the same turn
      still restore the turn-start content). When the turn ends only paths whose content changed
      are kept, under `<userData>/checkpoints/<id>/` (metadata plus one backup blob per existing
      file; caps: 5 MB per file, 200 files and 32 MB per turn). A turn also records
      created/deleted files. The sidebar lists this conversation's checkpoints newest first with
      `Undo` for one file and `Undo turn` for all of them; both are disabled while a turn runs.
      A revert is refused when the file's current hash differs from the checkpoint's saved
      post-turn hash (and a whole-turn revert checks every file before writing any), so newer
      changes are never overwritten silently. Side effects of terminal commands are not
      snapshotted, and files over the size cap are skipped.
- [x] File tree + read-only file viewer: `harness/workspace.ts` lists the project (depth and
      entry capped, noise folders skipped) and reads one file at a time after resolving the path
      against the working folder, so `..` cannot escape it. The panel refreshes when a turn ends.
- [x] Terminal pane: `harness/terminal.ts` runs one command at a time in the conversation's
      folder (cmd.exe on Windows, /bin/sh elsewhere), streams stdout and stderr as events, caps
      output at 300 KB and reports the exit code. The pane keeps a command history, stops a
      running command on Ctrl C, and every child is killed when the app quits.
- [x] Session history: list, resume, rename, delete.
- [x] Settings screen for providers, with reachability check and model entry.
- [x] Context window and output cap are editable per connection; reasoning effort is chosen in
      the composer from the provider's own rungs (`byokReasoningEfforts`), remembered per
      connection, and applied to the run with `withByokReasoningEffort`.
- [x] Local usage display: input, output and total tokens accumulate per conversation from
      provider-reported usage only, and reset when the conversation changes. No cost estimate —
      prices change and a wrong number would be worse than none.
- [x] Context meter in the sidebar footer: shows tokens left against the selected connection's
      effective window (`byokModelLimits`: the saved context window or the 32k default), tokens
      used and percent, a fill bar that turns warning color at `compactionAt` (80% of the run's
      compaction budget, sent on `ConnectionView`), and a tooltip naming the compaction start.
      It uses the latest root-agent usage (input + output) during a turn, the final
      `contextTokenCount` returned on `RunTurnResult` at turn end, and `LoadedThread.contextTokens`
      when a saved conversation is opened. No usage yet shows the full window as available.
- [x] Automated renderer checks (`desktop/harness/__tests__/dom.ts`,
      `harness/__tests__/renderer.test.ts`): a self-contained fake DOM loads the real
      `renderer/index.html`, `diff.js`, `markdown.js` and `app.js` in a VM with a fake bridge, so
      no DOM package was added. Coverage: provider settings (open when empty, add, edit with a
      blank key kept, reachability Test, model suggestion chip, close resets the form); tool
      cards and diffs for `write_file`, `str_replace` with a `replacements` array, and plain
      `read_files` (result below the diff, card toggle); direct `renderDiff` counts, boundary
      context, truncation and empty-before creation; history list/open, interrupted card with
      Continue, rename and delete; context meter warning and final value plus the compaction
      card; checkpoints file Undo and Undo turn. The tests caught and fixed three display
      defects: real `str_replace` replacement arrays showed no diff, a tool result overwrote a
      diff card instead of filling its result block, and text received just before `turn-end`
      was lost when the live turn cleared before the animation frame; `renderDiff` also now
      counts an empty old file as zero removed lines.
- [x] Image input in the composer: users can paste a screenshot (Ctrl V in the prompt box),
      drop image files anywhere over the window, or click the attach-image button (`#attach-image`)
      next to Send to pick one or more image files. The button opens the hidden multiple
      `#image-picker` file input (accepting PNG, JPEG, GIF and WebP); its change handler resets
      the picker value so the same file can be chosen again and passes the files to the same
      `addImageFiles` path as paste and drop, so previews, limits, compression and validation
      stay identical. Accepted types are PNG, JPEG, GIF and WebP; a dropped, pasted or picked
      image is read in the renderer as bytes, base64-encoded, and shown as a small thumbnail
      strip above the textarea with a remove button. A drag shows
      a full-window `Drop images to attach` overlay; a drop with only non-image files shows
      `Only PNG, JPEG, GIF and WebP images can be attached.` Pasting plain text is untouched.
      Limits mirror `common/src/constants/images.ts`: source file up to 10 MB, base64 up to
      1 MB per image, up to 5 MB total decoded bytes and at most 10 images per message.
      PNG/JPEG/WebP files over the base64 cap are resized and re-encoded to JPEG with an
      in-renderer canvas (dimensions 1500, 1200, 800, 600; quality 85, 70, 50, 30), the same
      approach the CLI gets from Jimp; GIFs over the cap are refused with a clear sentence.
      Sending passes `images: [{ data, mediaType, name }]` on `RunTurnInput`; an empty prompt
      with images becomes `See attached image(s)`. The sent user bubble shows the image
      thumbnails above its text, and saved conversations render stored image parts the same
      way when reopened. If a send fails before the turn starts, the prompt text and pending
      images are put back in the composer. The host's `harness/images.ts`
      (`normalizeRunImages`, `imageContentParts`) strips an optional `data:` prefix, checks
      media type, base64 shape, per-image and total size and count, maps images to the
      runtime's `{ type: 'image', image, mediaType }` content parts, and passes them to
      `client.run({ content })`; the existing runtime adds the prompt text part and replays
      the images from saved history. `index.html` already allowed `data:` images through its
      CSP `img-src`.

- [x] Provider retry, manual retry and local model scan. `harness/retry.ts` treats 408, 429,
      500, 502, 503, 504, transient network failures and timeouts as retryable; auth, model,
      context, request errors and aborts are final. `host.ts` makes up to two extra attempts
      after 1000 ms and 3000 ms, only when the failed attempt produced no streamed text,
      reasoning, subagent text, tool-input progress or tool call. Each attempt resolves the
      current connection again, and a `retry` event (`attempt`, `maxAttempts`, `message`) drives
      the renderer status `Retrying (attempt/max)…` with the provider reason as its tooltip;
      sourceless error events from a failed attempt are withheld so a successful retry does not
      flash an error card. Final failures set `canRetry` unless a tool ran or the user stopped
      the turn. `host.retryLastTurn` replays the saved prompt and images from the state before
      the failed turn (never the saved error state) against the current connection settings,
      and the saved failure is cleared after success, a new turn, or deleting the conversation.
      The error card shows `Retry last turn`, which calls the bridge without adding another user
      bubble; starting a new turn removes stale retry buttons. Sourced error events show a
      transient `Retrying…` status. Settings has a `Scan local models` button:
      `harness/local-models.ts` probes only fixed loopback URLs — Ollama
      `http://127.0.0.1:11434/v1/models` then `/api/tags`, and LM Studio
      `http://127.0.0.1:1234/v1/models` — with a 900 ms timeout, 100-model cap, and unreachable
      or malformed servers returned as normal results. Model chips fill the provider form
      (`openai-compatible`, server base URL, model, and key `local` if blank). The bridge and
      IPC gained `retryLastTurn`/`harness:retry` and `scanLocalModels`/`models:scan`; `mock.js`
      supplies stand-ins for browser preview.
- [x] Session tools and file refresh: `harness/session-tools.ts` holds pure helpers that read
      saved history without calling a provider. `matchThread` scans the title and visible text
      of user and assistant messages (system notes and tool content are skipped),
      case-insensitive with normalized whitespace, and returns a snippet, match count and first
      matching index. `host.searchThreads` runs it over saved threads, sorts title matches
      first then newest, and limits results to 50 by default (max 100); the sidebar search box
      (`#thread-search-form`, `#thread-search`, `#clear-thread-search`, `#thread-search-results`)
      is debounced and opens a clicked result. `buildThreadExport` writes Markdown (headings,
      tool-call JSON blocks, tool-result blocks, image placeholders without base64) or JSON
      (`version: 1`, title, timestamps, output, messages) with no provider call. A per-thread
      export button calls `threads:export`, which opens the native save dialog, picks JSON for a
      `.json` path and Markdown otherwise, writes the file and returns `{ saved, path?, format? }`.
      `buildBranchState` copies history up to a message boundary: branching from a saved user
      prompt keeps earlier messages and refills the composer with that prompt and its images;
      branching from a finished assistant reply includes that reply. The host rejects a cut that
      ends on an assistant tool-call message and rejects branching while the source thread runs;
      the branch is a new thread titled `Branch: <title>` with token counts, compaction state,
      agent context, subagents, child run ids and output reset, `stepsRemaining` back to 600 and
      a new `traceSessionId`. Empty-history branches still save state so the new thread id opens.
      `files:open-external` validates the path inside the selected folder with
      `resolveWorkspaceFile`, then main calls `shell.openPath`; smoke mode skips the launch.
      `files:watch` starts a recursive `fs.watch` on the open folder with a 200 ms debounce and a
      nested non-recursive fallback, ignoring noise folders (`node_modules`, `.git`, `dist` and
      similar), and emits `files-changed` with the resolved folder; the renderer compares paths
      ignoring slash direction, case and a trailing slash, refreshes the tree, and also refreshes
      on window focus. `mock.js` supplies stand-ins for browser preview.

Acceptance: a full task (read → edit → run a command → explain) is doable without touching
the terminal.

### M4 — Packaging and updates
- [x] `electron-builder` nsis + portable with the existing turbo icon. The packaged exe now
      passes the smoke test, which asserts the preload bridge, the drawn interface, a real
      `tree-sitter` parse and one scripted full turn. In `--smoke-test` mode `desktop/main.ts`
      points Electron `userData`, the host data folder and the workspace at one temporary folder
      (removed before exit), uses an in-memory secret store, adds a fake provider connection,
      scripts two SSE responses (`write_file` for `smoke.txt`, then a final sentence), sets the
      folder in localStorage as the picker would and reloads, submits the prompt through the
      composer, waits for the turn to finish, and checks the transcript tool card, diff, result,
      final text, history entry, checkpoint, context meter text, the file on disk, the saved
      thread/checkpoint and that both provider requests arrived (the second carrying the tool
      result). The run fails unless every check passes.
- [x] `tree-sitter.wasm` ships beside the executable through `extraFiles`; the parser looks for
      it at `dirname(process.execPath)`, so a packaged app must not rely on `node_modules`.
- [x] Unsigned builds and the SmartScreen step are documented in `desktop/RELEASE.md`, with
      the reason signing is the only real fix.
- [x] No auto-update channel. A background update check would be the one network request a
      session did not ask for; the decision and the upgrade path are written down in RELEASE.md
      instead.
- [x] `bun run checksums` writes `release/SHA256SUMS.txt` for every artifact, and
      `bun run release` packages and checksums in one step. `release/` itself stays ignored.

### M5 — Hardening
- [x] Provider matrix written in `desktop/PROVIDERS.md`: type, base URL, model id shape and
      reasoning rungs for Ollama, LM Studio, llama.cpp, OpenRouter, OpenAI, Anthropic and Groq,
      plus what the app checks for each. Documented from the code and the endpoints' own
      conventions; only the local-server paths have been exercised end to end, so treat the
      hosted rows as the expected shape rather than a tested matrix.
- [x] Error surfaces: `harness/errors.ts` maps a rejected key, a forbidden model, an unknown
      model id, rate limiting, context overflow, an unreachable endpoint, DNS failure and abort
      onto a summary plus the provider's own words. Unmatched failures pass through unchanged.
      Abort mid-stream is covered by the stop path, not by a message.
- [x] Compaction on a long session, verified with a scripted multi-step provider: test
      `a multi-step turn with a small window compacts older history and reports context use`
      injects a small test agent (`HarnessHost` now accepts `agentDefinitions`/`agentId`) and a
      6,000-token connection with a 1,000-token output reservation (4,500-token budget, threshold
      3,600). The first `read_files` step reports 3,760 provider tokens; a scripted summary longer
      than the runtime's 200-character minimum is returned; the final step reports 1,440.
      Asserted: balanced `compaction-start` -> `compaction` receipt (`trigger: context_limit`,
      `thresholdTokens: 3600`, `preTokens: 3760`) -> `compaction-end`; the second provider request
      contains the summary and not the earlier raw tool result; `RunTurnResult.contextTokens`
      and `LoadedThread.contextTokens` match and stay under the window; both root usage events
      reach the host. The renderer shows a temporary shortening note on `compaction-start`, then
      a persistent `Older history shortened` card from the receipt with the reason and tokens
      before; the sidebar meter updates from usage events and the final result. Verified only
      against a scripted provider, not a live one.
- [x] MCP servers: saved in `mcp.json` beside this app's data, validated with the runtime's own
      schema, and merged into the root agent's `mcpServers` on every run — so a saved server's
      tools are available in the next turn and a bad one fails that turn loudly instead of
      silently. Local entries keep `env` values and remote entries keep `headers` (both accept
      `$NAME` references that the runtime substitutes from the process environment). Names are
      checked before saving (environment names use letters, numbers and underscores; header
      names use letters, numbers and dashes). `desktop/harness/mcp-probe.ts`
      (`probeMcpServer`) opens a short-lived SDK client per check, so checking never touches the
      runtime's shared client cache. It supports stdio, Streamable HTTP and SSE transports,
      passes env/headers, captures local stderr, follows paginated `tools/list` with the shared
      `listAllMcpTools` cap (200 tools, 20 pages), closes the client on success, failure or
      timeout, and uses a 15 s default timeout (clamped 0.1–120 s; `HarnessHost` accepts
      `mcpCheckTimeoutMs` or a per-call `timeoutMs` for checks). `McpServerView` now carries
      `env`, `headers`, `status` (`unknown` | `ready` | `error`), `tools` (`{ name,
      description? }[]`), `error`, `checkedAt` and `durationMs`. `host.checkMcpServer` stores
      the latest result per server, drops it on add/remove, and ignores results that finish
      after the server was removed or replaced. Settings adds an Environment textarea for local
      servers and a Headers textarea for remote servers (one `NAME=value` or `Name: value` per
      line), a Check button per server, auto-checks untouched servers after the list loads, and
      shows the status, key names (values are not painted in the list), tool names with
      descriptions, and failures.
- [x] Crash recovery: the host snapshots the run state immediately at turn start and every
      5 s while it runs (`onStateSnapshot`) and saves the final state when the turn ends. A
      relaunch detects a saved mid-turn snapshot through `harness/recovery.ts`
      (`isInterruptedRunState` checks the snapshot's output message and trailing `<system>`
      note against `STATE_SNAPSHOT_INTERRUPTION_MESSAGE`), reports it as
      `ThreadView.interrupted` and through the new `LoadedThread` result of `loadThread`, marks
      the conversation with an `Interrupted` badge, renders the trailing system note as a
      `Turn interrupted` card with a `Continue` button (which puts `Continue from where you left
      off.` in the composer) instead of showing raw `<system>` tags as a user bubble, and lets
      the next prompt resume from the saved `previousRun`. Test: "a restart during a turn marks
      the thread interrupted and resumes from saved work" copies the data folder after a
      completed tool step while the next request hangs, then checks a second host over the copy
      sees `interrupted: true`, and a new turn sends the saved history plus the new prompt and
      clears the flag. Limits: a crash before the first snapshot leaves the thread with no saved
      state, and file checkpoints for an interrupted turn are only written at turn end, so they
      are not recoverable after a crash.
- [x] Provider retry and local scan checks: `harness/__tests__/retry.test.ts` covers failure
      classification and abortable waits; `host-retry.test.ts` covers automatic retry after
      empty 503/429 attempts, no retry after streamed output or a tool call, manual retry from
      the pre-turn history with an updated connection, and stop during backoff;
      `local-models.test.ts` covers OpenAI/Ollama list parsing, both loopback endpoints, the
      Ollama `/api/tags` fallback, unreachable/unreadable answers and timeout. Renderer tests
      cover retry status clearing, the error-card retry button (one user bubble, bridge call),
      clearing stale retry actions on a new turn, and scan chips filling the form. Verified with
      scripted clients/fetch only, not live providers or real Ollama/LM Studio servers.
- [x] Session tools and file refresh checks: `harness/__tests__/session-tools.test.ts`
      covers search matching and skipping of system/tool text, Markdown and JSON export output,
      branch boundaries and state reset, and a real `fs.watch` event plus `dispose` cleanup on a
      temp folder. `renderer.test.ts` covers sidebar search, export, prompt and reply branching,
      external-change refresh and the open-in-editor button. Verified with fake bridges and a
      temp folder only; not tried in a live Electron window, through the native save dialog, with
      a real external editor or from a packaged build.
- [x] Real MCP checks: `harness/__tests__/mcp-real.test.ts` starts a real stdio MCP server
      (`__tests__/fixtures/mcp-stdio-server.ts`) and a real Streamable HTTP MCP server on
      127.0.0.1. It checks env pass-through and `$VAR` substitution, tool names/descriptions, a
      missing/wrong env value (stderr included in the error), a tool-list error, a slow start
      that times out, a header key with `$VAR` substitution, and a wrong header key being
      refused. A manual live probe against `https://mcp.deepwiki.com/mcp` returned 3 tools and
      `https://docs.mcp.cloudflare.com/mcp` returned 2 tools. Test files that replace
      `globalThis.fetch` now restore it in `afterAll`, because Bun shares one global between
      test files and the HTTP probe needs the real fetch.

### M6 — Cleanup (done — see §10)
- [x] Remove account-gated paths from the desktop bundle entirely. `desktop/scripts/byok-stubs.ts`
      (`byokOnlyPlugin`) replaces hosted-only shared modules at bundle time with the
      BYOK-only stand-ins in `desktop/stubs/`: analytics (`common/analytics`), account/run-ledger/
      registry calls (`sdk/impl/database`), ChatGPT plan sign-in and Responses helpers
      (`sdk/chatgpt`, `sdk/impl/chatgpt-responses`), hosted web tools
      (the hosted web tools module), project profiles, account credentials,
      hosted git-identity metadata, hosted env/sdk constants, hosted session error codes,
      hosted model/free-plan catalogs (`turbocode-models`, `free-agents`), and the
      logging/ad event constants (`util/axiom-only-log`). Host-only stubs fail closed with
      plain errors; local helpers such as `getConfigDir`, proxy checks, and the BYOK
      OpenRouter env variable stay. `build.ts` runs `assertCleanBundle` after bundling
      `main.ts`, so the build fails if a hosted module marker, `posthog-node`, or
      `auth.openai.com` returns. `host.ts`/`connections.ts`/`images.ts` now import direct SDK
      modules instead of the SDK barrel. The main bundle fell from 4,743,901 to 4,663,438
      bytes, and the bundle no longer contains the PostHog client, ad modules, hosted cloud
      repo keys, account endpoints (`/api/v1/me`, `/api/v1/agent-runs`) or the ChatGPT
      sign-in endpoints.
- [x] Remove parked-domain references and dead host constants. Deleted
      `desktop/harness/env.ts` (its `NEXT_PUBLIC_*` defaults pointed three URLs at the parked
      domain and carried the PostHog/Stripe/support placeholders into every run). The bundle
      gets a minimal neutral env from `desktop/stubs/common-env.ts` instead of the hosted
      validation schema; desktop source tests use `desktop/test-env.ts` through the
      `desktop/bunfig.toml` preload. No desktop runtime source file contains
      `turbocode.com`, `NEXT_PUBLIC_POSTHOG_*` or `NEXT_PUBLIC_STRIPE_*`. Shared agent
      prompt text and the shared git-commit tool description still mention the domain as
      product copy; those are shared definitions and were not edited.

---

## 6. Decision log

| # | Decision | Why |
| --- | --- | --- |
| D1 | Electron + TypeScript harness, not Kotlin | A Kotlin port means rewriting ~3k lines of loop plus tools, compaction and MCP — "same harness" would be lost by definition. |
| D2 | Renderer built fresh (React) | No web UI exists in the repo; the CLI is terminal-only. Confirmed with owner. |
| D3 | Stay in this monorepo, upgrade `desktop/` | Harness and host version together; packaging pipeline and icon already exist. |
| D4 | Windows first; OpenAI, Anthropic, OpenRouter, local | Smallest useful scope with a working no-cost path (Ollama). |
| D5 | Keep the TurboCode name | Reuses icon, release pipeline and existing branding. |
| D6 | Harness runs in the Electron main process | Verified Node-compatible (§3.4); avoids a second runtime and a daemon. |
| D7 | Inject a secret store rather than patch the SDK | The store is designed for injection; keeps the fork surface at zero. |
| D8 | Snapshot files lazily at `tool_call`, not the whole workspace before a turn | Captures the exact pre-write bytes of files that editing tools touch without copying a large tree on every prompt; checkpoints live in the app data folder, keyed per conversation. |
| D9 | Detect interrupted turns from the SDK snapshot shape, not a separate persisted running flag | The SDK's `onStateSnapshot` already writes the interruption output and system note every 5 s, and the final save overwrites it; there is no extra lock that could stay stuck as running. |
| D10 | Context readout uses the connection's limits plus the latest root usage | `byokModelLimits` is the same limit the run applies to size compaction, and provider usage (input + output) is the count the runtime decides on; restored conversations use the saved `contextTokenCount`. |
| D11 | Self-contained fake DOM for renderer checks, no new dependency | The repository has no DOM test library and the renderer is plain browser code; loading the real `index.html` and scripts in a VM catches missing ids, selectors and event wiring without adding packages. |
| D12 | Attachments travel as base64 image parts on the user message and are validated in the host | Matches the shared runtime's existing vision message shape, keeps screenshots in saved history and replays them on later turns, and lets the host reject bad type, base64, size or count before a turn starts. The renderer uses the same limits for immediate feedback and canvas compression so no image-processing dependency is added. |
| D13 | Auto-retry only attempts with no output or tool progress; manual retry replays the pre-turn state | A failed attempt that streamed text or ran tools may already have visible or side effects, so repeating it could duplicate work. Resolving the connection on every attempt lets the user fix a key or model and retry without starting a new conversation. |
| D14 | Local model scan is loopback-only, user-triggered and fills the existing compatible form | No arbitrary host or port crosses the bridge, there is no background network traffic, and a missing server is a normal result. Model chips reuse the existing `openai-compatible` provider path instead of adding another provider branch. |
| D15 | Session search, export and branch read saved state only and never call a provider | These tools work on history the app already has, so they cannot spend tokens or change a conversation behind the user's back; branching writes a new thread and leaves the source untouched. |
| D16 | The folder watcher is main-process only, debounced and keyed by the open folder | A single watcher per open folder catches external edits without a poll loop; the renderer ignores events for another folder and compares normalized paths before refreshing the tree. |
| D17 | MCP checks use a separate short-lived client with a timeout, not the runtime's shared client | Checking from settings must not close or disturb a server connection a running turn is using; closing after each check also stops slow local processes and keeps later checks fresh. |
| D18 | MCP env values and headers are saved in `mcp.json` and returned in the view, but the settings list paints only key names | The config file is user-owned and the form needs values to round-trip; the list keeps secrets off screen while still showing which values exist. |
| D19 | Hosted/account-only shared modules are swapped at desktop bundle time, not deleted from the SDK | The CLI and SDK still support hosted accounts; the desktop build plugin replaces those modules with `desktop/stubs/` and the build fails if a hosted module marker, analytics client or sign-in endpoint returns to `dist/main.cjs`. |
| D20 | The desktop bundle has no hosted web environment schema; source tests get neutral placeholders from a preload | The hosted schema and its defaults are not part of the app. Only tests that load shared runtime source directly need well-formed values, so `desktop/bunfig.toml` preloads `desktop/test-env.ts`. |
| D21 | `ask_user` is a host `overrideTools` handler that pauses on a pending request and resolves from a renderer bridge call | The runtime already delegates the tool to the client; the host owns the pending promise, emits `ask-user` with a request id, validates the answer or skip in `answerAskUser`, and resolves pending requests as skipped on stop, delete or dispose so a turn cannot stay stuck. |
| D22 | Todo, follow-up, subagent and help panels are derived in the renderer from existing tool calls and events | `write_todos`, `suggest_followups`, subagent start/finish/delta and tool calls already cross the bridge; grouping them in the renderer keeps saved history replay working without new host storage or protocol fields. |
| D23 | Pasted text attachments travel as `<attached-text>` blocks appended to the prompt and are split back for display | This keeps the long log in the same text turn already understood by the runtime and provider without changing the run contract; the composer shows a removable chip and saved history shows the chip instead of raw text. |
| D24 | Queueing is renderer state and drains only after a successful turn | The host stays single-turn; editing a queued item returns it to the composer with its attachments, removing drops it, and failed or stopped turns leave queued items for the user to edit or retry manually. |
| D25 | Copy as Markdown exports through the host in main and writes the system clipboard there | Reuses the existing Markdown export builder, avoids renderer clipboard permissions, and keeps the same content for the title-bar copy button, history copy button and `/copy` command. |
| D26 | Conversation switching is blocked while a turn runs, and Stop aborts the tracked running thread | A stream has one live transcript surface and no per-event thread id, so blocking New chat, thread open and deleting the running conversation keeps the live view and pending questions with their turn; a separate turn thread id makes Stop target the turn. Per-thread background rendering remains a larger follow-up. |
| D27 | A running conversation is claimed before the first await, and closing or reloading stops every active controller | The claim stops a second call for the same thread from overwriting the running controller; `stopAll` aborts in-flight setup and active turns and releases pending questions; the app menu omits Reload and reload keys are blocked, and a renderer reload still stops turns in main. |
| D28 | Saved MCP servers load as `Not checked` until the user acts | Launch and refresh list saved entries only; probing a stdio command or remote HTTP/SSE server starts from the Check button, adding a server or importing one, so startup makes no background check traffic. |
| D29 | Saved `tool` messages replay onto their tool-call cards by `toolCallId` | One shared result helper formats command/output text and marks `ok`/`failed` for both live turns and reopened history; `ask_user` cards show saved answers or skipped state, and calls without a result stay unmarked. |
| D30 | Each conversation keeps its saved folder, restored on open and enforced before a turn | `ThreadView`/`LoadedThread` carry `cwd`; `openThread` applies it to the folder chip and remembered folder, the host rejects a turn whose folder differs from the record, and the folder chip is blocked during a turn. |
| D31 | Session mutations run through one per-store queue with unique temp files, and damaged history files are skipped | `ThreadStore` queues `create`/`save`/`rename`/`remove` so snapshot and final saves cannot share a temp name; atomic writes use a process and UUID suffix and remove the temp file on failure; malformed index entries are dropped and a missing or corrupt index lists as empty; host list and search skip damaged thread files, load shows a plain damaged-history message, and renderer open and boot survive refresh or load errors. |
| D32 | Rename and destructive confirmations use one in-app dialog with inline errors | `#action-dialog` replaces `window.prompt` for thread rename and `window.confirm` for deletes; rename validates a non-empty title; thread delete, provider remove and MCP server remove ask first, show a busy label, keep errors in the dialog, and ignore Escape, backdrop and Cancel while the request runs; the test DOM no longer supplies prompt or confirm. |
| D33 | Local OpenAI-compatible providers accept a blank API key, and the composer remembers the selected provider by id | Blank keys become the `local` placeholder in the renderer, the main IPC handler and the host; the key field placeholder explains when a key can stay blank; composer options show `name · model` so same-model providers differ; `turbocode.connection` stores the chosen id, restores it on boot, and falls back to the first provider when the saved id is gone. |
| D34 | Terminal stop ends the whole process tree and keeps the terminal busy until the old child closes | `TerminalRunner` runs each command as an `ActiveCommand` entry; on Windows kill uses `taskkill /pid <pid> /T /F` (with `child.kill()` fallback), and on POSIX it signals the detached process group; `kill` marks the entry stopping and leaves it in the map, and the `close` handler only cleans up and emits `terminal-exit` when the map still holds that exact entry. |
| D35 | Turn checkpoints flush to disk after each file-editing tool and update one record per turn | The turn keeps one checkpoint id, writes changed captured files after each edit tool result through a serialized queue, skips unchanged signatures, removes the record if all files return to their pre-turn content, and `CheckpointStore.save` accepts an existing id with fresh blob names and prunes old blobs after the metadata swap. |
| D36 | Damaged MCP and vault files are never overwritten, and both writes are atomic | `loadMcpServers` still starts empty on a bad file, but `addMcpServer`/`removeMcpServer` read strictly and refuse to rewrite a file that is unparseable, has a bad shape or contains entries the schema drops; MCP writes use a unique temp file and rename. The vault marks itself loaded only after a successful read, dedupes concurrent loads, rejects get/set/delete on a damaged or unreadable file without touching it, retries the read after the file is fixed, and writes through a unique temp file; an optional cipher lets tests run without Electron. |
| D37 | The window is frameless with its own controls, restores its saved shape, and the interface has focus, copy, dotfile and Other-input polish | `BrowserWindow` uses `frame: false`, loads bounds and maximized state from `window-state.json` with off-screen positions dropped, saves on resize/move/maximize/unmaximize and close, and wires minimize/maximize/close IPC controls; `:focus-visible` rings cover all controls, clickable rows get `tabindex`/`role=button` with Enter/Space, markdown code blocks have a Copy button through a `copyText` bridge method, the file tree lists dotfiles and dotfolders except noise folders, and a single-select answer clears the Other box. |

---

## 7. Repo map (relevant paths)

```
packages/agent-runtime/src/
  run-agent-step.ts          agent loop (2,928 lines) — read-only reference
  prompt-agent-stream.ts     streamed model call
  tool-stream-parser.ts      tool-call parsing
  tools/tool-executor.ts     tool dispatch
  tools/handlers/            individual tools
  compaction*.ts             context management
  mcp.ts                     MCP client wiring
  llm-api/                   provider clients
sdk/src/
  run.ts                     run() — public entry, line 685
  byok.ts                    connection store + validation (1,364 lines)
  chatgpt.ts                 plan sign-in
  impl/agent-runtime.ts      backend-vs-BYOK swap (the auth-free switch)
  impl/byok-request.ts       per-dialect request shaping
  impl/byok-lock.ts          cross-process lock recovery
common/src/
  constants/byok.ts          BYOK constants
  constants/reasoning-effort.ts
  types/turbocode-byok.ts    account-level BYOK wire types (hosted path)
  util/messages.ts           message constructors used by the loop
desktop/                     Electron host — to be rebuilt into the real app
desktop/harness/
  mcp.ts                     saved MCP servers, env/headers, view types
  mcp-probe.ts               short-lived live MCP check (stdio/HTTP/SSE)
desktop/stubs/               BYOK-only replacements used by the bundle plugin
desktop/scripts/byok-stubs.ts  build plugin and clean-bundle assertion
desktop/test-env.ts          test-only placeholders for the shared env schema
```

---

## 8. Constraints and traps

### 8.1 License attribution must stay
`LICENSE` is Apache-2.0 and carries the upstream copyright line; `NOTICE` carries the
attribution text. Apache-2.0 §4(c) requires derivative works to retain attribution notices,
and §4(b) requires modified files to carry notices that they were changed. Stripping these
would be a license violation, not a rebrand. Leave both files untouched and do not name the
upstream project in new material. If a legal review is wanted, it is the owner's call — but
this file should keep the constraint visible either way.

### 8.2 Two runtimes, one name
`createBunByokConnectionStore` is named for Bun but its metadata layer is plain Node; only
the *default* secret backend is runtime-specific. Always pass `secretStore` when hosting it
outside Bun. Do not rename the export — the CLI depends on it.

### 8.3 Do not touch the hosted path
`common/src/types/turbocode-byok.ts` and `common/src/desktop-cloud/` describe the hosted,
server-side flow. Account connections are write-only server-side by design. The desktop app
uses the **account-free** store from `sdk/src/byok.ts`. These are two different systems that
share a name — do not wire the desktop to the account one.

### 8.4 Packing trap (already solved once)
Packing root `node_modules` into the app archive made the app hang on launch. `beforeBuild`
returning `false` fixes it. Keep that behaviour; if a build hangs, check the archive contents
first.

### 8.5 Scan false positives
Some runtime symbols contain the brand-ish substrings and will match naive text scans. Verify
scan hits against actual code before "cleaning" them.

### 8.6 Parked domain
`turbocode.com` is parked (no HTTPS). Any code path that assumes it serves the app is dead.
The desktop app must not depend on it.

### 8.7 Unsigned builds
Installers are unsigned; SmartScreen will warn on first run. Not a bug.

### 8.8 Build times
A full `electron-builder` run takes roughly 8–10 minutes. Run it in the background and poll
its exit status rather than blocking a short-lived command.

### 8.9 Attached images
- Vision providers accept only PNG, JPEG, GIF and WebP. BMP and TIFF are not provider media
  types; the desktop renderer refuses them instead of letting a later turn repeat a provider
  400. The CLI transcodes those formats with Jimp; the desktop keeps its own canvas path.
- Images are inline base64 parts (`{ type: 'image', image, mediaType }`), never file paths.
  `buildUserMessageContent` prepends the prompt as a text part when the host passes only image
  content; an empty prompt becomes `See attached image(s)`.
- The renderer limits match `common/src/constants/images.ts` and the host re-checks them:
  10 MB source file, 1 MB base64 per image, 5 MB total decoded bytes, 10 images per message.
  `desktop/harness/images.ts` is the single host validator; `RunTurnInput.images` is
  `[{ data, mediaType, name? }]` and `name` is display-only (the runtime drops it on save).
  The renderer compresses large PNG/JPEG/WebP to JPEG via canvas, and refuses oversized GIFs.
- Saved thread JSON stores the base64 image bytes in the user message, so attachments make
  thread files larger and reopening a thread draws thumbnails from the saved history without
  reading temp files. Dropped files are never copied into the workspace.
- The prompt textarea handles paste; document-level `dragenter`/`dragover`/`dragleave`/`drop`
  handlers prevent Chromium from navigating to a dropped file and toggle `#drop-overlay`.
  Pasting plain text is not prevented. A failed send restores the prompt and pending previews;
  clearing the previews happens only after the user message is drawn.

---

## 9. Commands

```
bun install                                  # workspace install
bun run dev                                  # CLI dev
bun run build:sdk                            # build the SDK
bun run --cwd=desktop build                  # bundle main + preload
cd desktop && bun test harness                # desktop harness + renderer checks
cd desktop && bun test harness/__tests__/renderer.test.ts  # renderer checks only
bun run build:desktop                        # electron-builder (desktop/)
cd desktop && bun x electron-builder --win nsis portable
```

Typecheck before finishing any code change; the SDK build is the strictest gate in the repo.

---

## 10. Verification log

- 2026-12-22 — Local-only desktop audit (source review only; app code unchanged). Ranked
  candidates for polish, reliability and user-facing gaps, highest value first:
  1. **Isolate the active turn from conversation navigation.** `startThread` and `openThread`
     run while a turn is active and clear `state.live`/transcript, while stream events carry no
     thread id and `Stop` aborts `state.threadId` (the newly opened thread). The old turn then
     paints into the new view, cannot be stopped from it, and pending `ask_user` cards are
     dropped without resolving the host request. Guard navigation while running or route live
     state per thread.
  2. **Protect turn lifecycle on reload, concurrent calls and quit.** `executeTurn` does not
     refuse a second run for the same thread and overwrites the entry in `running`;
     `HarnessHost.dispose` cancels questions and terminals but never aborts active turns.
     `BrowserWindow` uses the default Electron menu (`autoHideMenuBar` only hides it), so
     Reload can reset renderer state mid-turn and leave an orphaned turn or waiting question.
  3. **Stop automatic MCP probes at launch.** `boot` calls `refreshMcp`, which starts
     `checkUncheckedMcp` for every saved server before Settings is opened, spawning local
     stdio commands and connecting to remote HTTP/SSE servers on every launch. This conflicts
     with the local-only, no-background-traffic rule; check only on user action.
  4. **Replay tool results in reopened conversations.** `renderSaved` handles only user and
     assistant messages, ignores `role: 'tool'` messages, marks every tool card `ok` and has
     no result body or failed-tool state. Reopening a thread therefore loses command output,
     edit results, tool failures and saved `ask_user` answers.
  5. **Bind a conversation to its working folder.** `ThreadRecord.cwd` is not returned by
     `ThreadView`/`LoadedThread`, and `openThread` leaves the global folder unchanged, so
     continuing an older thread can edit the new folder and silently rewrite the thread's
     `cwd`. The folder chip also remains usable during a turn. Restore the folder on open or
     show a clear mismatch/choice, and block or confirm a folder switch mid-turn.
  6. **Harden session storage.** `ThreadStore.writeAtomic` uses the same
     `<file>.<pid>.tmp` name for concurrent saves of `threads.json`/thread state, so periodic
     snapshots and final saves can race. A corrupt `threads.json` or one bad state file makes
     `listThreads` throw, and `boot` has no catch, so the interface can stay half-started.
     Serialize writes, use unique temp names and skip/flag a damaged thread instead of
     failing all history.
  7. **Fix rename and destructive-action safety.** Thread rename uses `window.prompt`, which
     Electron does not provide (the renderer test stubs it, hiding the failure). Connection
     remove has no confirmation and uncaught errors, unlike thread delete.
  8. **Make terminal stop reliable.** `TerminalRunner.kill` kills only the shell process
     (children stay alive on Windows), deletes the running entry before `close`, and a reused
     terminal id can then have its new entry removed by the old child's `close` handler. The
     renderer's `terminal.running` state can also be cleared by the stale exit event.
  9. **Ease local provider setup and selection.** Adding a manual local-compatible connection
     requires a non-empty API key even when the server needs none (scan chips fill `local`,
     manual entry does not). The composer does not remember the last connection across
     restarts, and two connections with the same model id show identical labels.
  10. **Persist checkpoints during a turn.** File snapshots are written only after the turn
      ends, so a crash or forced close loses undo for files the interrupted turn already
      changed; the recovery snapshot itself survives. Write or update checkpoints
      incrementally as edits land.
  11. **Fail safe on damaged MCP and vault files.** A corrupt `mcp.json` loads as no servers,
      and the next add overwrites the file; `writeMcpServers` is not atomic. In
      `createVaultSecretStore`, `loaded` is set before reading/parsing, so after one bad read
      later calls treat the vault as empty and a save can overwrite stored keys.
  12. **Window and interface polish.** The custom `.titlebar` requests a drag region, but
      `BrowserWindow` keeps the native frame (likely two title bars; check live). Window size,
      position and maximized state are not restored. Lower-priority UI work: keyboard focus
      styles/roles (clickable divs and removed outlines), copy buttons for code blocks and
      replies, showing dotfiles such as `.env`/`.github` in the tree, and clearing `Other`
      input when a single-select option is clicked.
  No app code, tests or builds were changed for this audit.

- 2026-12-22 — Desktop audit candidate 1: isolate a running turn from conversation switching.
  `startThread` and `openThread` now refuse while a turn is active with a notice, including a
  post-load check; New chat (button, Ctrl+N, `/new`), opening a thread or search result, and
  deleting the running conversation are blocked while the live transcript and pending
  `ask_user` cards stay in place. `state.turnThreadId` follows `turn-start` and retry, and
  Stop aborts that id. Renderer checks: `cd desktop && bun test
  harness/__tests__/renderer.test.ts` 31 pass (new test for blocked navigation, kept question
  card and Stop target). Live Electron window not checked.

- 2026-12-22 — Desktop audit candidate 2: protect turn lifecycle on reload, overlap and quit.
  `executeTurn` claims an existing conversation synchronously before its first await, rejects
  a second turn for the same conversation without touching the running controller, and tracks
  every in-flight controller so `stopAll` aborts setup or running turns. `dispose` calls
  `stopAll` and resolves pending `ask_user` requests; the app menu has File/Edit only (no View
  Reload), F5 and Ctrl/Cmd+R are blocked, and a renderer load/reload stops active turns in
  main. Checks: `cd desktop && bun test harness/__tests__/host.test.ts` 9 pass (two new tests:
  overlapping turn rejected and first stays stoppable; dispose aborts a turn and releases its
  waiting question), `bun test harness/__tests__/host-retry.test.ts
  harness/__tests__/cleanup.test.ts` 8 pass, `bun run --cwd=desktop build` exit 0. Not viewed
  in a live Electron window; menu and reload keys were not exercised in Electron.

- 2026-12-22 — Desktop audit candidate 3: stop automatic MCP checks at launch. `refreshMcp` now
  only lists and draws saved servers; it no longer starts `checkUncheckedMcp`, so launch makes
  no probe calls and saved servers show `Not checked`. Probing still starts from the Check
  button, adding a server, and importing setup items. Renderer checks: `cd desktop && bun test
  harness/__tests__/renderer.test.ts` 31 pass (updated MCP test asserts no probe at launch and
  checks a server only after its Check button is pressed); `bun run --cwd=desktop build` exit
  0. Live Electron window not checked.

- 2026-12-22 — Desktop audit candidate 4: replay tool results in reopened conversations. `renderSaved`
  indexes saved `role: 'tool'` messages by `toolCallId` and applies each result to its card.
  Shared result helpers format terminal stdout/stderr and JSON output, flag failures (`failed`
  class and red dot) from `errorMessage`, error fields, non-zero exit codes and `error:`/`Failed`
  text, and show saved `ask_user` answers or skipped summaries. Live `tool_result` events use
  the same helper. Renderer checks: `cd desktop && bun test harness/__tests__/renderer.test.ts`
  32 pass (new test replays command output, an edit result, a failed edit, answered and skipped
  questions); `bun run --cwd=desktop build` exit 0. Live Electron window not checked.

- 2026-12-22 — Desktop audit candidate 5: bind each conversation to its folder. `ThreadView` and
  `LoadedThread` now include `cwd`; `openThread` restores the saved folder to `state.cwd`, the
  project chip, `localStorage` and the open file panel, and `executeTurn` rejects a turn whose
  folder differs from the saved record (`sameFolder` handles Windows case and path form) while
  saving turns under the record folder. The folder chip shows a notice and does not open the
  picker while a turn runs. Checks: `cd desktop && bun test harness/__tests__/renderer.test.ts
  harness/__tests__/host.test.ts` 43 pass (new renderer test for folder restore, turn cwd and
  blocked chip; new host test for view cwd, mismatch rejection and folder preservation),
  `bun test harness/__tests__/recovery.test.ts harness/__tests__/session-tools.test.ts` 6 pass,
  `bun run --cwd=desktop build` exit 0. Live Electron window not checked.

- 2026-12-22 — Desktop audit candidate 6: harden session storage. `ThreadStore` now runs
  `create`, `save`, `rename` and `remove` through one per-store promise queue, so concurrent
  snapshot and final saves no longer write the same temp file; `writeAtomic` names temp files
  with process id and UUID and removes the temp file if the write fails. `parseRecords` drops
  malformed index entries, and `list()` returns an empty list for a missing or corrupt
  `threads.json`. Host `listThreads` and `searchThreads` skip a damaged thread file instead of
  failing, and `loadThread` throws `The saved history for this conversation is damaged and
  cannot be opened.` The renderer `openThread` catches a load failure and shows a notice, and
  `boot` continues to a new thread when history, MCP or connection refresh fails. Checks:
  `cd desktop && bun test harness/__tests__/session-tools.test.ts` 7 pass (new tests: concurrent
  saves keep the last state with no leftover `.tmp` files; a damaged thread file is skipped by
  list and search and load gives the friendly error; a damaged `threads.json` lists empty and
  a new thread saves and reloads), `bun test harness/__tests__/renderer.test.ts` 34 pass (new
  test for boot with failing history refresh), `bun run --cwd=desktop build` exit 0. Live
  Electron window not checked.

- 2026-12-22 — Desktop audit candidate 7: rename and destructive-action safety. Added a modal
  `#action-dialog` in `index.html`/`styles.css` with a title, message, optional input, inline
  error line, Cancel and confirm buttons. Thread rename now opens this dialog with the saved
  title, trims the value, rejects an empty title with a message and closes on success or an
  unchanged title. Thread delete, provider remove and MCP server remove open a danger
  confirmation (`Remove`/`Delete`) before calling the bridge, show a busy label while the
  request runs, block Escape, backdrop and Cancel during the request, and keep a bridge error
  visible in the dialog with the button re-enabled instead of losing the error. MCP removal no
  longer swallows errors, and the old `window.prompt`/`window.confirm` calls are gone. Global
  renderer shortcuts are ignored while the action dialog is open. The test DOM sandbox no
  longer defines `prompt` or `confirm`, and the tests drive the real dialog. Checks:
  `cd desktop && bun test harness/__tests__/renderer.test.ts` 35 pass (new test for failed
  provider removal; extended history, settings and MCP tests for rename validation, delete and
  remove confirmations, cancel, success and errors), `bun run --cwd=desktop build` exit 0.
  Live Electron window not checked.

- 2026-12-22 — Desktop audit candidate 9: ease local provider setup and selection. Adding an
  OpenAI-compatible provider with a blank key now stores the same `local` placeholder that
  scanned local models use: the renderer form sends `local` for a blank new connection, the
  main IPC handler accepts a blank key for that provider and falls back to `local`, and
  `HarnessHost.addConnection` normalizes blank keys the same way. OpenRouter still needs a
  key. The key field placeholder now reads `Leave blank for local servers` for a new
  OpenAI-compatible provider, `sk-…` for OpenRouter and `Leave blank to keep the saved key`
  while editing; it is set on boot and when the provider changes. The composer remembers the
  selected provider in `localStorage` under `turbocode.connection`: a change saves the id,
  boot restores a saved id that still exists, and a missing id falls back to the first
  provider and updates the stored value. Composer options now show `name · model` (or one
  value when they match) so two providers with the same model id are distinguishable.
  Checks: `cd desktop && bun test harness/__tests__/renderer.test.ts
  harness/__tests__/host.test.ts` 48 pass (new renderer tests for a blank-key local add and
  placeholder changes, saved provider restore across a fresh renderer, stale id fallback and
  same-model labels; new host test for a blank-key OpenAI-compatible add and rejection of a
  blank OpenRouter key), `bun run --cwd=desktop build` exit 0. Live Electron window not
  checked.

- 2026-12-22 — Desktop audit candidate 8: make terminal stop reliable. `TerminalRunner` now
  stores each command as an active entry with its child process, output count, pending chunk,
  timer and stopping flag. On Windows `kill` runs `taskkill /pid <pid> /T /F` to end the whole
  command tree, falling back to `child.kill()` if taskkill cannot run or returns nonzero; on
  POSIX the shell starts in its own process group and gets a group signal, with a direct child
  signal fallback. `kill` no longer deletes the running entry; the entry stays until the
  child's `close` event, so a new command on the same terminal id is refused while the old
  process stops, and a late `close` from an older child cannot delete a newer entry or emit a
  stale `terminal-exit`. Checks: `cd desktop && bun test harness/__tests__/terminal.test.ts`
  3 pass (new test starts a child process that holds a timer, kills it, confirms the entry
  stays busy and a second run is refused, waits for the exit, confirms the child process is
  gone, then runs a second command on the same id and confirms both exits and the second
  output), `bun run --cwd=desktop build` exit 0. Live Electron window not checked.

- 2026-12-22 — Desktop audit candidate 10: save file checkpoints during a turn. `HarnessHost`
  now tracks file-editing tool calls by `toolCallId`; when the matching `tool_result` event
  arrives it queues a checkpoint flush, so changed files reach disk before the turn ends. The
  turn keeps one checkpoint id and serializes flushes through a promise queue; repeated
  changed-file signatures skip rewrites, and when every captured file matches its pre-turn
  hash again the record is removed. `CheckpointStore.save` accepts an optional existing `id`
  and `createdAt`, keeps one record per turn, writes uniquely named blobs before the atomic
  metadata swap, and prunes unreferenced blobs afterwards; `CheckpointStore.remove` deletes a
  record directory. Checks: `cd desktop && bun test harness/__tests__/checkpoints.test.ts`
  6 pass (new test pauses the second model call after one edit, confirms the checkpoint is on
  disk through a second host while the turn is still running, then finishes the turn and
  reverts the file from the second host), `bun run --cwd=desktop build` exit 0. Live Electron
  window not checked.

- 2026-12-22 — Desktop audit candidate 11: fail safe on damaged MCP and vault files. `mcp.ts`
  now parses the file into servers plus a damaged flag: `loadMcpServers` stays tolerant so
  startup still runs with no servers, but `addMcpServer` and `removeMcpServer` use a strict
  read that rejects a present file when it is unreadable, not valid JSON, lacks a usable
  `mcpServers` object, or has entries the schema would drop, so the file is never rewritten
  from an empty or partial view. MCP writes now use a unique temp file and rename, removing
  the temp file on failure. `secure-store.ts` now only sets `loaded` after a successful read,
  shares one in-flight load, validates that the parsed vault is a plain object of strings,
  and leaves the store unloaded after a failure so later calls retry; `get`, `set` and
  `delete` reject with a damaged/unreadable message while the file stays untouched, and
  writes use a unique temp file. `createVaultSecretStore` accepts an optional `cipher` so
  checks can run without Electron. Checks: `cd desktop && bun test
  harness/__tests__/mcp.test.ts harness/__tests__/secure-store.test.ts` 6 pass (new MCP test
  covers corrupt JSON, a partial invalid file and atomic save leftovers; new vault test
  covers rejected get/set/delete on a damaged file, an untouched file, repair then reload
  keeping the old key, and no leftover temp files), `bun test
  harness/__tests__/mcp-real.test.ts` 3 pass, `bun run --cwd=desktop build` exit 0. Live
  Electron window not checked.

- 2026-12-22 — Desktop audit candidate 12: window and interface polish. `desktop/main.ts` now
  creates a frameless (`frame: false`) window with titlebar minimize, maximize/restore and close
  buttons wired through new IPC channels and bridge methods; double title bars are gone. New
  `desktop/window-state.ts` validates, saves atomically and loads `window-state.json` under the
  app data folder, drops off-screen positions while keeping width, height and maximized state,
  and `createWindow` restores it, saves on resize/move/maximize/unmaximize (debounced) and on
  close, and maximizes when that flag was saved. Renderer polish: global `:focus-visible`
  outlines now win over removed outlines, thread titles/flags, search results, tool heads and
  file rows are focusable buttons that respond to Enter and Space, thread actions show on
  `:focus-within`, markdown code blocks have a Copy button that uses a new `copyText` bridge
  method (preload, mock and main clipboard handler), the workspace tree lists dotfiles and
  dotfolders while still skipping noise folders, and clicking a single-select `ask_user` option
  clears the Other input. Checks: `cd desktop && bun test
  harness/__tests__/renderer.test.ts harness/__tests__/workspace.test.ts
  harness/__tests__/window-state.test.ts` 45 pass (new renderer tests for titlebar controls,
  code-block copy, keyboard activation and Other clearing; new workspace test for `.env` and
  `.github`; new window-state tests for defaults, round-trip and off-screen bounds), `bun run
  --cwd=desktop build` exit 0. Live Electron window not viewed, so the frameless titlebar,
  custom window controls, window restore across restarts and layout/focus visuals are
  unverified in the running app.

- 2026-12-21 — Desktop productivity features (12 requested): live retry status for dropped streams,
  todo checklist panel, clickable follow-up chips, interactive `ask_user` form, search history
  time and message count, slash-command menu and `/help`, copy as Markdown, message queue with
  edit/remove, collapsible subagent blocks, composer input history, large pasted-text
  attachments, and `@` project file suggestions. Host/protocol: added `ask_user` override in
  `desktop/harness/host.ts` with pending request map, `answerAskUser` and cancellation on stop,
  delete and dispose; added `ask-user`/`ask-user-closed` events, answer types, `copyThread`
  bridge method (title-bar, history action and `/copy`) and IPC/preload wiring in `main.ts` and
  `preload.ts`; `threads:copy` uses `host.exportThread` Markdown and Electron clipboard.
  Renderer: added todo/follow-up/ask-user/subagent/help rendering, queue panel, pasted-text
  preview strip and prompt attachment blocks, slash and `@` menus with keyboard selection,
  composer history in `localStorage`, time/count metadata in history and search results, and
  matching styles plus `mock.js` stand-ins. Checks: `cd desktop && bun test harness` -> 81
  pass, 0 fail (842 assertions across 16 files), including 11 new renderer tests and a real
  scripted-fetch host test that pauses on `ask_user`, rejects an unknown request and passes the
  submitted answer back to the provider; `bun run --cwd=desktop build` succeeded. Not viewed in
  a live Electron window; the Electron binary is absent here, so layout, native clipboard and
  real pointer interactions were not visually checked.

- 2026-12-21 — M6 cleanup: hosted and account-only paths removed from the desktop bundle.
  Deleted `desktop/harness/env.ts`; added `desktop/test-env.ts` and `desktop/bunfig.toml`
  test preload; added `desktop/stubs/` (analytics, axiom-only-log, chatgpt,
  chatgpt-responses, common-env, credentials, database, free-agents, git-identity,
  project-profile, sdk-constants, sdk-env, turbocode-errors, turbocode-models,
  turbocode-session, web-api) plus `desktop/scripts/byok-stubs.ts` (`byokOnlyPlugin`,
  `forbiddenBundleMarkers`, `assertCleanBundle`) and wired the plugin into
  `desktop/scripts/build.ts`. `host.ts`/`connections.ts`/`images.ts` now import direct SDK
  modules. New `desktop/harness/__tests__/cleanup.test.ts` (3 tests): source scan for parked
  domain/hosted env keys, stub fail-closed checks, and a bundled host (built with the plugin
  into a temp folder) that runs a scripted `write_file` + final-text turn and checks the file,
  two requests and one thread. Checks: `cd desktop && bun test harness` -> 68 pass (730
  assertions); `bun run --cwd=desktop build` succeeded and `assertCleanBundle` passed; main
  bundle 4,743,901 -> 4,663,438 bytes. Bundle markers/strings checked absent: sdk database,
  chatgpt, chatgpt-responses, free-session-stream-error, project-profile, credentials, env,
  constants; common env-schema, env, analytics, analytics-core, axiom-only-log, git-identity,
  desktop-cloud, ads, free-agents, turbocode-models, turbocode-errors; hosted web API;
  posthog-node; auth.openai.com; /api/v1/me; /api/v1/agent-runs. Remaining `turbocode.com`
  strings in the bundle are shared agent prompt text (65 lines), the shared git-commit tool
  text (3), the read-url user agent (1) and an invalid-prompt error message (1). Not run in
  Electron or from a packaged build; the Electron binary is absent here. The renderer and
  its mock were not changed.

- 2026-12-21 — MCP setup and real server checks. `harness/mcp.ts` now saves and shows `env`
  (local) and `headers` (remote), validates their names, and adds `status`, `tools`, `error`,
  `checkedAt` and `durationMs` to server views. New `harness/mcp-probe.ts` checks a server
  with a short-lived SDK client (stdio, Streamable HTTP, SSE), substitutes `$NAME` values,
  captures local stderr, follows paginated tool lists, closes on every path and times out
  after 15 s by default. `host.ts` stores per-server check results, clears them on add/remove
  and ignores stale results. `protocol.ts`, `preload.ts` and `main.ts` add
  `checkMcpServer`/`mcp:check` and pass `env`/`headers` through `mcp:add`. Settings
  (`index.html`, `app.js`, `styles.css`, `mock.js`) adds Environment and Headers textareas,
  Check buttons, auto-check for unknown servers, status lines, key-name summaries and tool
  lists with descriptions. Tests: new `harness/__tests__/mcp-real.test.ts` (3 tests, real
  stdio fixture and real loopback Streamable HTTP server), `mcp.test.ts` grew to 4,
  `renderer.test.ts` grew to 17; existing fetch-mocking test files now restore
  `globalThis.fetch` in `afterAll`. Checks: `cd desktop && bun test harness` -> 65 pass
  (575 assertions); `bun run --cwd=desktop build` succeeded. A temporary live probe returned
  3 tools from `https://mcp.deepwiki.com/mcp` (ask_wiki_question, read_wiki_contents,
  read_wiki_structure) and 2 tools from `https://docs.mcp.cloudflare.com/mcp`
  (search_cloudflare_documentation, migrate_pages_to_workers_guide). Not viewed in a live
  Electron window or through the IPC bridge; the new textareas/status/tool visuals were not
  checked visually. MCP tool calls through a full agent turn were not run.

- 2026-12-21 — Session tools and file work. Added `desktop/harness/session-tools.ts`
  (`matchThread`, `buildThreadExport`, `buildBranchState`) and
  `desktop/harness/__tests__/session-tools.test.ts` (4 tests). `protocol.ts` gained the
  `files-changed` event and `openFileExternal`, `watchFiles`, `searchThreads`, `exportThread`
  and `branchThread` bridge methods; `workspace.ts` exports `resolveWorkspaceFile`; `host.ts`
  gained the matching host methods and a debounced workspace watcher that `dispose()` stops.
  `preload.ts`/`main.ts` added IPC handlers `threads:search`, `threads:export` (native save
  dialog), `threads:branch`, `files:open-external` (`shell.openPath`) and `files:watch`.
  Renderer (`index.html`, `app.js`, `styles.css`, `mock.js`) adds sidebar search with results,
  a per-thread export button, prompt/answer Branch buttons with composer refill, an
  `Open in editor` file button, external-change refresh and focus refresh. Renderer tests grew
  to 16. Checks: `cd desktop && bun test harness` -> 60 pass (521 assertions);
  `bun run --cwd=desktop build` succeeded. Not run in a live Electron window, through the
  native save dialog, with a real external editor, or from a packaged build; the new search
  results, branch actions and file button were not viewed live. The watcher was exercised on
  this Windows machine against a temporary folder.

- 2026-12-21 — Provider retry, manual retry and local model scan. Added `desktop/harness/retry.ts`
  (`AUTO_RETRY_DELAYS_MS = [1000, 3000]`, `isRetryableProviderFailure`, `waitForRetry`) and
  `desktop/harness/local-models.ts` (`scanLocalModels`, `parseOpenAiModelList`,
  `parseOllamaTagList`). `protocol.ts` gained the `retry` event, `turn-error.canRetry` and the
  `retryLastTurn` / `scanLocalModels` bridge methods; `host.ts` refactored `runTurn` into
  `executeTurn` with per-attempt connection resolution, progress/tool tracking, bounded safe
  auto-retry, pre-turn manual retry state and a `createClient` injection seam for tests; host
  `scanLocalModels` probes the fixed loopback URLs. `preload.ts`/`main.ts` added IPC handlers
  `harness:retry` and `models:scan`. Renderer (`index.html`, `app.js`, `styles.css`, `mock.js`)
  now shows automatic retry status, sourced-error `Retrying…` status, a `Retry last turn`
  button on eligible error cards, and the settings local scan with clickable model chips.
  Tests: new `harness/__tests__/host-retry.test.ts` (5), `retry.test.ts` (3) and
  `local-models.test.ts` (5); `renderer.test.ts` grew to 12 tests. Checks:
  `cd desktop && bun test harness` -> 52 pass (428 assertions);
  `bun run --cwd=desktop build` succeeded. Not run in a live Electron window, through the
  native IPC bridge, against a live provider, or against real Ollama/LM Studio servers; the
  new status/error/scan visuals were not viewed.

- 2026-12-21 — Attach-image button in the desktop composer. `index.html` adds `#attach-image`
  next to Send and a hidden multiple `#image-picker` accepting PNG, JPEG, GIF and WebP.
  `app.js` opens the picker from the button, reads its files through `imagesFromPicker` (which
  resets the input value so the same file can be chosen again) and sends them to the existing
  `addImageFiles` path, reusing the preview strip, count/size limits, compression and
  validation. `styles.css` styles the attach button with the existing `.icon-button` base.
  Fake DOM (`dom.ts`) gained `files`; `renderer.test.ts` grew to 8 tests (158 assertions),
  adding a test that opens the picker, rejects a non-image through the same notice, attaches
  and reattaches a PNG, stops at 10 images with the limit notice, and sends a 10-image turn.
  Checks: `cd desktop && bun test harness` -> 35 pass (320 assertions);
  `bun run --cwd=desktop build` succeeded. Not run in a real Electron window or through the
  native file dialog; the new button's appearance was not visually checked.

- 2026-12-21 — Paste, drop and preview images in the desktop composer. Added `RunImage` and
  `RunTurnInput.images` in `desktop/harness/protocol.ts`; `desktop/harness/images.ts` with
  `normalizeRunImages`, `imageContentParts` and `MAX_RUN_IMAGES = 10`; `host.ts` now validates
  images, uses the fallback prompt for image-only turns and passes image content parts to
  `client.run`. `desktop/main.ts` accepts an empty prompt when images are present and forwards
  the raw list to the host validator. Renderer (`app.js`, `index.html`, `styles.css`) gained
  the composer preview strip with remove buttons, drag overlay, paste/drop listeners,
  client-side read/base64/canvas compression, thumbnail bubbles in live and reopened user
  messages, fallback prompt, and restore-on-failed-send. Tests: new
  `harness/__tests__/images.test.ts` (3 tests, 19 assertions: normalization/data URL stripping,
  rejection of invalid/unsupported/per-image/total/count limits, and a scripted provider turn
  confirming the request carries the image data URL and the saved thread keeps the image part);
  `renderer.test.ts` grew to 7 tests (132 assertions) with paste preview/remove/image-only send,
  drop overlay + drag events + non-image notice + mixed drop + failed-send restore, and a
  saved-history image bubble; `dom.ts` gained `btoa`/`atob`, `img.src`/`alt` and Promise
  results from document event dispatch. Checks: `cd desktop && bun test harness` -> 34 pass
  (294 assertions); `bun run --cwd=desktop build` succeeded; targeted `tsc` on the harness
  showed only the known pre-existing errors (`stableTypeOrdering`, `onUsage`/implicit-any in
  `host.ts`, missing `electron` types). The runtime logged its existing `image` content part
  deprecation warning during the provider test; the wire body still carried the data URL.
  Browser preview was attempted against `mock.js` on 127.0.0.1:8765, but the tab never attached
  in this session, so the new CSS layout was not visually checked. Electron smoke/packaged run
  and a live vision provider were not run (Electron binary absent here).

- 2026-12-21 — Automated desktop screen tests and scripted smoke turn. Added
  `desktop/harness/__tests__/dom.ts` (fake DOM parsing the real renderer HTML and loading
  `diff.js`, `markdown.js`, `app.js` in a VM; skips only long UI reset timers) and
  `desktop/harness/__tests__/renderer.test.ts` (5 tests, 94 assertions): settings add/edit/test,
  tool cards and diffs for `write_file`/`str_replace`/`read_files`, `renderDiff`, history with
  interrupted Continue/rename/delete, and checkpoints undo. Renderer fixes found by the tests:
  `fileChange` handles `str_replace` `replacements` arrays; a tool result now targets
  `.tool-result` before `.tool-body` so it stays below the diff; `finishTurn` paints pending
  text before clearing the live turn; `splitLines` treats an empty file as zero lines.
  `desktop/main.ts` smoke mode now isolates the Electron profile, host data and workspace in
  one temp folder, injects an in-memory secret store, adds a fake connection, scripts a
  `write_file` + final-text turn through `globalThis.fetch`, drives the real composer and
  polls the DOM, then verifies the diff, result, text, history, checkpoint, file on disk,
  saved host records, both provider requests and the wasm parser before cleanup. Checks:
  `cd desktop && bun test harness` -> 29 pass (237 assertions); `bun run --cwd=desktop build`
  succeeded; targeted `tsc` on the harness and new tests showed only the known pre-existing
  errors (`stableTypeOrdering`, `onUsage`/implicit-any in `host.ts`, missing `electron` types).
  The packaged Electron smoke test was not run here because `desktop/node_modules` and the
  Electron binary are absent in this worktree; only its build and wiring are verified.

- 2026-12-21 — Long-session compaction and context use. `desktop/harness/host.ts`: optional
  injected `agentDefinitions`/`agentId` for checks, `effectiveContextWindow` and `compactionAt`
  on every connection view (from `byokModelLimits` and `compactionThreshold`), `contextTokens`
  on `RunTurnResult` and `LoadedThread`, and a mapped compaction receipt event. `protocol.ts`
  gained `CompactionData`, the two connection fields and `contextTokens`; the renderer gained the
  sidebar footer context meter (`index.html`, `app.js`, `styles.css`) and the `Older history
  shortened` transcript card, replacing the old error-line "Compacting" notice with a temporary
  system note plus the receipt card. `mock.js` computes connection fields and returns
  `contextTokens`. New test `harness/__tests__/compaction.test.ts` (26 assertions, 60 s
  timeout). Checks: `cd desktop && bun test harness` -> 24 pass; `bun run --cwd=desktop build`
  succeeded; targeted `tsc` on `host.ts`, `protocol.ts` and the new test showed only the known
  pre-existing errors (`stableTypeOrdering`, `onUsage`/implicit-any in `host.ts`, missing
  `electron` types). Browser preview against `mock.js`: with a 32.8k connection at 12,345 tokens
  the meter showed `20.4k left` and `12.3k of 32.8k used (38%)`; at 23,000 tokens it showed
  `9.8k left`, `23k of 32.8k used (70%)` and the warning fill; `showCompactionPending()` then a
  context-limit receipt left only the `Older history shortened` card with "About 23k tokens
  were in use before."; no console errors. Not run in a live Electron window or against a live
  provider.

- 2026-12-21 — Restart recovery during a turn. Added `desktop/harness/recovery.ts`
  (`isInterruptedRunState`), `ThreadView.interrupted` and `LoadedThread` (`loadThread` now
  returns `{ runState, interrupted }`) in `protocol.ts`/`host.ts`. Renderer: history shows an
  `Interrupted` badge (clicking it opens the thread), `<system>` user notes render as system
  notes instead of user bubbles, and the final interruption note renders as a `Turn
  interrupted` card with a `Continue` button that puts `Continue from where you left off.` in
  the composer and focuses it; sending a new message removes the Continue button. `mock.js`
  returns the new load shape and marks demo threads `interrupted: false`. Raised the timeout of
  the two existing host turn tests to 30 s because they exceeded Bun's 5 s default under a
  loaded suite run; they passed alone before and after. Checks: `cd desktop && bun test harness`
  -> 23 pass (2 new in `harness/__tests__/recovery.test.ts`: the state classifier, and a crash
  copy taken after a completed write tool while the next request hangs; the copy lists/loads
  the thread as interrupted, a second host resumes it, the provider request body contains the
  saved history plus the new prompt, and the interrupted flag clears). `bun run --cwd=desktop
  build` succeeded. Browser preview against `mock.js` with a stubbed interrupted thread: the
  history showed `INTERRUPTED` next to the title, the transcript showed the interrupted card and
  `Continue` without raw `<system>` text, clicking Continue filled and focused the composer,
  and sending removed the Continue button and added the user message; no console errors.
  Targeted `tsc` on the new/changed harness files showed only the known pre-existing errors
  (`stableTypeOrdering`, `onUsage`/implicit-any in `host.ts`, missing `electron` types in
  `secure-store.ts`). Not run in a live Electron window, and the crash was simulated by copying
  the data folder at the snapshot point rather than killing a process. File checkpoints from an
  interrupted turn are not persisted before turn end.

- 2026-12-21 — File checkpoints and undo. Added `desktop/harness/checkpoints.ts`
  (`TurnCheckpoint`, `CheckpointStore`, `checkpointTargets`), wired it into
  `desktop/harness/host.ts` so `handleEvent` captures the target of `write_file`,
  `str_replace` and `apply_patch` before the tool runs, and saved only changed files after each
  turn (including on error/abort) with a `checkpoint` event. Added protocol types, host methods
  `listCheckpoints`/`revertCheckpointFile`/`revertCheckpoint`, IPC handlers in `desktop/main.ts`
  and preload bridge calls. Renderer: `index.html` sidebar Checkpoints section,
  `renderer/app.js` list rendering and undo actions (disabled while a turn runs, refreshes the
  file panel), `renderer/styles.css` styles, and `renderer/mock.js` stand-in methods/event for
  browser preview. Checks: `cd desktop && bun test harness` -> 21 pass (5 new tests in
  `harness/__tests__/checkpoints.test.ts`: snapshot before edit and restore through a second
  host; whole-turn revert including a created file; no checkpoint for an unchanged write;
  conflict refusal leaves all files untouched; deleted-file restore). `bun run --cwd=desktop
  build` succeeded. Browser preview against `mock.js` (static server on 127.0.0.1): after a
  mocked turn the Checkpoints list showed the prompt, `Undo turn`, `src/server.ts`, `EDITED`
  and per-file `Undo`; per-file Undo removed the item and set status `Reverted src/server.ts`;
  Undo turn removed a checkpoint and set status `Reverted 1 file`; no console errors. Targeted
  `tsc` on the harness files showed only the known pre-existing `stableTypeOrdering`,
  `onUsage`/implicit-any in `host.ts` and missing `electron` types in `secure-store.ts`; the new
  files had no errors. Not viewed in a live Electron window; terminal-command side effects are
  not snapshotted.

- 2026-12-21 — `read_tool_output` display support. Checked both surfaces: the CLI had no
  component in `cli/src/components/tools/registry.ts`, so the call fell back to the raw
  JSON/YAML block with an empty collapsed preview; added
  `cli/src/components/tools/read-tool-output.tsx` (`ReadToolOutputComponent`), registered it in
  the registry, and covered it in `cli/src/components/tools/__tests__/read-tool-output.test.tsx`
  (5 pass): label `Read Output` with `<id> <field> @<offset>`, zero offset hidden, `(error)`
  shown when the result starts with `error:` or has a JSON `error` field. The desktop renderer
  (`desktop/renderer/app.js`) already gave the call the read icon (☰) and showed input and
  result in the card, so it did not treat it as unknown; added `read_tool_output` to
  `targetFor` so the card header also shows id/field/offset. Checks: UI test file 5 pass; CLI
  typecheck has only the known pre-existing errors; desktop renderer parsed and
  `bun run --cwd=desktop build` bundled it. Also refreshed the ignored local CLI agent bundle
  (`bun run --cwd=cli prebuild:agents`) and `desktop/dist` so the local base3 tool list
  includes `read_tool_output`. Not viewed in a live TUI or Electron window.

- 2026-12-21 — Ported 13 fixes from an Apache-2.0 coding-agent upstream (copy route; upstream
  `LICENSE` and `NOTICE` stayed untouched, every upstream brand name in copied text was
  replaced with the local name, and a final scan of all added lines found no forbidden name).
  One commit per change on branch `pullstack/upstream`, then fast-forwarded to `main`:
  (1) email masking in `common/src/util/mask-emails.ts` runs in linear time and is used by
  error diagnostics, sponsored summaries, the funnel builder and friction;
  (2) BYOK request bodies drop JSON Schema `pattern` strings that use Unicode property
  escapes (`common/src/util/json-schema-unicode-patterns.ts`, applied in
  `sdk/src/impl/byok-request.ts`);
  (3) `isByokModelIdRejection` folds whitespace runs before regex matching;
  (4) SSRF and pinned fetch report one refusal text for hosts without a public address and
  never print the resolved address;
  (5) shell-mismatch hints cover Git Bash tools that Windows lacks (`lsof`, `fuser`, `pkill`,
  `killall`, `python3`) and the Microsoft Store `python` placeholder (exit 49 or 9009);
  (6) agent-directory trust prompts print repository text as visible escapes;
  (7) Windows terminal commands default `PYTHONIOENCODING` to `utf-8`;
  (8) Windows Git Bash commands carry a unique env tag and a sweep ends leftover tagged
  processes after completion, timeout, abort and app exit;
  (9) think-tag stripping and streaming scans are linear time, a megabyte of `</think>` or
  unclosed `<think>` no longer blocks, and the parser holds a consolidated text event until
  the stream releases its held text;
  (10) MCP servers named with `<server>/<tool>` entries expose only those tools via
  `requestedMcpToolsByServer` and `isMcpToolAllowed`, enforced at load and call time;
  (11) a provider 400 refusal (`maximum context length` / `prompt is too long`) sets
  `contextTokenBaseline` to over budget so the next turn compacts first, and skips the
  post-stop summary;
  (12) `capUserImageHistory` trims old user image history for the model request without
  changing the stored uploads (restored history and steered messages);
  (13) `capToolResult` keeps the start and end of long command/search output in context,
  stores up to 200,000 chars per field for the newest 5 results in `AgentState.toolOutputs`,
  and adds the `read_tool_output` tool (`common/src/tools/params/tool/read-tool-output.ts`,
  handler `packages/agent-runtime/src/tools/handlers/tool/read-tool-output.ts`, registered in
  tool params, constants, dynamic-agent types, sponsored capability map and the base3 root
  agent; `report_task_check` was deliberately not ported). Checks per change: `bun test` on
  each touched test file passed; new tests for the hostile-input and allowlist cases were
  seen to fail before the fix. Final gates: typecheck of `agents`, `common`,
  `packages/agent-runtime`, `cli` and `sdk` (only the known pre-existing `stableTypeOrdering`
  and `common/src/desktop-cloud/buffy.test.ts` errors remain); the 8 failing tests under
  `common/src/ads/` are pre-existing environment/skill-version checks unrelated to the port.

- 2026-12-22 — Pullstack port of six features from an Apache-2.0 upstream snapshot (copy
  route; `LICENSE` and `NOTICE` untouched; upstream names replaced with local names). One
  commit per task on branch `pullstack/upstream`:
  (1) Antigravity setup import: `GEMINI.md`, always-on rules and `mcp_config.json` join
  Claude, Codex and Cursor in `/import`;
  (2) Desktop Settings > Import setup: scan local setup, review and select items, append
  instructions to the open folder's `AGENTS.md`, and add MCP servers without overwriting
  existing ones; skills, commands and hooks show as unavailable in desktop and hosted
  validators are stubbed out of the desktop bundle;
  (3) one-pass gzip for large request bodies (`common/src/util/zlib-one-pass.ts`), keeping
  the threshold, refusal cooldown and plain fallback;
  (4) shorter tool descriptions and consolidated progress/check guidance in base3, turn
  review and system reminders, with local wording and updated expectations;
  (5) refreshed thinker, web-researcher and projects-subagent prompts plus shared follow-up,
  skill and service-lookup guidance; older agent variants left in place;
  (6) CLI Tab/Shift-Tab outside menus is swallowed instead of toggling agent mode, and a new
  ask-user request remounts the form with clean selections.
  Checks: `bun test common/src/setup-import/setup-import.test.ts` 7 pass;
  `bun test common/src/util/__tests__/zlib-one-pass.test.ts` 3 pass;
  `bun test sdk/src/impl/__tests__/gzip-request-body.test.ts` 12 pass;
  `bun test common/src/tools/params` 49 pass; `bun test agents/__tests__/base3.test.ts` and
  `base3-fast.test.ts` 33 pass; `bun test agents/__tests__` 305 pass with one pre-existing
  base2 branding assertion failure; `bun test packages/agent-runtime/src/__tests__` 788 pass
  with one pre-existing missing `pg-pool` load failure; `bun test common/src/util/__tests__/system-reminder.test.ts`
  3 pass; `bun test cli/src/utils/__tests__/keyboard-actions.test.ts` 82 pass;
  `bun test cli/src/components/ask-user/__tests__/multiple-choice-form.test.ts` 31 pass;
  `bun test cli/src/components/__tests__/chat-input-bar.test.tsx` 6 pass (new clean-form test);
  `cd desktop && bun test harness` 83 pass; `bun run --cwd=desktop build` succeeded.
  Known pre-existing failures elsewhere: 22 in `cli/src/commands/__tests__` (product-name
  expectations, local proxy, init fixtures), one house-ad width budget test under
  `common/src/constants`, and the base2 branding assertion. Not viewed in a live Electron
  window. On 2026-12-22, by owner instruction, the history rewrite followed: all 13,787
  commits now use only `Nothin-gamer`, and banned words and attribution lines were removed
  from every commit message. The rewritten `main` (`3f3879a86`, tree
  `e65205cf690abdbddca3e3d8b056439e9aed7527`) and tag `v1.0.1` were force-pushed. Local
  cleanup then moved `main` and `v1.0.1` to the rewritten objects, deleted old branches and
  tags, expired reflogs, pruned unreachable objects, and removed the temporary scrub cache.
  Checks: 13,787 commits, one author/committer identity, 0 banned-word message lines,
  0 attribution lines, no unreachable objects, and remote refs match the local ones.

- 2026-12-08 — Local disk cleanup (worktree only, nothing removed from GitHub): deleted the
  ignored build leftovers that were only duplicating remote artifacts or rebuildable in
  minutes — `desktop/release/win-unpacked` (363 MB, electron-builder staging tree),
  `desktop/release/TurboCode-1.0.1-{Setup,Portable}.exe` plus its `.blockmap`,
  `builder-debug.yml` and `SHA256SUMS.txt` (223 MB; both `.exe` files and the checksum file
  are already published as release `v1.0.1`, and `bun run release` regenerates them), and
  `cli/bin/` (104 MB: the day-one compiled `turbocode.exe` plus `tree-sitter.wasm`; the
  released CLI is on the same GitHub release and `cli` rebuild restores it). ~690 MB freed;
  the disk had 11 GB free of 358 GB. Deliberately kept: `desktop/dist` (the smoke test and
  `electron .` load it), `sdk/dist` (the CLI and packages resolve the SDK package `main` to
  it), every `node_modules` (~730 MB; reinstalling would need another network download and
  would block work until it finished), and `.cloud-attachments` (0.1 MB). All deleted paths
  were confirmed ignored with `git check-ignore` before removal, so `git status` is still
  clean and no history changed. Verified after the cleanup: `desktop` smoke test printed
  `{"bridge":true,"drawn":true,"scripts":4}` and exited 0. One earlier attempt reported
  failure only because this machine was heavily loaded (several `du`/`tasklist` calls timed
  out) and the smoke run hit its own 20 s fail timer; a rerun on a quieter machine passed
  with an unmodified build.

- 2026-12-06 — M2/M3/M4/M5 sweep: settings can now edit a saved provider in place, probe for
  model ids and expose the provider's reasoning rungs; edits render as diffs; a file panel and
  a terminal pane were added; MCP servers can be saved and are merged into every run; failures
  are described in plain words; release docs and `SHA256SUMS.txt` exist. Checks: `bun test
  harness` 16 pass (host, workspace, terminal, MCP, errors, restart), bundler exit 0, smoke
  test exit 0 in the tree *and* from `release/win-unpacked`, checksums written for all three
  artifacts. Browser checks against the stand-in bridge: the file panel listed a project and
  opened a file, a mock edit drew a `+1 −0` diff, the terminal streamed two lines and exited
  0, and an MCP server added from the settings form appeared in its list. Still unverified
  anywhere: any live provider call, a real MCP server, and a restart during a running turn.

- 2026-12-06 — M3: the interface was built and reviewed in a browser against a stand-in
  bridge (no console errors, streaming text, markdown, code block and tool cards all drew at
  430px and 1200px). The smoke test now *asserts* the interface instead of only loading the
  window: it fails unless the preload bridge is live and the page has drawn a turn or the
  empty state. That assertion caught a real packaging bug — the bundler had frozen
  `__dirname` to this machine's checkout, so the app loaded a preload path that does not
  exist and silently fell back to demo data. `main.ts` now resolves everything through
  `app.getAppPath()`. Still unverified: a turn against a real endpoint, and reopening a
  saved conversation (the history renderer is written but has only seen scripted state).

- 2026-12-06 — M1: the app bundles (main + preload, harness inlined) and the
  smoke test exited 0 with the window, preload bridge, keychain store and
  renderer loaded. Harness checks in `desktop/` (`bun test harness`): 3 pass —
  boot, a connection vault round-trip that never exposes the key, and a full
  turn that streams text, runs `write_file` and leaves the file on disk. The
  provider was scripted; no live endpoint was contacted.

- 2026-12-06 — M0 recon: harness located, BYOK confirmed auth-free, secret store confirmed
  injectable, Node-compatibility confirmed, renderer absence confirmed. No source files were
  modified in this milestone apart from adding this document.

---

## 11. Open questions

1. **ChatGPT plan sign-in** — supported by the SDK but it is arguably not "bring your own
   key". Keep it as a third provider, or hide it to keep the product story clean?
2. **Auto-update** — ship an updater (needs a host for release metadata) or stay manual
   downloads only?
3. **Local-model defaults** — preconfigure Ollama at `http://127.0.0.1:11434/v1`, or require
   the user to type the endpoint?
4. **`.exe` flavour** — installer only, or installer plus portable, as the current shell does?
5. **Session storage location** — `%APPDATA%` via Electron `userData`, or alongside the
   project being worked on?

---

## 12. Ranked remaining follow-ups

Recorded 2026-12-22 after the audit candidates. None of these are started yet.

1. **Verify the desktop window live in Electron.** No interface change was seen in a running
   window. Candidate 12 made the window frameless, so a broken control would block minimize,
   maximize or close; also check window restore, focus rings, code-block Copy, dotfile rows
   and the Other box.
2. **Keep a live turn per conversation instead of blocking navigation.** Candidate 1 blocks
   New chat, thread open and delete while a turn runs (D26). Long turns block history work.
3. **Run one end-to-end pass with a real provider, a local model server, the packaged exe and
   the native dialogs.** Hosted rows in `PROVIDERS.md`, the packaged smoke test, the save
   dialog and open-in-editor were never exercised in this tree.
4. **Cap saved history growth.** Image bytes live inside thread files with no size or count
   cap, so long conversations slow list, search and open and grow the data folder.
5. **Remove parked `turbocode.com` strings from shared prompt copy in the bundle.** The
   desktop is local-only and those prompts still point at a dead domain.
6. **Close the durability gaps in recovery.** A crash before the first snapshot leaves no
   saved state, and terminal command side effects are not checkpointed.
7. **Fix the known failing repository checks.** base2 branding, missing `pg-pool`, house-ad
   width and 22 CLI tests fail now, so new breakage hides in the noise.
8. **Settle the open product questions in §11 when the owner decides.** Update channel,
   local-model defaults, installer flavour and session folder are choices, not defects.
