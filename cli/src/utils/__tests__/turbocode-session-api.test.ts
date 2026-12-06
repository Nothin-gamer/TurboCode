import { freebucksFixture } from '@turbocode/common/testing/turbocode'
import { afterEach, expect, spyOn, test } from 'bun:test'
import {
  TURBOCODE_GLM_V53_FLASH_MODEL_ID,
  TURBOCODE_FABLE_5_1_MODEL_ID,
  resolveTurboCodeModelForAccessTier,
} from '@turbocode/common/constants/turbocode-models'
import {
  FREEBUCKS_TIMEZONE_HEADER,
  freebucksTimeZoneHeaders,
} from '@turbocode/common/util/freebucks-timezone'

import {
  callTurboCodeSession,
  classifyTurboCodeSessionRequestFailure,
  TurboCodeSessionRequestError,
  turbocodeSessionHost,
  turbocodeSessionUnreachableMessage,
  isTurboCodeSessionNetworkError,
  mergeCompactActiveSession,
} from '../turbocode-session-api'
import {
  newTurboCodeCliInstanceId,
  turbocodeSessionMetadata,
} from '../turbocode-session-identity'

let fetchSpy: ReturnType<typeof spyOn> | undefined

afterEach(() => {
  fetchSpy?.mockRestore()
  fetchSpy = undefined
})

test('a full-access pick reaches the session POST header unchanged', async () => {
  fetchSpy = spyOn(globalThis, 'fetch').mockResolvedValue(
    new Response(JSON.stringify({ status: 'none' }), {
      headers: { 'content-type': 'application/json' },
    }),
  )
  const resolved = resolveTurboCodeModelForAccessTier(
    TURBOCODE_GLM_V53_FLASH_MODEL_ID,
    'full',
  )

  await callTurboCodeSession('POST', 'test-token', { model: resolved })

  expect(fetchSpy).toHaveBeenCalledTimes(1)
  const [, init] = fetchSpy.mock.calls[0]!
  // The device zone, or no header where it is unknown (a remote host's UTC).
  expect(new Headers(init?.headers).get(FREEBUCKS_TIMEZONE_HEADER)).toBe(
    freebucksTimeZoneHeaders()[FREEBUCKS_TIMEZONE_HEADER] ?? null,
  )
  expect(new Headers(init?.headers).get('x-turbocode-model')).toBe(
    TURBOCODE_GLM_V53_FLASH_MODEL_ID,
  )
})

test('compact GET sends the compact-session header', async () => {
  fetchSpy = spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json({ status: 'active', model: 'model', instanceId: 'i1' }),
  )

  await callTurboCodeSession('GET', 'test-token', {
    instanceId: 'i1',
    compact: true,
  })

  const [, init] = fetchSpy.mock.calls[0]!
  expect(new Headers(init?.headers).get('x-turbocode-compact-session')).toBe('1')
})

test('multi-session polling beats only its own claim and retains compact polling', async () => {
  const instanceId = newTurboCodeCliInstanceId()
  fetchSpy = spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ status: 'none' }))
    .mockResolvedValueOnce(Response.json({ status: 'none' }))
  await callTurboCodeSession('GET', 'test-token', { instanceId, compact: true })
  const headers = new Headers(fetchSpy.mock.calls[0]![1]?.headers)
  expect(headers.get('x-turbocode-instance-id')).toBe(instanceId)
  expect(headers.get('x-turbocode-multi-session')).toBe('1')
  expect(headers.get('x-turbocode-heartbeat')).toBe('1')
  expect(headers.get('x-turbocode-compact-session')).toBe('1')
  expect(headers.get('x-turbocode-include-unused-rate-limits')).toBeNull()
  await callTurboCodeSession('GET', 'test-token', { instanceId })
  expect(
    new Headers(fetchSpy.mock.calls[1]![1]?.headers).get(
      'x-turbocode-include-unused-rate-limits',
    ),
  ).toBe('1')
})

test('limited-offer admission retains the globally capped single-session protocol', async () => {
  fetchSpy = spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json({ status: 'none' }),
  )
  await callTurboCodeSession('POST', 'test-token', {
    model: TURBOCODE_FABLE_5_1_MODEL_ID,
    multiSession: false,
  })
  const headers = new Headers(fetchSpy.mock.calls[0]![1]?.headers)
  expect(headers.get('x-turbocode-multi-session')).toBeNull()
  expect(headers.get('x-turbocode-purchase-continuity')).toBeNull()
  expect(headers.get('x-turbocode-desktop-attempt-id')).toBeNull()
  expect(turbocodeSessionMetadata('legacy-trial-id')).toEqual({
    turbocode_instance_id: 'legacy-trial-id',
  })
})

