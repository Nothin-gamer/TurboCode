import { afterAll, expect, test } from 'bun:test'

const realFetch = globalThis.fetch
afterAll(() => {
  globalThis.fetch = realFetch
})
import { cpSync } from 'node:fs'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { STATE_SNAPSHOT_INTERRUPTION_MESSAGE } from '../../../sdk/src/run'
import { HarnessHost } from '../host'
import type { HarnessEvent } from '../protocol'
import { isInterruptedRunState } from '../recovery'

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

const waitUntil = async <T>(
  probe: () => Promise<T | null | false | undefined>,
  timeoutMs: number,
): Promise<T> => {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const value = await probe()
    if (value) return value
    if (Date.now() >= deadline) throw new Error('Timed out waiting for the saved state.')
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
}

test('recognises only a mid-turn snapshot as interrupted', () => {
  expect(isInterruptedRunState(null)).toBe(false)
  expect(
    isInterruptedRunState({
      traceSessionId: 'trace',
      output: { type: 'lastMessage', value: [] },
    } as never),
  ).toBe(false)
  expect(
    isInterruptedRunState({
      traceSessionId: 'trace',
      output: { type: 'error', message: STATE_SNAPSHOT_INTERRUPTION_MESSAGE },
    } as never),
  ).toBe(true)
  expect(
    isInterruptedRunState({
      traceSessionId: 'trace',
      output: { type: 'error', message: 'Provider refused the request.' },
    } as never),
  ).toBe(false)
})

test(
  'a restart during a turn marks the thread interrupted and resumes from saved work',
  async () => {
    const workspace = await mkdtemp(path.join(tmpdir(), 'turbocode-recover-ws-'))
    const dataDir = await mkdtemp(path.join(tmpdir(), 'turbocode-recover-data-'))
    const secrets = memorySecrets()
    const events: HarnessEvent[] = []

    const first = new HarnessHost({
      dataDir,
      emit: (event) => events.push(event),
      secretStore: secrets,
    })
    const connection = await first.addConnection({
      name: 'Mock',
      provider: 'openai-compatible',
      model: 'mock',
      baseUrl: 'http://127.0.0.1:9/v1',
      apiKey: 'mock-key',
    })

    // Step 1 completes (a file is written), then the next model request hangs
    // while the test takes a copy of the data folder as a crash would leave it.
    let calls = 0
    let releasePending: (response: Response) => void = () => {}
    globalThis.fetch = ((_input: unknown, _init?: RequestInit) => {
      calls += 1
      if (calls === 1) {
        return Promise.resolve(
          toolCallChunk('write_file', {
            path: 'work.txt',
            instructions: 'Create the file.',
            content: 'partial work\n',
          }),
        )
      }
      return new Promise<Response>((resolve) => {
        releasePending = resolve
      })
    }) as unknown as typeof fetch

    const firstRun = first.runTurn({
      prompt: 'Create work.txt',
      connectionId: connection.id,
      cwd: workspace,
    })

    const threadId = await waitUntil(async () => {
      const start = events.find(
        (event): event is Extract<HarnessEvent, { type: 'turn-start' }> =>
          event.type === 'turn-start',
      )
      return start?.threadId
    }, 5_000)

    // Wait for a periodic snapshot that includes the completed write tool.
    await waitUntil(async () => {
      const loaded = await first.loadThread({ threadId })
      const history = JSON.stringify(
        loaded.runState?.sessionState?.mainAgentState?.messageHistory ?? [],
      )
      return (
        loaded.interrupted &&
        history.includes('work.txt') &&
        history.includes('partial work')
      )
    }, 12_000)

    const copyRoot = await mkdtemp(path.join(tmpdir(), 'turbocode-recover-copy-'))
    const copiedDataDir = path.join(copyRoot, 'data')
    cpSync(dataDir, copiedDataDir, { recursive: true })

    // Let the first host finish so the test leaves nothing pending; it writes
    // only to the original folder, never to the copied crash picture.
    releasePending(textChunk('First host finished later.'))
    const firstResult = await firstRun
    expect(firstResult.output.type).not.toBe('error')
    expect(await readFile(path.join(workspace, 'work.txt'), 'utf8')).toBe('partial work\n')

    // The copied folder is what a relaunch finds after the process died.
    const recovered = new HarnessHost({
      dataDir: copiedDataDir,
      emit: () => {},
      secretStore: secrets,
    })
    const threads = await recovered.listThreads()
    expect(threads).toHaveLength(1)
    expect(threads[0]!.id).toBe(threadId)
    expect(threads[0]!.interrupted).toBe(true)

    const loaded = await recovered.loadThread({ threadId })
    expect(loaded.interrupted).toBe(true)
    expect(loaded.runState?.output).toEqual({
      type: 'error',
      message: STATE_SNAPSHOT_INTERRUPTION_MESSAGE,
    })
    const savedHistory = JSON.stringify(
      loaded.runState?.sessionState?.mainAgentState?.messageHistory ?? [],
    )
    expect(savedHistory).toContain('Create work.txt')
    expect(savedHistory).toContain('work.txt')

    // Continuing from the saved state sends the prior work and the new prompt
    // to the next model request, then saves a finished thread.
    let resumeBody = ''
    let resumeCalls = 0
    globalThis.fetch = ((_input: unknown, init?: RequestInit) => {
      resumeCalls += 1
      const body = init?.body
      if (typeof body === 'string') resumeBody = body
      else if (body instanceof Uint8Array) resumeBody = Buffer.from(body).toString('utf8')
      return Promise.resolve(textChunk('Resumed and finished.'))
    }) as unknown as typeof fetch

    const resumed = await recovered.runTurn({
      threadId,
      prompt: 'Continue from where you left off.',
      connectionId: connection.id,
      cwd: workspace,
    })
    expect(resumed.output.type).not.toBe('error')
    expect(resumeCalls).toBeGreaterThan(0)
    expect(resumeBody).toContain('Create work.txt')
    expect(resumeBody).toContain('work.txt')
    expect(resumeBody).toContain('Continue from where you left off.')

    const after = await recovered.loadThread({ threadId })
    expect(after.interrupted).toBe(false)
    expect(JSON.stringify(after.runState?.sessionState)).toContain(
      'Resumed and finished.',
    )
    expect((await recovered.listThreads())[0]!.interrupted).toBe(false)
  },
  30_000,
)
