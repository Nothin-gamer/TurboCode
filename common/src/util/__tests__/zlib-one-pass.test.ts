import { expect, test } from 'bun:test'
import { gunzipSync } from 'node:zlib'

import { gzipOnePass } from '../zlib-one-pass'

test('gzipOnePass compresses a body that decodes to the same bytes', async () => {
  const input = new TextEncoder().encode(
    '{"messages":[{"role":"user","content":"' + 'const value = 1\\n'.repeat(4000) + '"}]}',
  )
  const compressed = await gzipOnePass(input, { level: 6 })
  expect(gunzipSync(compressed).toString('utf8')).toBe(
    new TextDecoder().decode(input),
  )
  expect(compressed.byteLength).toBeLessThan(input.byteLength / 5)
  expect(compressed.buffer.byteLength).toBeLessThan(input.byteLength)
})

test('gzipOnePass handles bytes that barely compress', async () => {
  const input = new Uint8Array(180_000)
  let state = 0x12345678
  for (let index = 0; index < input.length; index += 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    input[index] = state & 0xff
  }
  const compressed = await gzipOnePass(input, { level: 6 })
  expect(gunzipSync(compressed)).toEqual(Buffer.from(input))
})

test('gzipOnePass rejects an invalid compression level', async () => {
  await expect(gzipOnePass(new Uint8Array(2048), { level: 99 })).rejects.toThrow()
})
