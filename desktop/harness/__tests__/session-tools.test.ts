import { expect, test } from 'bun:test'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { HarnessHost } from '../host'
import type { HarnessEvent } from '../protocol'
import { ThreadStore } from '../sessions'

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

const sourceHistory = [
  {
    role: 'user',
    content: [{ type: 'text', text: 'Fix the checkout bug' }],
    tags: ['USER_PROMPT'],
  },
  {
    role: 'assistant',
    content: [
      { type: 'text', text: 'I will inspect src/checkout.ts.' },
      {
        type: 'tool-call',
        toolCallId: 'call-1',
        toolName: 'read_files',
        input: { paths: ['src/checkout.ts'] },
      },
    ],
  },
  {
    role: 'tool',
    toolCallId: 'call-1',
    toolName: 'read_files',
    content: [{ type: 'json', value: { files: [{ path: 'src/checkout.ts' }] } }],
  },
  {
    role: 'assistant',
    content: [{ type: 'text', text: 'The total is never rounded. Fixed in src/checkout.ts.' }],
  },
  {
    role: 'user',
    content: [{ type: 'text', text: 'Add a test for the total' }],
    tags: ['USER_PROMPT'],
  },
  {
    role: 'assistant',
    content: [{ type: 'text', text: 'Added a test that covers the rounded total.' }],
  },
]

const sourceState = () =>
  ({
    output: { type: 'lastMessage', value: [] },
    traceSessionId: 'trace-source',
    inference: { source: 'byok', connectionId: 'c1', revision: 1, model: 'mock' },
    sessionState: {
      fileContext: { fileTree: [], fileTokenScores: {}, tokenCallers: {} },
      mainAgentState: {
        agentId: 'main-agent',
        agentType: null,
        agentContext: { plan: 'later work' },
        ancestorRunIds: [],
        subagents: [{ agentId: 'sub' }],
        childRunIds: ['child'],
        messageHistory: sourceHistory,
        lastActivityAt: 1,
        stepsRemaining: 12,
        creditsUsed: 3,
        directCreditsUsed: 1,
        output: { old: true },
        systemPrompt: 'sys',
        toolDefinitions: {},
        contextTokenCount: 8000,
        contextTokenBaseline: { model: 'mock', tokens: 8000, estimatedTokens: 5000 },
        compactionSummary: {
          text: 'old summary',
          coveredMessages: 3,
          anchor: 'x',
          createdAt: 1,
        },
        toolOutputs: { 'call-1': { body: 'old' } },
        pendingCompactionTelemetry: { id: 'pending', trigger: 'manual' },
      },
    },
  }) as any

const makeHost = async () => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'turbocode-sessions-'))
  const workspace = await mkdtemp(path.join(tmpdir(), 'turbocode-ws-'))
  const events: HarnessEvent[] = []
  const host = new HarnessHost({
    dataDir,
    emit: (event) => events.push(event),
    secretStore: memorySecrets(),
  })
  const store = new ThreadStore(path.join(dataDir, 'sessions'))
  const record = await store.create({ title: 'Checkout fix', cwd: workspace })
  await store.save(record.id, sourceState(), { cwd: workspace })
  return { host, store, record, workspace, events }
}

test('searchThreads matches titles and message text across saved conversations', async () => {
  const ctx = await makeHost()
  const other = await ctx.store.create({ title: 'Deploy notes', cwd: ctx.workspace })
  await ctx.store.save(
    other.id,
    {
      output: { type: 'lastMessage', value: [] },
      traceSessionId: 'trace-other',
      sessionState: {
        fileContext: {},
        mainAgentState: {
          messageHistory: [
            { role: 'user', content: [{ type: 'text', text: 'How do releases work?' }] },
            { role: 'assistant', content: [{ type: 'text', text: 'Run the release script.' }] },
          ],
        },
      },
    } as any,
    { cwd: ctx.workspace },
  )

  expect(await ctx.host.searchThreads({ query: '   ' })).toEqual([])

  const title = await ctx.host.searchThreads({ query: 'checkout' })
  expect(title).toHaveLength(1)
  expect(title[0]).toMatchObject({
    threadId: ctx.record.id,
    title: 'Checkout fix',
    titleMatch: true,
    matchedMessages: 3,
    messageIndex: 0,
    role: 'user',
  })
  expect(title[0].snippet).toContain('Fix the checkout bug')
  expect(title[0].messageCount).toBe(6)

  const answer = await ctx.host.searchThreads({ query: 'ROUNDED' })
  expect(answer).toHaveLength(1)
  expect(answer[0]).toMatchObject({
    titleMatch: false,
    matchedMessages: 2,
    messageIndex: 3,
    role: 'assistant',
  })
  expect(answer[0].snippet).toContain('rounded')

  const release = await ctx.host.searchThreads({ query: 'release script' })
  expect(release).toHaveLength(1)
  expect(release[0].threadId).toBe(other.id)
  expect(release[0].snippet).toContain('release script')

  expect(await ctx.host.searchThreads({ query: 'nothing like this' })).toEqual([])
  expect(await ctx.host.searchThreads({ query: 'checkout', limit: 1 })).toHaveLength(1)
  expect(await ctx.host.searchThreads({ query: 'checkout', limit: 0 })).toHaveLength(1)
})

