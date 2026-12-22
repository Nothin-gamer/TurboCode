import { afterAll, expect, test } from 'bun:test'

const realFetch = globalThis.fetch
afterAll(() => {
  globalThis.fetch = realFetch
})
import { mkdir, mkdtemp, readFile, realpath, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { HarnessHost } from '../host'
import type { HarnessEvent } from '../protocol'

test('host boots with empty stores', async () => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'turbocode-host-'))
  const host = new HarnessHost({ dataDir, emit: () => {} })
  expect(await host.listConnections()).toEqual([])
  expect(await host.listThreads()).toEqual([])
})

const memorySecrets = () => {
  const values = new Map<string, string>()
  return {
    get: async (reference: string) => values.get(reference),
    set: async (reference: string, value: string) => {
      values.set(reference, value)
    },
    delete: async (reference: string) => {
      values.delete(reference)
    },
  }
}

test('saves and removes a provider connection', async () => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'turbocode-conn-'))
  const host = new HarnessHost({ dataDir, emit: () => {}, secretStore: memorySecrets() })
  const created = await host.addConnection({
    name: 'Local',
    provider: 'openai-compatible',
    model: 'qwen',
    baseUrl: 'http://127.0.0.1:11434/v1',
    apiKey: 'secret-value',
  })
  const listed = await host.listConnections()
  expect(listed.map((c) => c.id)).toEqual([created.id])
  expect(JSON.stringify(listed)).not.toContain('secret-value')
  await host.removeConnection({ id: created.id, revision: created.revision })
  expect(await host.listConnections()).toEqual([])
})

test('adds an OpenAI-compatible provider with a blank API key', async () => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'turbocode-local-key-'))
  const host = new HarnessHost({ dataDir, emit: () => {}, secretStore: memorySecrets() })
  const created = await host.addConnection({
    name: 'Local Ollama',
    provider: 'openai-compatible',
    model: 'qwen',
    baseUrl: 'http://127.0.0.1:11434/v1',
    apiKey: '   ',
  })
  expect(created.name).toBe('Local Ollama')
  expect((await host.listConnections()).map((item) => item.id)).toEqual([created.id])
  await expect(
    host.addConnection({
      name: 'Remote',
      provider: 'openrouter',
      model: 'qwen',
      apiKey: '   ',
    }),
  ).rejects.toThrow('API key')
})

const sse = (b: unknown) =>
  new Response('data: ' + JSON.stringify(b) + '\n\ndata: [DONE]\n\n', {
    headers: { 'content-type': 'text/event-stream' },
  })

const toolCallChunk = (name: string, input: unknown) =>
  sse({
    id: 'step-1',
    object: 'chat.completion.chunk',
    created: 1,
    model: 'mock',
    choices: [
      {
        index: 0,
        delta: {
          role: 'assistant',
          tool_calls: [
            {
              index: 0,
              id: 'call-1',
              type: 'function',
              function: { name, arguments: JSON.stringify(input) },
            },
          ],
        },
        finish_reason: 'tool_calls',
      },
    ],
  })

const textChunk = (text: string) =>
  sse({
    id: 'step-2',
    object: 'chat.completion.chunk',
    created: 1,
    model: 'mock',
    choices: [
      {
        index: 0,
        delta: { role: 'assistant', content: text },
        finish_reason: 'stop',
      },
    ],
  })

