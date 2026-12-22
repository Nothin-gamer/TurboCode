import { afterAll, expect, test } from 'bun:test'

const realFetch = globalThis.fetch
afterAll(() => {
  globalThis.fetch = realFetch
})
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { CheckpointStore, TurnCheckpoint } from '../checkpoints'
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

/** Each call to fetch returns the next scripted response. */
const scripted = (steps: Array<() => Response>) => {
  let index = 0
  globalThis.fetch = (async () => {
    const step = steps[Math.min(index, steps.length - 1)]!
    index += 1
    return step()
  }) as unknown as typeof fetch
}

const setup = async (files: Record<string, string>) => {
  const workspace = await mkdtemp(path.join(tmpdir(), 'turbocode-cp-ws-'))
  const dataDir = await mkdtemp(path.join(tmpdir(), 'turbocode-cp-data-'))
  for (const [relative, contents] of Object.entries(files)) {
    const full = path.join(workspace, relative)
    await writeFile(full, contents, { encoding: 'utf8' })
  }
  return { workspace, dataDir }
}

const connect = async (host: HarnessHost) =>
  host.addConnection({
    name: 'Mock',
    provider: 'openai-compatible',
    model: 'mock',
    baseUrl: 'http://127.0.0.1:9/v1',
    apiKey: 'mock-key',
  })

const waitFor = async (check: () => boolean, timeoutMs = 10_000) => {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeoutMs) {
      throw new Error('Timed out waiting for the checkpoint check.')
    }
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

