import { expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { assertCleanBundle, byokOnlyPlugin } from '../../scripts/byok-stubs'
import * as analytics from '../../stubs/analytics'
import * as chatgpt from '../../stubs/chatgpt'
import { env } from '../../stubs/common-env'
import * as database from '../../stubs/database'
import * as gitIdentity from '../../stubs/git-identity'
import { getWebsiteUrl } from '../../stubs/sdk-constants'
import {
  HostedServiceUnavailableError,
  callWebFetchAPI,
} from '../../stubs/web-api'

const desktopRoot = path.resolve(import.meta.dir, '../..')

const sourceFiles = async (dir: string): Promise<string[]> => {
  const out: string[] = []
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.name === '__tests__' || entry.name === 'node_modules') continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...(await sourceFiles(full)))
    else out.push(full)
  }
  return out
}

test('desktop sources carry no parked-domain defaults or hosted env constants', async () => {
  expect(existsSync(path.join(desktopRoot, 'harness', 'env.ts'))).toBe(false)

  const files = [
    ...(await sourceFiles(path.join(desktopRoot, 'harness'))),
    ...(await sourceFiles(path.join(desktopRoot, 'renderer'))),
    ...(await sourceFiles(path.join(desktopRoot, 'stubs'))),
    path.join(desktopRoot, 'main.ts'),
    path.join(desktopRoot, 'preload.ts'),
    path.join(desktopRoot, 'scripts', 'build.ts'),
    path.join(desktopRoot, 'scripts', 'byok-stubs.ts'),
  ]
  for (const file of files) {
    const text = await readFile(file, 'utf8')
    expect(`${file}: ${text.includes('turbocode.com')}`).toBe(`${file}: false`)
    expect(`${file}: ${text.includes('NEXT_PUBLIC_POSTHOG')}`).toBe(`${file}: false`)
    expect(`${file}: ${text.includes('NEXT_PUBLIC_STRIPE')}`).toBe(`${file}: false`)
  }
})

test('desktop stubs fail closed without hosted endpoints and keep local helpers', async () => {
  expect(env.NEXT_PUBLIC_TURBOCODE_APP_URL).toBe('')
  expect(getWebsiteUrl()).toBe('')
  expect(gitIdentity.SEND_GIT_IDENTITY).toBe(false)
  expect(
    gitIdentity.buildGitIdentity({
      remoteUrl: 'git@github.com:acme/api.git',
      email: 'dev@acme.com',
    }),
  ).toBeUndefined()

  expect(() => analytics.trackEvent({ event: 'test', userId: 'local' })).not.toThrow()
  expect(await analytics.flushAnalytics()).toBeUndefined()
  expect(chatgpt.CHATGPT_DEFAULT_MODELS).toEqual([])
  expect(() => chatgpt.parseChatGptTokens('saved')).toThrow(/not available/i)
  await expect(
    chatgpt.refreshChatGptTokens({ accessToken: 'a', refreshToken: 'b', expiresAt: 0 }),
  ).rejects.toThrow(/not available/i)

  await expect(database.getUserInfoFromApiKey({})).rejects.toThrow(/Account services/)
  await expect(database.fetchAgentFromDatabase({})).rejects.toThrow(/Account services/)
  await expect(database.startAgentRun({})).rejects.toThrow(/Account services/)
  await expect(database.finishAgentRun({})).rejects.toThrow(/Account services/)
  await expect(database.addAgentStep({})).rejects.toThrow(/Account services/)

  await expect(callWebFetchAPI({})).rejects.toThrow(HostedServiceUnavailableError)
})

test('the bundled host leaves hosted modules out and still runs a BYOK turn', async () => {
  const outDir = await mkdtemp(path.join(tmpdir(), 'turbocode-clean-bundle-'))
  const workspace = await mkdtemp(path.join(tmpdir(), 'turbocode-clean-ws-'))
  const dataDir = await mkdtemp(path.join(tmpdir(), 'turbocode-clean-data-'))
  const realFetch = globalThis.fetch
  let host: { dispose(): void } | undefined
  try {
    const result = await Bun.build({
      entrypoints: [path.join(desktopRoot, 'harness', 'host.ts')],
      outdir: outDir,
      target: 'node',
      format: 'cjs',
      naming: 'host.cjs',
      external: ['electron'],
      plugins: [byokOnlyPlugin],
    })
    expect(result.success).toBe(true)
    const outfile = path.join(outDir, 'host.cjs')
    const text = await readFile(outfile, 'utf8')
    assertCleanBundle(text)
    expect(text).not.toContain('NEXT_PUBLIC_POSTHOG')
    expect(text).not.toContain('NEXT_PUBLIC_STRIPE')

    const { HarnessHost } = await import(`${pathToFileURL(outfile).href}?t=${Date.now()}`)

    const sse = (body: unknown) =>
      new Response(`data: ${JSON.stringify(body)}\n\ndata: [DONE]\n\n`, {
        headers: { 'content-type': 'text/event-stream' },
      })
    const chunk = (name: string, input: unknown) =>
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
    const textChunk = (value: string) =>
      sse({
        id: 'step-2',
        object: 'chat.completion.chunk',
        created: 1,
        model: 'mock',
        choices: [
          {
            index: 0,
            delta: { role: 'assistant', content: value },
            finish_reason: 'stop',
          },
        ],
      })
    let requests = 0
    globalThis.fetch = (async () => {
      requests += 1
      return requests === 1
        ? chunk('write_file', {
            path: 'note.txt',
            instructions: 'Create the file.',
            content: 'hello from the bundled harness',
          })
        : textChunk('Wrote note.txt.')
    }) as unknown as typeof fetch

    const secrets = new Map<string, string>()
    host = new HarnessHost({
      dataDir,
      emit: () => {},
      secretStore: {
        get: async (reference: string) => secrets.get(reference),
        set: async (reference: string, value: string) => {
          secrets.set(reference, value)
        },
        delete: async (reference: string) => {
          secrets.delete(reference)
        },
      },
    }) as { dispose(): void }
    const runtimeHost = host as unknown as {
      addConnection(input: Record<string, unknown>): Promise<{ id: string }>
      runTurn(input: Record<string, unknown>): Promise<{ output: { type: string } }>
      listThreads(): Promise<unknown[]>
    }
    const connection = await runtimeHost.addConnection({
      name: 'Mock',
      provider: 'openai-compatible',
      model: 'mock',
      baseUrl: 'http://127.0.0.1:9/v1',
      apiKey: 'mock-key',
    })
    const turn = await runtimeHost.runTurn({
      prompt: 'Create note.txt.',
      connectionId: connection.id,
      cwd: workspace,
    })
    expect(turn.output.type).not.toBe('error')
    expect(await readFile(path.join(workspace, 'note.txt'), 'utf8')).toBe(
      'hello from the bundled harness',
    )
    expect(requests).toBe(2)
    expect((await runtimeHost.listThreads()).length).toBe(1)
  } finally {
    globalThis.fetch = realFetch
    host?.dispose()
    await rm(outDir, { recursive: true, force: true })
    await rm(workspace, { recursive: true, force: true })
    await rm(dataDir, { recursive: true, force: true })
  }
}, 30_000)