test('runs a turn, streams text and writes a file', async () => {
  const workspace = await mkdtemp(path.join(tmpdir(), 'turbocode-ws-'))
  const dataDir = await mkdtemp(path.join(tmpdir(), 'turbocode-run-'))
  const events: HarnessEvent[] = []
  let requests = 0
  globalThis.fetch = (async () => {
    requests += 1
    return requests === 1
      ? toolCallChunk('write_file', {
          path: 'note.txt',
          instructions: 'Create the file.',
          content: 'hello from the harness',
        })
      : textChunk('Wrote note.txt.')
  }) as unknown as typeof fetch

  const host = new HarnessHost({
    dataDir,
    emit: (event) => events.push(event),
    secretStore: memorySecrets(),
  })
  const connection = await host.addConnection({
    name: 'Mock',
    provider: 'openai-compatible',
    model: 'mock',
    baseUrl: 'http://127.0.0.1:9/v1',
    apiKey: 'mock-key',
  })

  const result = await host.runTurn({
    prompt: 'Create note.txt.',
    connectionId: connection.id,
    cwd: workspace,
  })

  expect(result.output.type).not.toBe('error')
  expect(await readFile(path.join(workspace, 'note.txt'), 'utf8')).toBe(
    'hello from the harness',
  )
  const streamed = events
    .filter((event) => event.type === 'text-delta')
    .map((event) => (event as { text: string }).text)
    .join('')
  expect(streamed).toContain('Wrote note.txt.')
  expect(JSON.stringify(events)).toContain('write_file')
  expect((await host.listThreads()).length).toBe(1)
}, 30_000)

test('updates a saved connection in place and reports its effort rungs', async () => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'turbocode-edit-'))
  const host = new HarnessHost({ dataDir, emit: () => {}, secretStore: memorySecrets() })
  const created = await host.addConnection({
    name: 'Local',
    provider: 'openai-compatible',
    model: 'qwen',
    baseUrl: 'http://127.0.0.1:11434/v1',
    apiKey: 'secret-value',
  })

  const updated = await host.updateConnection({
    id: created.id,
    revision: created.revision,
    patch: { name: 'Local (edited)', model: 'qwen2.5-coder', contextWindow: 32768 },
  })

  expect(updated.id).toBe(created.id)
  expect(updated.revision).toBe(created.revision + 1)
  expect(updated.name).toBe('Local (edited)')
  expect(updated.model).toBe('qwen2.5-coder')
  expect(updated.contextWindow).toBe(32768)
  // The endpoint and the credential survive an edit that mentions neither.
  expect(updated.baseUrl).toBe('http://127.0.0.1:11434/v1')

  const listed = await host.listConnections()
  expect(listed).toHaveLength(1)
  expect(listed[0]!.model).toBe('qwen2.5-coder')
  expect(JSON.stringify(listed)).not.toContain('secret-value')

  // Moving an entry to another endpoint needs the credential again.
  await expect(
    host.updateConnection({
      id: created.id,
      revision: updated.revision,
      patch: { baseUrl: 'http://127.0.0.1:1234/v1' },
    }),
  ).rejects.toThrow(/credential/i)

  expect(await host.reasoningEfforts({ provider: 'openai-compatible' })).toEqual([
    'low',
    'medium',
    'high',
  ])
  expect(await host.reasoningEfforts({ provider: 'chatgpt' })).toContain('ultra')
})

test('a finished conversation survives a restart', async () => {
  const workspace = await mkdtemp(path.join(tmpdir(), 'turbocode-ws-'))
  const dataDir = await mkdtemp(path.join(tmpdir(), 'turbocode-restart-'))

  globalThis.fetch = (async () =>
    textChunk('The answer is in src/index.ts.')) as unknown as typeof fetch

  const first = new HarnessHost({
    dataDir,
    emit: () => {},
    secretStore: memorySecrets(),
  })
  const connection = await first.addConnection({
    name: 'Mock',
    provider: 'openai-compatible',
    model: 'mock',
    baseUrl: 'http://127.0.0.1:9/v1',
    apiKey: 'mock-key',
  })
  const result = await first.runTurn({
    prompt: 'Where is the answer?',
    connectionId: connection.id,
    cwd: workspace,
  })

  // A second host with the same data directory is what a relaunch looks like.
  const second = new HarnessHost({
    dataDir,
    emit: () => {},
    secretStore: memorySecrets(),
  })
  const threads = await second.listThreads()
  expect(threads).toHaveLength(1)
  expect(threads[0]!.id).toBe(result.threadId)
  expect(threads[0]!.messageCount).toBeGreaterThan(0)
  expect(threads[0]!.interrupted).toBe(false)

  const loaded = await second.loadThread({ threadId: result.threadId })
  expect(loaded.interrupted).toBe(false)
  expect(JSON.stringify(loaded.runState?.sessionState)).toContain('The answer is in src/index.ts.')
}, 30_000)

