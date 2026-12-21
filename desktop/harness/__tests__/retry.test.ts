import { expect, test } from 'bun:test'

import {
  AUTO_RETRY_DELAYS_MS,
  isRetryableProviderFailure,
  waitForRetry,
} from '../retry'

test('classifies retryable provider failures and final failures', () => {
  expect([...AUTO_RETRY_DELAYS_MS]).toEqual([1000, 3000])
  for (const statusCode of [408, 429, 500, 502, 503, 504]) {
    expect(isRetryableProviderFailure({ message: 'failed', statusCode })).toBe(true)
  }
  for (const statusCode of [400, 401, 403, 404, 409, 422]) {
    expect(isRetryableProviderFailure({ message: 'failed', statusCode })).toBe(false)
  }
  expect(
    isRetryableProviderFailure({
      message: 'BYOK provider rate limit reached (HTTP 429). Wait, then retry the task.',
    }),
  ).toBe(true)
  expect(
    isRetryableProviderFailure({
      message: 'The socket connection was closed unexpectedly.',
    }),
  ).toBe(true)
  expect(
    isRetryableProviderFailure({
      message: 'Incorrect API key provided (401).',
    }),
  ).toBe(false)
  expect(
    isRetryableProviderFailure({
      message: 'This model does not exist.',
    }),
  ).toBe(false)
  expect(
    isRetryableProviderFailure({
      message: 'Aborted',
      error: new DOMException('Stopped by the user.', 'AbortError'),
    }),
  ).toBe(false)
})

test('a zero delay resolves immediately while the signal is live', async () => {
  const live = new AbortController()
  await expect(waitForRetry(0, live.signal)).resolves.toBe(true)
})

test('an abort during the wait ends it early', async () => {
  const controller = new AbortController()
  const pending = waitForRetry(10_000, controller.signal)
  setTimeout(() => controller.abort(), 5)
  await expect(pending).resolves.toBe(false)
  await expect(waitForRetry(0, controller.signal)).resolves.toBe(false)
})