test('exportThread builds Markdown and JSON exports', async () => {
  const ctx = await makeHost()

  const markdown = await ctx.host.exportThread({
    threadId: ctx.record.id,
    format: 'markdown',
  })
  expect(markdown.filename).toBe('Checkout-fix.md')
  expect(markdown.format).toBe('markdown')
  expect(markdown.content).toContain('# Checkout fix')
  expect(markdown.content).toContain('## User')
  expect(markdown.content).toContain('Fix the checkout bug')
  expect(markdown.content).toContain('## Assistant')
  expect(markdown.content).toContain('I will inspect src/checkout.ts.')
  expect(markdown.content).toContain('**Tool call:** `read_files`')
  expect(markdown.content).toContain('### Tool result: `read_files`')
  expect(markdown.content).toContain('Added a test that covers the rounded total.')

  const json = await ctx.host.exportThread({ threadId: ctx.record.id, format: 'json' })
  expect(json.filename).toBe('Checkout-fix.json')
  const parsed = JSON.parse(json.content)
  expect(parsed.title).toBe('Checkout fix')
  expect(parsed.messageCount).toBe(6)
  expect(parsed.messages).toHaveLength(6)
  expect(parsed.messages[0].content[0].text).toBe('Fix the checkout bug')

  await expect(
    ctx.host.exportThread({ threadId: 'missing-thread', format: 'markdown' }),
  ).rejects.toThrow(/no longer exists/i)
})

test('branchThread copies history at a safe boundary and resets turn state', async () => {
  const ctx = await makeHost()

  const replyBranch = await ctx.host.branchThread({
    threadId: ctx.record.id,
    messageIndex: 3,
    includeMessage: true,
  })
  expect(replyBranch.title).toBe('Branch: Checkout fix')
  const loadedReply = await ctx.host.loadThread({ threadId: replyBranch.threadId })
  expect(loadedReply.runState?.output).toEqual({ type: 'lastMessage', value: [] })
  expect(loadedReply.contextTokens).toBe(0)
  const main = loadedReply.runState!.sessionState!.mainAgentState
  expect(main.messageHistory).toHaveLength(4)
  expect(main.messageHistory[3].content[0].text).toContain('Fixed in src/checkout.ts.')
  expect(main.contextTokenCount).toBe(0)
  expect(main.contextTokenBaseline).toBeUndefined()
  expect(main.compactionSummary).toBeUndefined()
  expect(main.toolOutputs).toBeUndefined()
  expect(main.pendingCompactionTelemetry).toBeUndefined()
  expect(main.agentContext).toEqual({})
  expect(main.subagents).toEqual([])
  expect(main.childRunIds).toEqual([])
  expect(main.stepsRemaining).toBe(600)
  expect(main.output).toBeUndefined()

  const promptBranch = await ctx.host.branchThread({
    threadId: ctx.record.id,
    messageIndex: 4,
    includeMessage: false,
  })
  const loadedPrompt = await ctx.host.loadThread({ threadId: promptBranch.threadId })
  expect(loadedPrompt.runState?.sessionState?.mainAgentState.messageHistory).toHaveLength(4)

  const emptyBranch = await ctx.host.branchThread({
    threadId: ctx.record.id,
    messageIndex: 0,
    includeMessage: false,
  })
  const loadedEmpty = await ctx.host.loadThread({ threadId: emptyBranch.threadId })
  expect(loadedEmpty.runState?.sessionState?.mainAgentState.messageHistory).toEqual([])

  const threads = await ctx.host.listThreads()
  expect(threads.map((thread) => thread.title)).toContain('Branch: Checkout fix')
  expect(threads).toHaveLength(4)

  await expect(
    ctx.host.branchThread({ threadId: ctx.record.id, messageIndex: 99, includeMessage: true }),
  ).rejects.toThrow(/not in this conversation/i)
  await expect(
    ctx.host.branchThread({ threadId: ctx.record.id, messageIndex: 1, includeMessage: true }),
  ).rejects.toThrow(/unfinished tool step/i)
})

test('watchFiles reports external file changes and dispose stops the watcher', async () => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'turbocode-watch-data-'))
  const workspace = await mkdtemp(path.join(tmpdir(), 'turbocode-watch-ws-'))
  await writeFile(path.join(workspace, 'first.txt'), 'one')
  const events: HarnessEvent[] = []
  const host = new HarnessHost({
    dataDir,
    emit: (event) => events.push(event),
    secretStore: memorySecrets(),
  })

  try {
    await host.watchFiles({ cwd: workspace })
    await new Promise((resolve) => setTimeout(resolve, 80))
    await writeFile(path.join(workspace, 'outside.txt'), 'changed outside')
    const deadline = Date.now() + 5000
    while (Date.now() < deadline && !events.some((event) => event.type === 'files-changed')) {
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    const changed = events.find((event) => event.type === 'files-changed')
    expect(changed).toBeDefined()
    if (changed?.type === 'files-changed') {
      expect(path.resolve(changed.cwd)).toBe(path.resolve(workspace))
    }
  } finally {
    host.dispose()
  }

  const countAfterDispose = events.length
  await writeFile(path.join(workspace, 'after.txt'), 'after close')
  await new Promise((resolve) => setTimeout(resolve, 300))
  expect(events.length).toBe(countAfterDispose)
}, 10_000)