test('ask_user pauses the turn, accepts an answer and passes it back to the provider', async () => {
  const workspace = await mkdtemp(path.join(tmpdir(), 'turbocode-ask-ws-'))
  const dataDir = await mkdtemp(path.join(tmpdir(), 'turbocode-ask-data-'))
  const events: HarnessEvent[] = []
  const requestBodies: string[] = []
  let requests = 0
  globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
    requests += 1
    if (typeof init?.body === 'string') requestBodies.push(init.body)
    return requests === 1
      ? toolCallChunk('ask_user', {
          questions: [
            {
              header: 'Auth',
              question: 'Which auth method?',
              options: [{ label: 'JWT tokens' }, { label: 'Session cookies' }],
            },
          ],
        })
      : textChunk('Using session cookies.')
  }) as unknown as typeof fetch

  const host = new HarnessHost({
    dataDir,
    emit: (event) => events.push(event),
    secretStore: memorySecrets(),
  })
  const connection = await host.addConnection({
    name: 'Mock',
    provider: 'openai-compatible',
    model: 'mock',
    baseUrl: 'http://127.0.0.1:9/v1',
    apiKey: 'mock-key',
  })

  const running = host.runTurn({
    prompt: 'Ask which auth to use.',
    connectionId: connection.id,
    cwd: workspace,
  })
  let askEvent: Extract<HarnessEvent, { type: 'ask-user' }> | undefined
  for (let tries = 0; tries < 200 && !askEvent; tries += 1) {
    askEvent = events.find(
      (event): event is Extract<HarnessEvent, { type: 'ask-user' }> =>
        event.type === 'ask-user',
    )
    if (!askEvent) await new Promise((resolve) => setTimeout(resolve, 10))
  }
  expect(askEvent).toBeDefined()
  expect(askEvent!.questions[0]!.question).toBe('Which auth method?')
  await expect(
    host.answerAskUser({ requestId: 'missing', skipped: true }),
  ).rejects.toThrow(/no longer waiting/i)

  await host.answerAskUser({
    requestId: askEvent!.requestId,
    answers: [{ questionIndex: 0, selectedOption: 'Session cookies' }],
  })
  const result = await running
  expect(result.output.type).not.toBe('error')
  expect(requests).toBe(2)
  expect(requestBodies.at(-1) ?? '').toContain('Session cookies')
  expect(requestBodies.at(-1) ?? '').toContain('Which auth method?')
  expect(
    events.some(
      (event) => event.type === 'ask-user-closed' && event.requestId === askEvent!.requestId,
    ),
  ).toBe(true)
}, 30_000)

test('rejects a second turn for a running conversation and keeps the first', async () => {
  const workspace = await mkdtemp(path.join(tmpdir(), 'turbocode-overlap-ws-'))
  const dataDir = await mkdtemp(path.join(tmpdir(), 'turbocode-overlap-'))
  const events: HarnessEvent[] = []
  let signal: AbortSignal | null = null
  let releaseStarted!: () => void
  const startGate = new Promise<void>((resolve) => {
    releaseStarted = resolve
  })
  const host = new HarnessHost({
    dataDir,
    emit: (event) => events.push(event),
    secretStore: memorySecrets(),
    createClient: () =>
      ({
        run: async (input: any) => {
          signal = input.signal
          releaseStarted()
          return await new Promise((_resolve, reject) => {
            input.signal.addEventListener('abort', () =>
              reject(new Error('Stopped by the user.')),
            )
          })
        },
      }) as any,
  })
  const connection = await host.addConnection({
    name: 'Mock',
    provider: 'openai-compatible',
    model: 'mock',
    baseUrl: 'http://127.0.0.1:9/v1',
    apiKey: 'mock-key',
  })

  const first = host.runTurn({
    prompt: 'Long turn',
    connectionId: connection.id,
    cwd: workspace,
  })
  await startGate
  const started = events.find((event) => event.type === 'turn-start')
  expect(started?.type).toBe('turn-start')
  const threadId = started?.type === 'turn-start' ? started.threadId : ''
  await expect(
    host.runTurn({
      threadId,
      prompt: 'Second turn',
      connectionId: connection.id,
      cwd: workspace,
    }),
  ).rejects.toThrow(/already running/i)
  expect(signal?.aborted).toBe(false)

  host.stop(threadId)
  const result = await first
  expect(result.output.type).toBe('error')
  expect(signal?.aborted).toBe(true)
  expect(host.isRunning(threadId)).toBe(false)
})