test('compact active state retains the admission quota and Freebucks snapshots', () => {
  const freebucks = freebucksFixture(5)
  const rateLimit = {
    model: 'model',
    limit: 5,
    period: 'pacific_day' as const,
    resetTimeZone: 'America/Los_Angeles' as const,
    resetAt: '2026-08-06T07:00:00.000Z',
    windowHours: 1,
    recentCount: 2,
    entitlementBreakdown: { base: 5, referral: 0, streak: 0 },
  }
  const merged = mergeCompactActiveSession(
    {
      status: 'active',
      accessTier: 'full',
      model: 'model',
      instanceId: 'i1',
      admittedAt: '2026-08-05T12:00:00.000Z',
      expiresAt: '2026-08-05T13:00:00.000Z',
      remainingMs: 1_000,
      rateLimit,
      freebucks,
    },
    {
      status: 'active',
      accessTier: 'full',
      model: 'model',
      instanceId: 'i1',
      admittedAt: '2026-08-05T12:00:00.000Z',
      expiresAt: '2026-08-05T13:00:00.000Z',
      remainingMs: 500,
    },
  )

  expect(merged).toMatchObject({ remainingMs: 500, rateLimit, freebucks })
  if (merged?.status !== 'active') throw new Error('expected active session')
  const unavailable = mergeCompactActiveSession(merged, {
    ...merged,
    freebucks: null,
  })
  expect(unavailable).toMatchObject({ freebucks: null })
  expect(
    mergeCompactActiveSession(unavailable, { ...merged, freebucks }),
  ).toMatchObject({ freebucks })
})

test('compact state requests a full refresh instead of carrying quota across models', () => {
  const merged = mergeCompactActiveSession(
    {
      status: 'active',
      accessTier: 'full',
      model: 'old-model',
      instanceId: 'i1',
      admittedAt: '2026-08-05T12:00:00.000Z',
      expiresAt: '2026-08-05T13:00:00.000Z',
      remainingMs: 1_000,
      rateLimit: {
        model: 'old-model',
        limit: 5,
        period: 'pacific_day',
        resetTimeZone: 'America/Los_Angeles',
        resetAt: '2026-08-06T07:00:00.000Z',
        windowHours: 1,
        recentCount: 2,
        entitlementBreakdown: { base: 5, referral: 0, streak: 0 },
      },
    },
    {
      status: 'active',
      accessTier: 'full',
      model: 'new-model',
      instanceId: 'i1',
      admittedAt: '2026-08-05T12:00:00.000Z',
      expiresAt: '2026-08-05T13:00:00.000Z',
      remainingMs: 500,
    },
  )

  expect(merged).toBeNull()
})

test('does not repeat a takeover POST after an ambiguous timeout', () => {
  const timeout = new DOMException('The operation timed out', 'TimeoutError')

  expect(classifyTurboCodeSessionRequestFailure('POST', timeout)).toBe('unknown')
  expect(classifyTurboCodeSessionRequestFailure('GET', timeout)).toBe('retry')
})

test('retries POST responses that cannot represent a committed takeover', async () => {
  fetchSpy = spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json(
      {
        error: 'service_overloaded',
        message: 'TurboCode session service is busy. Please retry shortly.',
      },
      { status: 503, headers: { 'retry-after': '10' } },
    ),
  )

  await expect(callTurboCodeSession('POST', 'test-token')).rejects.toMatchObject(
    {
      statusCode: 503,
      retryAfterMs: 10_000,
      errorCode: 'service_overloaded',
    },
  )

  expect(
    classifyTurboCodeSessionRequestFailure(
      'POST',
      new TurboCodeSessionRequestError(
        'busy',
        503,
        10_000,
        'service_overloaded',
      ),
    ),
  ).toBe('retry')
  expect(
    classifyTurboCodeSessionRequestFailure(
      'POST',
      new TurboCodeSessionRequestError('generic proxy 503', 503, 10_000),
    ),
  ).toBe('retry')
  expect(
    classifyTurboCodeSessionRequestFailure(
      'POST',
      new TurboCodeSessionRequestError('request timeout', 408, 10_000),
    ),
  ).toBe('retry')
  expect(
    classifyTurboCodeSessionRequestFailure(
      'POST',
      new TurboCodeSessionRequestError('edge rate limit', 429, 10_000),
    ),
  ).toBe('retry')
})

