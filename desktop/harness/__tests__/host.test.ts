import { expect, test } from 'bun:test'
import { mkdtemp, readFile } from 'node:fs/promises'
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
})
