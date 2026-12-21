import { expect, test } from 'bun:test'

import {
  parseOllamaTagList,
  parseOpenAiModelList,
  scanLocalModels,
} from '../local-models'

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })

test('parses OpenAI-compatible and Ollama model lists', () => {
  expect(
    parseOpenAiModelList({
      data: [{ id: 'qwen2.5-coder:32b' }, { id: 'qwen2.5-coder:32b' }, { name: 'llama3.1:8b' }],
    }),
  ).toEqual(['qwen2.5-coder:32b', 'llama3.1:8b'])
  expect(parseOpenAiModelList({ models: ['local-model'] })).toEqual(['local-model'])
  expect(parseOpenAiModelList({ models: 'not-a-list' })).toBeNull()
  expect(
    parseOllamaTagList({
      models: [{ name: 'llama3.1:8b' }, { name: 'llama3.1:8b' }, { model: 'mistral:7b' }],
    }),
  ).toEqual(['llama3.1:8b', 'mistral:7b'])
  expect(parseOllamaTagList({ data: [] })).toBeNull()
})

test('scans Ollama and LM Studio on their loopback endpoints', async () => {
  const calls: Array<{ url: string; redirect?: string; hasSignal: boolean }> = []
  const servers = await scanLocalModels({
    fetchImpl: async (url, init) => {
      calls.push({
        url,
        redirect: init?.redirect,
        hasSignal: Boolean(init?.signal),
      })
      if (url === 'http://127.0.0.1:11434/v1/models') {
        return jsonResponse({ data: [{ id: 'qwen2.5-coder:32b' }] })
      }
      if (url === 'http://127.0.0.1:1234/v1/models') {
        return jsonResponse({ data: [{ id: 'lm-studio-model' }] })
      }
      throw new Error('Unexpected URL')
    },
  })

  expect(calls.map((call) => call.url).sort()).toEqual([
    'http://127.0.0.1:11434/v1/models',
    'http://127.0.0.1:1234/v1/models',
  ])
  expect(calls.every((call) => call.redirect === 'error' && call.hasSignal)).toBe(true)
  expect(servers).toEqual([
    {
      kind: 'ollama',
      name: 'Ollama',
      baseUrl: 'http://127.0.0.1:11434/v1',
      reachable: true,
      models: ['qwen2.5-coder:32b'],
    },
    {
      kind: 'lm-studio',
      name: 'LM Studio',
      baseUrl: 'http://127.0.0.1:1234/v1',
      reachable: true,
      models: ['lm-studio-model'],
    },
  ])
})

test('falls back to Ollama tags when the OpenAI-compatible list is missing', async () => {
  const urls: string[] = []
  const servers = await scanLocalModels({
    fetchImpl: async (url) => {
      urls.push(url)
      if (url.endsWith('/api/tags')) {
        return jsonResponse({ models: [{ name: 'llama3.1:8b' }] })
      }
      return jsonResponse({ error: 'not found' }, 404)
    },
  })

  expect(urls).toContain('http://127.0.0.1:11434/v1/models')
  expect(urls).toContain('http://127.0.0.1:11434/api/tags')
  const ollama = servers.find((server) => server.kind === 'ollama')!
  expect(ollama.reachable).toBe(true)
  expect(ollama.models).toEqual(['llama3.1:8b'])
  const lmStudio = servers.find((server) => server.kind === 'lm-studio')!
  expect(lmStudio.reachable).toBe(false)
  expect(lmStudio.models).toEqual([])
  expect(lmStudio.detail).toBe('HTTP 404')
})

test('missing servers and unreadable answers are normal results', async () => {
  const unreachable = await scanLocalModels({
    fetchImpl: async () => {
      throw new Error('connect ECONNREFUSED')
    },
  })
  expect(unreachable.every((server) => !server.reachable)).toBe(true)
  expect(unreachable.every((server) => server.models.length === 0)).toBe(true)
  expect(unreachable.every((server) => server.detail === 'No response')).toBe(true)

  const unreadable = await scanLocalModels({
    fetchImpl: async () =>
      ({
        ok: true,
        status: 200,
        json: async () => {
          throw new SyntaxError('bad json')
        },
      }) as any,
  })
  expect(unreadable.every((server) => !server.reachable)).toBe(true)
  expect(
    unreadable.every((server) => server.detail === 'The server returned unreadable data.'),
  ).toBe(true)
})

test('a hanging local server times out quickly', async () => {
  const servers = await scanLocalModels({
    timeoutMs: 5,
    fetchImpl: async (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
      }),
  })
  expect(servers.every((server) => !server.reachable)).toBe(true)
  expect(servers.every((server) => server.detail === 'Timed out')).toBe(true)
})
