import { expect, test } from 'bun:test'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { HarnessHost } from '../host'
import type { HarnessEvent } from '../protocol'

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

const failureState = (
  statusCode: number,
  message = `BYOK provider request failed (HTTP ${statusCode}).`,
) =>
  ({
    output: { type: 'error', message, statusCode },
    traceSessionId: 'trace-retry',
  }) as any

const successState = (text: string) =>
  ({
    output: { type: 'lastMessage', value: [text] },
    traceSessionId: 'trace-retry',
  }) as any

type ScriptStep =
  | ReturnType<typeof failureState>
  | ReturnType<typeof successState>
  | Error
  | ((clientOptions: any, runOptions: any) => any)

const makeHost = async (
  script: ScriptStep[],
  retry?: {
    delaysMs?: readonly number[]
    wait?: (ms: number, signal: AbortSignal) => Promise<boolean>
  },
) => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'turbocode-retry-'))
  const workspace = await mkdtemp(path.join(tmpdir(), 'turbocode-ws-'))
  const events: HarnessEvent[] = []
  const waits: number[] = []
  const clientOptions: any[] = []
  const runOptions: any[] = []
  let attempts = 0

  const host = new HarnessHost({
    dataDir,
    emit: (event) => events.push(event),
    secretStore: memorySecrets(),
    retry: {
      delaysMs: retry?.delaysMs ?? [10, 20],
      wait: async (ms, signal) => {
        waits.push(ms)
        if (retry?.wait) return retry.wait(ms, signal)
        return true
      },
    },
    createClient: (options) => {
      clientOptions.push(options)
      return {
        run: async (input: any) => {
          runOptions.push(input)
          const step = script[attempts]
          attempts += 1
          if (!step) throw new Error('The test script ran out of provider answers.')
          const resolved =
            typeof step === 'function' ? step(options, input) : step
          if (resolved instanceof Error) throw resolved
          return resolved
        },
      } as any
    },
  })
  const connection = await host.addConnection({
    name: 'Mock',
    provider: 'openai-compatible',
    model: 'mock',
    baseUrl: 'http://127.0.0.1:9/v1',
    apiKey: 'mock-key',
  })

  return {
    host,
    connection,
    workspace,
    events,
    waits,
    clientOptions,
    runOptions,
    attempts: () => attempts,
  }
}

test('retries an empty rate-limited or server-failed attempt automatically', async () => {
  const ctx = await makeHost([
    new Error('HTTP 503: Service Unavailable'),
    failureState(429, 'BYOK provider rate limit reached (HTTP 429). Wait, then retry the task.'),
    successState('Recovered after retries'),
  ])

  const result = await ctx.host.runTurn({
    prompt: 'Retry me',
    connectionId: ctx.connection.id,
    cwd: ctx.workspace,
  })

  expect(result.output.type).toBe('lastMessage')
  expect(ctx.attempts()).toBe(3)
  expect(ctx.waits).toEqual([10, 20])
  const retries = ctx.events.filter((event) => event.type === 'retry')
  expect(
    retries.map((event) => [event.attempt, event.maxAttempts]),
  ).toEqual([
    [2, 3],
    [3, 3],
  ])
  expect(ctx.events.some((event) => event.type === 'turn-error')).toBe(false)
  expect(ctx.events.at(-1)?.type).toBe('turn-end')
  expect((await ctx.host.listThreads())).toHaveLength(1)
})

test('does not retry automatically after streamed output', async () => {
  const ctx = await makeHost([
    (options: any) => {
      options.handleStreamChunk('Half an answer')
      return failureState(503)
    },
    successState('Should not run'),
  ])

  const result = await ctx.host.runTurn({
    prompt: 'Answer this',
    connectionId: ctx.connection.id,
    cwd: ctx.workspace,
  })

  expect(result.output.type).toBe('error')
  expect(ctx.attempts()).toBe(1)
  expect(ctx.events.some((event) => event.type === 'retry')).toBe(false)
  const error = ctx.events.find((event) => event.type === 'turn-error')
  expect(error?.type).toBe('turn-error')
  expect(error?.type === 'turn-error' && error.canRetry).toBe(true)
})