test('snapshots an edited file before the write and restores it after a restart', async () => {
  const { workspace, dataDir } = await setup({
    'app.ts': 'export const value = 1\n',
  })
  const events: HarnessEvent[] = []
  scripted([
    () =>
      toolCallChunk('str_replace', {
        path: 'app.ts',
        replacements: [
          { oldString: 'export const value = 1', newString: 'export const value = 2' },
        ],
      }),
    () => textChunk('Updated app.ts.'),
  ])

  const host = new HarnessHost({
    dataDir,
    emit: (event) => events.push(event),
    secretStore: memorySecrets(),
  })
  const connection = await connect(host)
  const result = await host.runTurn({
    prompt: 'Bump the value.',
    connectionId: connection.id,
    cwd: workspace,
  })

  expect(result.output.type).not.toBe('error')
  expect(await readFile(path.join(workspace, 'app.ts'), 'utf8')).toBe(
    'export const value = 2\n',
  )
  expect(events.some((event) => event.type === 'checkpoint')).toBe(true)

  const checkpoints = await host.listCheckpoints({ threadId: result.threadId })
  expect(checkpoints).toHaveLength(1)
  expect(checkpoints[0]!.prompt).toBe('Bump the value.')
  expect(checkpoints[0]!.files).toEqual([{ path: 'app.ts', change: 'modified' }])

  // A second host with the same data directory is what a relaunch looks like.
  const second = new HarnessHost({
    dataDir,
    emit: () => {},
    secretStore: memorySecrets(),
  })
  const restored = await second.listCheckpoints({ threadId: result.threadId })
  expect(restored).toHaveLength(1)
  const remaining = await second.revertCheckpointFile({
    checkpointId: restored[0]!.id,
    path: 'app.ts',
  })
  expect(remaining).toEqual([])
  expect(await readFile(path.join(workspace, 'app.ts'), 'utf8')).toBe(
    'export const value = 1\n',
  )
}, 30_000)
test('reverts a whole turn, including a newly created file', async () => {
  const { workspace, dataDir } = await setup({
    'app.ts': 'export const value = 1\n',
  })
  scripted([
    () =>
      toolCallChunk('write_file', {
        path: 'added.txt',
        instructions: 'Add a file.',
        content: 'new file\n',
      }),
    () =>
      toolCallChunk('str_replace', {
        path: 'app.ts',
        replacements: [{ oldString: 'value = 1', newString: 'value = 2' }],
      }),
    () => textChunk('Changed two files.'),
  ])

  const host = new HarnessHost({
    dataDir,
    emit: () => {},
    secretStore: memorySecrets(),
  })
  const connection = await connect(host)
  const result = await host.runTurn({
    prompt: 'Add a file and bump the value.',
    connectionId: connection.id,
    cwd: workspace,
  })

  expect(result.output.type).not.toBe('error')
  expect(await readFile(path.join(workspace, 'added.txt'), 'utf8')).toBe('new file\n')
  expect(await readFile(path.join(workspace, 'app.ts'), 'utf8')).toBe(
    'export const value = 2\n',
  )

  const checkpoints = await host.listCheckpoints({ threadId: result.threadId })
  expect(checkpoints).toHaveLength(1)
  const changes = checkpoints[0]!.files.map((file) => [file.path, file.change])
  expect(changes).toContainEqual(['added.txt', 'created'])
  expect(changes).toContainEqual(['app.ts', 'modified'])

  const remaining = await host.revertCheckpoint({ checkpointId: checkpoints[0]!.id })
  expect(remaining).toEqual([])
  await expect(stat(path.join(workspace, 'added.txt'))).rejects.toThrow()
  expect(await readFile(path.join(workspace, 'app.ts'), 'utf8')).toBe(
    'export const value = 1\n',
  )
}, 30_000)
test('leaves no checkpoint when a write does not change the file', async () => {
  const { workspace, dataDir } = await setup({
    'app.ts': 'export const value = 1\n',
  })
  const events: HarnessEvent[] = []
  scripted([
    () =>
      toolCallChunk('write_file', {
        path: 'app.ts',
        instructions: 'Rewrite the same content.',
        content: 'export const value = 1\n',
      }),
    () => textChunk('No changes.'),
  ])

  const host = new HarnessHost({
    dataDir,
    emit: (event) => events.push(event),
    secretStore: memorySecrets(),
  })
  const connection = await connect(host)
  const result = await host.runTurn({
    prompt: 'Rewrite app.ts.',
    connectionId: connection.id,
    cwd: workspace,
  })

  expect(events.some((event) => event.type === 'checkpoint')).toBe(false)
  expect(await host.listCheckpoints({ threadId: result.threadId })).toEqual([])
}, 30_000)
test('refuses a revert when a file changed after the turn, and reverts nothing', async () => {
  const { workspace, dataDir } = await setup({
    'app.ts': 'export const value = 1\n',
    'other.ts': 'export const other = 1\n',
  })
  scripted([
    () =>
      toolCallChunk('str_replace', {
        path: 'app.ts',
        replacements: [{ oldString: 'value = 1', newString: 'value = 2' }],
      }),
    () =>
      toolCallChunk('str_replace', {
        path: 'other.ts',
        replacements: [{ oldString: 'other = 1', newString: 'other = 2' }],
      }),
    () => textChunk('Updated both files.'),
  ])

  const host = new HarnessHost({
    dataDir,
    emit: () => {},
    secretStore: memorySecrets(),
  })
  const connection = await connect(host)
  const result = await host.runTurn({
    prompt: 'Update both files.',
    connectionId: connection.id,
    cwd: workspace,
  })

  const checkpoints = await host.listCheckpoints({ threadId: result.threadId })
  expect(checkpoints).toHaveLength(1)

  // Simulate an edit made outside the turn.
  await writeFile(path.join(workspace, 'app.ts'), 'manual change\n')

  await expect(
    host.revertCheckpointFile({ checkpointId: checkpoints[0]!.id, path: 'app.ts' }),
  ).rejects.toThrow(/changed after this checkpoint/)
  await expect(
    host.revertCheckpoint({ checkpointId: checkpoints[0]!.id }),
  ).rejects.toThrow(/changed after this checkpoint/)

  // The conflicting file keeps the manual content and the other file is untouched.
  expect(await readFile(path.join(workspace, 'app.ts'), 'utf8')).toBe('manual change\n')
  expect(await readFile(path.join(workspace, 'other.ts'), 'utf8')).toBe(
    'export const other = 2\n',
  )
  expect(await host.listCheckpoints({ threadId: result.threadId })).toHaveLength(1)
}, 30_000)
test('a turn snapshot records a deleted file and restores it', async () => {
  const workspace = await mkdtemp(path.join(tmpdir(), 'turbocode-cp-del-'))
  const dataDir = await mkdtemp(path.join(tmpdir(), 'turbocode-cp-data-'))
  await writeFile(path.join(workspace, 'old.txt'), 'keep me\n')

  const turn = new TurnCheckpoint(workspace)
  turn.capture('old.txt')
  await rm(path.join(workspace, 'old.txt'))

  const changed = await turn.finish()
  expect(changed).toHaveLength(1)
  expect(changed[0]!.change).toBe('deleted')

  const store = new CheckpointStore(dataDir)
  const saved = await store.save({
    threadId: 't_test',
    cwd: workspace,
    prompt: 'Remove old.txt.',
    files: changed,
  })
  expect(saved.files).toEqual([{ path: 'old.txt', change: 'deleted' }])

  await store.revertFile(saved.id, 'old.txt')
  expect(await readFile(path.join(workspace, 'old.txt'), 'utf8')).toBe('keep me\n')
  expect(await store.list('t_test')).toEqual([])
})
test('writes the checkpoint during the turn so a crash keeps undo', async () => {
  const { workspace, dataDir } = await setup({
    'app.ts': 'export const value = 1\n',
  })
  const events: HarnessEvent[] = []
  let calls = 0
  let releaseSecond: (response: Response) => void = () => {}
  let released = false
  globalThis.fetch = (async () => {
    calls += 1
    if (calls === 1) {
      return toolCallChunk('str_replace', {
        path: 'app.ts',
        replacements: [
          { oldString: 'export const value = 1', newString: 'export const value = 2' },
        ],
      })
    }
    return new Promise<Response>((resolve) => {
      releaseSecond = resolve
    })
  }) as unknown as typeof fetch

  const host = new HarnessHost({
    dataDir,
    emit: (event) => events.push(event),
    secretStore: memorySecrets(),
  })
  const connection = await connect(host)
  const turn = host.runTurn({
    prompt: 'Bump the value.',
    connectionId: connection.id,
    cwd: workspace,
  })

  const release = () => {
    if (released) return
    released = true
    releaseSecond(textChunk('Updated app.ts.'))
  }

  try {
    await waitFor(() => events.some((event) => event.type === 'checkpoint'))
    await waitFor(() => calls >= 2)
    const early = events.find((event) => event.type === 'checkpoint')
    if (!early || early.type !== 'checkpoint') {
      throw new Error('Checkpoint event missing.')
    }
    const threadId = early.checkpoint.threadId
    expect(events.some((event) => event.type === 'turn-end')).toBe(false)
    expect(await readFile(path.join(workspace, 'app.ts'), 'utf8')).toBe(
      'export const value = 2\n',
    )

    const relaunched = new HarnessHost({
      dataDir,
      emit: () => {},
      secretStore: memorySecrets(),
    })
    const saved = await relaunched.listCheckpoints({ threadId })
    expect(saved).toHaveLength(1)
    expect(saved[0]!.files).toEqual([{ path: 'app.ts', change: 'modified' }])

    release()
    const result = await turn
    expect(result.output.type).not.toBe('error')

    const afterTurn = await relaunched.listCheckpoints({ threadId })
    expect(afterTurn).toHaveLength(1)
    const remaining = await relaunched.revertCheckpointFile({
      checkpointId: afterTurn[0]!.id,
      path: 'app.ts',
    })
    expect(remaining).toEqual([])
    expect(await readFile(path.join(workspace, 'app.ts'), 'utf8')).toBe(
      'export const value = 1\n',
    )
  } finally {
    release()
  }
}, 30_000)
