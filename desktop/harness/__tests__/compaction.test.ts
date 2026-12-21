import { afterAll, expect, test } from 'bun:test'

const realFetch = globalThis.fetch
afterAll(() => {
  globalThis.fetch = realFetch
})
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { COMPACTION_SUMMARY_PROMPT_OPENING } from '../../../common/src/constants/compaction-summary'
import { HarnessHost } from '../host'
import type { HarnessEvent } from '../protocol'

import type { AgentDefinition } from '../../../common/src/templates/initial-agents-dir/types/agent-definition'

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

const sse = (body: unknown) =>
  new Response('data: ' + JSON.stringify(body) + '\n\ndata: [DONE]\n\n', {
    headers: { 'content-type': 'text/event-stream' },
  })

const sseUsage = (prompt: number, completion: number) => ({
  prompt_tokens: prompt,
  completion_tokens: completion,
  total_tokens: prompt + completion,
})

const toolCallChunk = (
  name: string,
  input: unknown,
  usage: ReturnType<typeof sseUsage>,
) =>
  sse({
    id: 'step-1',
    object: 'chat.completion.chunk',
    created: 1,
    model: 'mock',
    usage,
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

const textChunk = (
  text: string,
  usage: ReturnType<typeof sseUsage>,
) =>
  sse({
    id: 'step-2',
    object: 'chat.completion.chunk',
    created: 1,
    model: 'mock',
    usage,
    choices: [
      {
        index: 0,
        delta: { role: 'assistant', content: text },
        finish_reason: 'stop',
      },
    ],
  })

const smallAgent: AgentDefinition = {
  id: 'compaction-test',
  displayName: 'Compaction test',
  model: 'ignored-by-byok',
  toolNames: ['read_files'],
  systemPrompt: 'Read the file the user names, then answer in one short sentence.',
}

test(
  'a multi-step turn with a small window compacts older history and reports context use',
  async () => {
    const workspace = await mkdtemp(path.join(tmpdir(), 'turbocode-compact-ws-'))
    const dataDir = await mkdtemp(path.join(tmpdir(), 'turbocode-compact-data-'))
    await writeFile(
      path.join(workspace, 'notes.ts'),
      "export const marker = 'RAW_NOTES_MARKER'\n",
      'utf8',
    )

    const events: HarnessEvent[] = []
    const host = new HarnessHost({
      dataDir,
      emit: (event) => events.push(event),
      secretStore: memorySecrets(),
      agentDefinitions: [smallAgent],
      agentId: smallAgent.id,
    })
    const connection = await host.addConnection({
      name: 'Small window',
      provider: 'openai-compatible',
      model: 'mock',
      baseUrl: 'http://127.0.0.1:9/v1',
      apiKey: 'mock-key',
      contextWindow: 6000,
      maxOutputTokens: 1000,
    })

    // A 6,000-token window with 1,000 reserved for output leaves a 4,500-token
    // budget; automatic compaction starts at 80% of it, 3,600 tokens.
    expect(connection.effectiveContextWindow).toBe(6000)
    expect(connection.compactionAt).toBe(3600)

    let workCalls = 0
    let summaryCalls = 0
    const workBodies: Array<{ messages?: unknown }> = []

    globalThis.fetch = (async (_input: unknown, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        messages?: unknown[]
      }
      if (
        JSON.stringify(body.messages?.at(-1) ?? '').includes(
          COMPACTION_SUMMARY_PROMPT_OPENING,
        )
      ) {
        summaryCalls += 1
        return sse({
          id: `summary-${summaryCalls}`,
          object: 'chat.completion.chunk',
          created: 1,
          model: 'mock',
          choices: [
            {
              index: 0,
              delta: {
                content:
                  '## Objective\n- Read notes.ts and answer the question.\n\n' +
                  '## Work State\n### Completed\n' +
                  '- Read the file notes.ts and confirmed its contents.\n'.repeat(6) +
                  '\n## Relevant Files\n- notes.ts: the file the user asked about.\n\n' +
                  '## Next Move\n1. Answer the user in one short sentence.\n\n' +
                  '## Latest Exchange\n- The user asked to read notes.ts and answer.',
              },
              finish_reason: 'stop',
            },
          ],
        })
      }

      workCalls += 1
      workBodies.push(body)
      if (workCalls === 1) {
        return toolCallChunk(
          'read_files',
          { paths: ['notes.ts'] },
          sseUsage(3700, 60),
        )
      }
      return textChunk('Done after compaction.', sseUsage(1400, 40))
    }) as unknown as typeof fetch

    const result = await host.runTurn({
      prompt: 'Read notes.ts and answer.',
      connectionId: connection.id,
      cwd: workspace,
    })

    expect(result.output.type).not.toBe('error')
    expect(workCalls).toBeGreaterThanOrEqual(2)
    expect(summaryCalls).toBeGreaterThanOrEqual(1)

    const starts = events.filter(
      (event): event is Extract<HarnessEvent, { type: 'compaction-start' }> =>
        event.type === 'compaction-start',
    )
    const receipts = events
      .map((event, index) => ({ event, index }))
      .filter(
        (
          entry,
        ): entry is {
          event: Extract<HarnessEvent, { type: 'compaction' }>
          index: number
        } => entry.event.type === 'compaction',
      )
    const ends = events
      .map((event, index) => ({ event, index }))
      .filter(
        (
          entry,
        ): entry is {
          event: Extract<HarnessEvent, { type: 'compaction-end' }>
          index: number
        } => entry.event.type === 'compaction-end',
      )

    expect(receipts.length).toBeGreaterThanOrEqual(1)
    const receipt = receipts[0]!
    expect(receipt.event.data.trigger).toBe('context_limit')
    expect(receipt.event.data.thresholdTokens).toBe(3600)
    expect(receipt.event.data.preTokens).toBe(3760)
    // The lifecycle is balanced and the receipt lands between start and end.
    expect(starts.length).toBeGreaterThanOrEqual(1)
    expect(ends).toHaveLength(starts.length)
    expect(starts[0]!.type).toBe('compaction-start')
    expect(starts[0]!.type === 'compaction-start' && starts[0]!.trigger).toBe(
      'context_limit',
    )
    const startIndex = events.findIndex(
      (event) => event.type === 'compaction-start',
    )
    const endIndex = events.findIndex((event) => event.type === 'compaction-end')
    expect(startIndex).toBeGreaterThanOrEqual(0)
    expect(startIndex).toBeLessThan(receipt.index)
    expect(receipt.index).toBeLessThan(endIndex)

    // The request after compaction carries the summary and not the raw tool
    // result the earlier history held.
    expect(workBodies.length).toBeGreaterThanOrEqual(2)
    const afterCompaction = JSON.stringify(workBodies[1]?.messages ?? [])
    expect(afterCompaction).toContain('## Objective')
    expect(afterCompaction).not.toContain('RAW_NOTES_MARKER')

    // The finished state carries a context reading below the window, and the
    // same reading is returned when the conversation is loaded again.
    expect(typeof result.contextTokens).toBe('number')
    expect(result.contextTokens!).toBeGreaterThan(0)
    expect(result.contextTokens!).toBeLessThanOrEqual(6000)
    const loaded = await host.loadThread({ threadId: result.threadId })
    expect(loaded.contextTokens).toBe(result.contextTokens)
    expect(JSON.stringify(loaded.runState?.sessionState)).toContain(
      'Done after compaction.',
    )

    // Provider usage events reached the host for both root requests, so the
    // window can show the step from 3,760 tokens to 1,440 after shortening.
    const usageEvents = events
      .filter(
        (event): event is Extract<HarnessEvent, { type: 'usage' }> =>
          event.type === 'usage',
      )
      .map((event) => event.usage as { inputTokens?: number; outputTokens?: number })
    expect(
      usageEvents.some(
        (usage) => usage.inputTokens === 3700 && usage.outputTokens === 60,
      ),
    ).toBe(true)
    expect(
      usageEvents.some(
        (usage) => usage.inputTokens === 1400 && usage.outputTokens === 40,
      ),
    ).toBe(true)
  },
  60_000,
)