test('stops on terminal 4xx responses', () => {
  expect(
    classifyTurboCodeSessionRequestFailure(
      'POST',
      new TurboCodeSessionRequestError('unauthorized', 401),
    ),
  ).toBe('stop')
  expect(
    classifyTurboCodeSessionRequestFailure(
      'GET',
      new TurboCodeSessionRequestError('not found', 404),
    ),
  ).toBe('stop')
})

test('marks response loss and server errors after a POST as unknown outcomes', () => {
  expect(
    classifyTurboCodeSessionRequestFailure(
      'POST',
      new TypeError('fetch failed'),
    ),
  ).toBe('unknown')
  expect(
    classifyTurboCodeSessionRequestFailure(
      'POST',
      new TurboCodeSessionRequestError('internal error', 500),
    ),
  ).toBe('unknown')
  expect(
    classifyTurboCodeSessionRequestFailure(
      'GET',
      new TurboCodeSessionRequestError('internal error', 500),
    ),
  ).toBe('retry')
})

test('DELETE sends the held instance and preserves the server refund receipt', async () => {
  fetchSpy = spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json({ status: 'ended', freebucksRefund: 4 }),
  )
  const result = await callTurboCodeSession('DELETE', 'test-token', {
    instanceId: 'held-cli',
  })
  expect(result).toEqual({ status: 'ended', freebucksRefund: 4 })
  const [, init] = fetchSpy.mock.calls[0]!
  expect(new Headers(init?.headers).get('x-turbocode-instance-id')).toBe(
    'held-cli',
  )
})

test.each([404, 405])(
  'unsupported admission (%s) stops without legacy fallback',
  async (status) => {
    fetchSpy = spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response('Not found', { status }),
    )
    await expect(callTurboCodeSession('POST', 'test-token')).rejects.toThrow(
      'Reload or update TurboCode',
    )
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(String(fetchSpy.mock.calls[0]![0])).toEndWith('/session/admission')
    expect(
      new Headers(fetchSpy.mock.calls[0]![1]?.headers).get(
        'x-turbocode-wallet-spend-limit',
      ),
    ).toBe('session')
  },
)

// The landing screen used to print the runtime's error verbatim ("The operation
// timed out.", "fetch failed"). Users whose ISP could not route to the API host
// read that as a broken install. What is shown must name the host and the two
// things that help — and only for failures where nothing came back at all.
test('a request that got no answer is a network error, a refused one is not', () => {
  const timeout = new Error('The operation timed out.')
  timeout.name = 'TimeoutError'
  expect(isTurboCodeSessionNetworkError(timeout)).toBe(true)
  expect(isTurboCodeSessionNetworkError(new Error('fetch failed'))).toBe(true)
  const withCause = new Error('fetch failed')
  ;(withCause as Error & { cause: Error }).cause = new Error(
    'connect ECONNREFUSED 216.24.57.16:443',
  )
  expect(isTurboCodeSessionNetworkError(withCause)).toBe(true)
  expect(
    isTurboCodeSessionNetworkError(
      new Error('getaddrinfo ENOTFOUND turbocode.com'),
    ),
  ).toBe(true)

  expect(
    isTurboCodeSessionNetworkError(
      new TurboCodeSessionRequestError('slow down', 429),
    ),
  ).toBe(false)
  expect(
    isTurboCodeSessionNetworkError(new Error('Unexpected token < in JSON')),
  ).toBe(false)
  expect(isTurboCodeSessionNetworkError('fetch failed')).toBe(false)
})

test('the unreachable copy names the host and never blames the machine', () => {
  const msg = turbocodeSessionUnreachableMessage('www.turbocode.com')
  expect(msg).toContain('www.turbocode.com')
  expect(msg).toContain('turbocode.com/web')
  expect(msg).toContain('another ISP')
  expect(msg).not.toMatch(/reinstall|firewall|antivirus/i)
})

test('the session host is the API origin without scheme or path', () => {
  expect(turbocodeSessionHost()).toMatch(/^[a-z0-9.:-]+$/i)
  expect(turbocodeSessionHost()).not.toContain('/')
})