test('dispose aborts active turns and releases a waiting question', async () => {
  const workspace = await mkdtemp(path.join(tmpdir(), 'turbocode-dispose-ws-'))
  const dataDir = await mkdtemp(path.join(tmpdir(), 'turbocode-dispose-'))
  const events: HarnessEvent[] = []
  let signal: AbortSignal | null = null
  let answer: Promise<any> | null = null
  const host = new HarnessHost({
    dataDir,
    emit: (event) => events.push(event),
    secretStore: memorySecrets(),
    createClient: (options) =>
      ({
        run: async (input: any) => {
          signal = input.signal
          answer = (options as any).overrideTools?.ask_user(
            {
              questions: [
                { question: 'Pick one', options: [{ label: 'A' }] },
              ],
            },
            { toolCallId: 'ask-1' },
          )
          await answer
          if (input.signal.aborted) throw new Error('closed')
          return {
            output: { type: 'lastMessage', value: [] },
            traceSessionId: 'trace-dispose',
          }
        },
      }) as any,
  })
  const connection = await host.addConnection({
    name: 'Mock',
    provider: 'openai-compatible',
    model: 'mock',
    baseUrl: 'http://127.0.0.1:9/v1',
    apiKey: 'mock-key',
  })

  const running = host.runTurn({
    prompt: 'Ask first',
    connectionId: connection.id,
    cwd: workspace,
  })
  let askEvent: Extract<HarnessEvent, { type: 'ask-user' }> | undefined
  for (let tries = 0; tries < 200 && !askEvent; tries += 1) {
    askEvent = events.find(
      (event): event is Extract<HarnessEvent, { type: 'ask-user' }> =>
        event.type === 'ask-user',
    )
    if (!askEvent) await new Promise((resolve) => setTimeout(resolve, 10))
  }
  expect(askEvent).toBeDefined()
  expect(host.isRunning(askEvent!.threadId)).toBe(true)

  host.dispose()
  const result = await running
  expect(signal?.aborted).toBe(true)
  expect(await answer).toEqual([{ type: 'json', value: { skipped: true } }])
  expect(
    events.some(
      (event) =>
        event.type === 'ask-user-closed' && event.requestId === askEvent!.requestId,
    ),
  ).toBe(true)
  expect(result.output.type).toBe('error')
  expect(host.isRunning(askEvent!.threadId)).toBe(false)
})

test('binds a conversation to its folder and reports it in thread views', async () => {
  const workspace = await mkdtemp(path.join(tmpdir(), 'turbocode-bind-ws-'))
  const other = await mkdtemp(path.join(tmpdir(), 'turbocode-bind-other-'))
  const dataDir = await mkdtemp(path.join(tmpdir(), 'turbocode-bind-'))
  const events: HarnessEvent[] = []
  const host = new HarnessHost({
    dataDir,
    emit: (event) => events.push(event),
    secretStore: memorySecrets(),
    createClient: () =>
      ({
        run: async () => ({
          output: { type: 'lastMessage', value: ['Done.'] },
          traceSessionId: 'trace-bind',
        }),
      }) as any,
  })
  const connection = await host.addConnection({
    name: 'Mock',
    provider: 'openai-compatible',
    model: 'mock',
    baseUrl: 'http://127.0.0.1:9/v1',
    apiKey: 'mock-key',
  })

  const first = await host.runTurn({
    prompt: 'Bind this folder',
    connectionId: connection.id,
    cwd: workspace,
  })
  const threads = await host.listThreads()
  expect(threads[0]!.cwd).toBe(workspace)
  const loaded = await host.loadThread({ threadId: first.threadId })
  expect(loaded.cwd).toBe(workspace)

  await expect(
    host.runTurn({
      threadId: first.threadId,
      prompt: 'Wrong folder',
      connectionId: connection.id,
      cwd: other,
    }),
  ).rejects.toThrow(/belongs to/i)
  expect((await host.listThreads())[0]!.cwd).toBe(workspace)

  const again = await host.runTurn({
    threadId: first.threadId,
    prompt: 'Same folder',
    connectionId: connection.id,
    cwd: workspace,
  })
  expect(again.output.type).toBe('lastMessage')
  expect((await host.listThreads())[0]!.cwd).toBe(workspace)
  expect(
    events.filter((event) => event.type === 'turn-start').length,
  ).toBe(2)
})

