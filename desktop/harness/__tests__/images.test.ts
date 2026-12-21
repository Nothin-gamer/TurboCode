import { afterAll, expect, test } from 'bun:test'

const realFetch = globalThis.fetch
afterAll(() => {
  globalThis.fetch = realFetch
})
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import {
  MAX_IMAGE_BASE64_SIZE,
  MAX_TOTAL_IMAGE_SIZE,
} from '../../../common/src/constants/images'
import { HarnessHost } from '../host'
import {
  MAX_RUN_IMAGES,
  imageContentParts,
  normalizeRunImages,
} from '../images'

const pngBase64 = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4,
]).toString('base64')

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

test('normalizes valid images and strips data URL prefixes', () => {
  expect(normalizeRunImages(undefined)).toEqual([])
  expect(
    normalizeRunImages([
      {
        data: `data:image/png;base64,${pngBase64}`,
        mediaType: 'IMAGE/PNG',
        name: ' shot.png ',
      },
    ]),
  ).toEqual([{ data: pngBase64, mediaType: 'image/png', name: 'shot.png' }])
  expect(
    imageContentParts([{ data: pngBase64, mediaType: 'image/png' }]),
  ).toEqual([{ type: 'image', image: pngBase64, mediaType: 'image/png' }])
})

test('rejects invalid, unsupported and oversized images', () => {
  expect(() => normalizeRunImages('not-a-list')).toThrow(/list/i)
  expect(() =>
    normalizeRunImages([{ data: pngBase64, mediaType: 'image/bmp' }]),
  ).toThrow(/PNG, JPEG, GIF and WebP/)
  expect(() =>
    normalizeRunImages([{ data: '***', mediaType: 'image/png' }]),
  ).toThrow(/base64/i)
  expect(() =>
    normalizeRunImages([{ data: '', mediaType: 'image/png' }]),
  ).toThrow(/empty/i)

  const tooLong = 'A'.repeat(MAX_IMAGE_BASE64_SIZE + 4)
  expect(() =>
    normalizeRunImages([{ data: tooLong, mediaType: 'image/png' }]),
  ).toThrow(/KB or smaller/)

  expect(() =>
    normalizeRunImages(
      Array.from({ length: MAX_RUN_IMAGES + 1 }, () => ({
        data: pngBase64,
        mediaType: 'image/png',
      })),
    ),
  ).toThrow(/at most 10/)

  // Each piece is under the per-image cap; together they pass the total cap.
  const chunk = 'A'.repeat(999_996)
  const decoded = Math.floor((chunk.length * 3) / 4)
  const count = Math.floor(MAX_TOTAL_IMAGE_SIZE / decoded) + 1
  expect(count).toBeLessThanOrEqual(MAX_RUN_IMAGES)
  expect(() =>
    normalizeRunImages(
      Array.from({ length: count }, () => ({
        data: chunk,
        mediaType: 'image/png',
      })),
    ),
  ).toThrow(/total at most 5 MB/)
})

test(
  'sends an attached image to the provider and keeps it in saved history',
  async () => {
    const workspace = await mkdtemp(path.join(tmpdir(), 'turbocode-image-ws-'))
    const dataDir = await mkdtemp(path.join(tmpdir(), 'turbocode-image-data-'))
    let sentBody: any
    globalThis.fetch = (async (_input: unknown, init?: RequestInit) => {
      sentBody = JSON.parse(String(init?.body ?? '{}'))
      return new Response(
        'data: ' +
          JSON.stringify({
            id: 'image-reply',
            object: 'chat.completion.chunk',
            created: 1,
            model: 'mock',
            choices: [
              {
                index: 0,
                delta: { role: 'assistant', content: 'I can see the image.' },
                finish_reason: 'stop',
              },
            ],
          }) +
          '\n\ndata: [DONE]\n\n',
        { headers: { 'content-type': 'text/event-stream' } },
      )
    }) as unknown as typeof fetch

    const host = new HarnessHost({
      dataDir,
      emit: () => {},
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
      prompt: '',
      images: [
        {
          data: `data:image/png;base64,${pngBase64}`,
          mediaType: 'image/png',
          name: 'screen.png',
        },
      ],
      connectionId: connection.id,
      cwd: workspace,
    })

    expect(result.output.type).not.toBe('error')
    const userMessage = sentBody.messages.find(
      (message: any) => message.role === 'user',
    )
    expect(userMessage).toBeTruthy()
    const wire = JSON.stringify(userMessage.content)
    expect(wire).toContain('See attached image(s)')
    expect(wire).toContain(`data:image/png;base64,${pngBase64}`)

    const threads = await host.listThreads()
    expect(threads).toHaveLength(1)
    expect(threads[0]!.title).toBe('See attached image(s)')
    const loaded = await host.loadThread({ threadId: threads[0]!.id })
    const history =
      loaded.runState?.sessionState?.mainAgentState?.messageHistory ?? []
    const savedUser: any = history.find((message: any) => message.role === 'user')
    const content = Array.isArray(savedUser?.content) ? savedUser.content : []
    expect(
      content.some(
        (part: any) =>
          part.type === 'text' && part.text === 'See attached image(s)',
      ),
    ).toBe(true)
    expect(
      content.some(
        (part: any) =>
          part.type === 'image' &&
          part.image === pngBase64 &&
          part.mediaType === 'image/png',
      ),
    ).toBe(true)
  },
  30_000,
)