test('does not retry or offer retry after a tool call started', async () => {
  const ctx = await makeHost([
    (options: any) => {
      options.handleEvent({
        type: 'tool_call',
        toolCallId: 'call-1',
        toolName: 'read_files',
        input: { paths: ['note.txt'] },
      })
      return failureState(429)
    },
    successState('Should not run'),
  ])

  const result = await ctx.host.runTurn({
    prompt: 'Read the file',
    connectionId: ctx.connection.id,
    cwd: ctx.workspace,
  })

  expect(result.output.type).toBe('error')
  expect(ctx.attempts()).toBe(1)
  expect(ctx.events.some((event) => event.type === 'retry')).toBe(false)
  const error = ctx.events.find((event) => event.type === 'turn-error')
  expect(error?.type === 'turn-error' && error.canRetry).toBeUndefined()
  await expect(
    ctx.host.retryLastTurn({ threadId: result.threadId }),
  ).rejects.toThrow(/no failed turn/i)
})

test('manual retry reuses the pre-turn history and the updated connection', async () => {
  const ctx = await makeHost(
    [successState('First'), failureState(429), successState('Second after retry')],
    { delaysMs: [] },
  )

  const first = await ctx.host.runTurn({
    prompt: 'First',
    connectionId: ctx.connection.id,
    cwd: ctx.workspace,
  })
  const threadId = first.threadId
  const second = await ctx.host.runTurn({
    threadId,
    prompt: 'Second',
    connectionId: ctx.connection.id,
    cwd: ctx.workspace,
  })
  expect(second.output.type).toBe('error')
  const error = ctx.events.filter((event) => event.type === 'turn-error').at(-1)
  expect(error?.type === 'turn-error' && error.canRetry).toBe(true)

  await ctx.host.updateConnection({
    id: ctx.connection.id,
    revision: ctx.connection.revision,
    patch: { model: 'mock-2' },
  })
  const retried = await ctx.host.retryLastTurn({ threadId })
  expect(retried.output.type).toBe('lastMessage')
  expect(ctx.attempts()).toBe(3)
  expect(ctx.runOptions[2]?.prompt).toBe('Second')
  expect(ctx.runOptions[2]?.previousRun?.output).toEqual({
    type: 'lastMessage',
    value: ['First'],
  })
  expect(ctx.clientOptions[2]?.byok?.model).toBe('mock-2')
  expect(await ctx.host.listThreads()).toHaveLength(1)
  const loaded = await ctx.host.loadThread({ threadId })
  expect(loaded.runState?.output).toEqual({
    type: 'lastMessage',
    value: ['Second after retry'],
  })
  await expect(ctx.host.retryLastTurn({ threadId })).rejects.toThrow(
    /no failed turn/i,
  )
})

test('stopping during retry backoff ends the turn without a retry action', async () => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'turbocode-retry-stop-'))
  const workspace = await mkdtemp(path.join(tmpdir(), 'turbocode-ws-'))
  const events: HarnessEvent[] = []
  let waitCount = 0
  let attempts = 0
  let host!: HarnessHost

  host = new HarnessHost({
    dataDir,
    emit: (event) => events.push(event),
    secretStore: memorySecrets(),
    retry: {
      delaysMs: [1000, 3000],
      wait: async (_ms, signal) => {
        waitCount += 1
        const started = events.find((event) => event.type === 'turn-start')
        if (started?.type === 'turn-start') host.stop(started.threadId)
        return !signal.aborted
      },
    },
    createClient: () =>
      ({
        run: async () => {
          attempts += 1
          return failureState(429)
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

  const result = await host.runTurn({
    prompt: 'Stop while waiting',
    connectionId: connection.id,
    cwd: workspace,
  })

  expect(attempts).toBe(1)
  expect(waitCount).toBe(1)
  expect(events.some((event) => event.type === 'retry')).toBe(true)
  const error = events.find((event) => event.type === 'turn-error')
  expect(error?.type === 'turn-error' && error.canRetry).toBeUndefined()
  expect(result.output).toEqual({ type: 'error', message: 'Stopped.' })
  await expect(host.retryLastTurn({ threadId: result.threadId })).rejects.toThrow(
    /no failed turn/i,
  )
})