test('desktop setup import scans local app settings and imports instructions and MCP servers', async () => {
  const home = await realpath(await mkdtemp(path.join(tmpdir(), 'turbocode-import-home-')))
  const workspace = await mkdtemp(path.join(tmpdir(), 'turbocode-import-ws-'))
  const dataDir = await mkdtemp(path.join(tmpdir(), 'turbocode-import-data-'))
  const geminiDir = path.join(home, '.gemini')
  const antigravityDir = path.join(geminiDir, 'config')
  await mkdir(path.join(antigravityDir, 'rules'), { recursive: true })
  await mkdir(geminiDir, { recursive: true })
  await writeFile(path.join(geminiDir, 'GEMINI.md'), 'Use concise replies')
  await writeFile(
    path.join(antigravityDir, 'rules', 'style.md'),
    '---\ntrigger: always_on\n---\nPrefer small functions',
  )
  await writeFile(
    path.join(antigravityDir, 'mcp_config.json'),
    JSON.stringify({
      mcpServers: { notes: { command: 'notes-mcp', args: ['--quiet'] } },
    }),
  )

  const host = new HarnessHost({
    dataDir,
    emit: () => {},
    secretStore: memorySecrets(),
    setupImportRoots: {
      home,
      claudeDir: path.join(home, '.claude'),
      codexDir: path.join(home, '.codex'),
      cursorDir: path.join(home, '.cursor'),
      antigravityDir,
      geminiDir,
    },
  })
  const scan = await host.scanSetupImport()
  const gemini = scan.items.find((item) => item.displayName === 'GEMINI.md')
  const rule = scan.items.find((item) => item.displayName === 'style.md')
  const mcp = scan.items.find(
    (item) => item.kind === 'mcp' && item.displayName === 'notes',
  )
  expect(gemini?.status).toBe('available')
  expect(rule?.status).toBe('available')
  expect(mcp?.status).toBe('available')

  const applied = await host.applySetupImport({
    ids: [gemini!.id, rule!.id, mcp!.id],
    cwd: workspace,
  })
  expect(applied.results.map((result) => result.status)).toEqual([
    'imported',
    'imported',
    'imported',
  ])
  const instructions = await readFile(path.join(workspace, 'AGENTS.md'), 'utf8')
  expect(instructions).toContain('Use concise replies')
  expect(instructions).toContain('Prefer small functions')
  const servers = await host.listMcpServers()
  expect(servers.some((server) => server.name === 'notes' && server.command === 'notes-mcp')).toBe(
    true,
  )

  const repeated = await host.applySetupImport({
    ids: [gemini!.id, mcp!.id],
    cwd: workspace,
  })
  expect(repeated.results.map((result) => result.status)).toEqual([
    'unchanged',
    'unchanged',
  ])

  await writeFile(
    path.join(antigravityDir, 'mcp_config.json'),
    JSON.stringify({ mcpServers: { notes: { command: 'other-mcp' } } }),
  )
  const rescanned = await host.scanSetupImport()
  const changedMcp = rescanned.items.find(
    (item) => item.kind === 'mcp' && item.displayName === 'notes',
  )
  const conflict = await host.applySetupImport({
    ids: [changedMcp!.id],
    cwd: workspace,
  })
  expect(conflict.results[0]?.status).toBe('conflict')
  const kept = await host.listMcpServers()
  expect(kept.find((server) => server.name === 'notes')?.command).toBe('notes-mcp')
})


