import { createHash } from 'node:crypto'

import { describe, expect, mock, test } from 'bun:test'

import {
  TURBOCODE_DEVICE_KEY_HEADER,
  TURBOCODE_DEVICE_KEYS_PATH,
  TURBOCODE_DEVICE_SIGNATURE_HEADER,
  TURBOCODE_DEVICE_TIMESTAMP_HEADER,
  turbocodeDeviceSignaturePayload,
} from '../../types/turbocode-model-catalog'
import {
  base64UrlDecode,
  TurboCodeDeviceSigner,
  isTurboCodeDeviceKeyUnknownError,
  parseTurboCodeDeviceKeyRecord,
} from '../turbocode-device-signing'

import type { TurboCodeDeviceKeyRecord } from '../turbocode-device-signing'

const ACCOUNT = { token: 'tok-1', accountId: 'user-1', apiHost: 'https://api.test' }

function memoryStore(initial: TurboCodeDeviceKeyRecord | null = null) {
  const state = { record: initial, saves: 0 }
  return {
    state,
    store: {
      load: async () =>
        state.record ? parseTurboCodeDeviceKeyRecord(JSON.parse(JSON.stringify(state.record))) : null,
      save: async (record: TurboCodeDeviceKeyRecord) => {
        state.saves++
        state.record = JSON.parse(JSON.stringify(record))
      },
    },
  }
}

function registrar(answer: () => Response = () => Response.json({ keyId: 'key-1' })) {
  const calls: Array<{ url: string; init: RequestInit }> = []
  const fetchImpl = mock(async (url: unknown, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} })
    return answer()
  }) as unknown as typeof fetch
  return { calls, fetchImpl }
}

/** Verifies the three headers independently of the signer: node's SHA-256,
 *  the contract's payload, WebCrypto's Ed25519 verify. */
async function verifies(
  record: TurboCodeDeviceKeyRecord,
  headers: Record<string, string>,
  request: { method: string; url: string; body?: string; fetchId?: string | null },
): Promise<boolean> {
  const publicKey = await crypto.subtle.importKey(
    'raw',
    base64UrlDecode(record.publicKey) as BufferSource,
    { name: 'Ed25519' },
    false,
    ['verify'],
  )
  const payload = turbocodeDeviceSignaturePayload({
    method: request.method,
    path: new URL(request.url).pathname,
    timestampMs: Number(headers[TURBOCODE_DEVICE_TIMESTAMP_HEADER]),
    bodySha256: createHash('sha256').update(request.body ?? '').digest('hex'),
    fetchId: request.fetchId,
  })
  return crypto.subtle.verify(
    { name: 'Ed25519' },
    publicKey,
    base64UrlDecode(headers[TURBOCODE_DEVICE_SIGNATURE_HEADER]!) as BufferSource,
    new TextEncoder().encode(payload) as BufferSource,
  )
}

describe('TurboCodeDeviceSigner', () => {
  test('registers once, then signs a request that verifies against the contract payload', async () => {
    const { state, store } = memoryStore()
    const { calls, fetchImpl } = registrar()
    const signer = new TurboCodeDeviceSigner({
      store,
      client: 'cli',
      fetch: fetchImpl,
      now: () => 1_700_000_000_000,
    })
    const request = {
      method: 'POST',
      url: 'https://api.test/api/v1/chat/completions?x=1',
      body: '{"model":"fbm1.abc","messages":[]}',
      fetchId: 'fetch-9',
    }
    const headers = await signer.headers(ACCOUNT, request)
    expect(headers[TURBOCODE_DEVICE_KEY_HEADER]).toBe('key-1')
    expect(headers[TURBOCODE_DEVICE_TIMESTAMP_HEADER]).toBe('1700000000000')
    expect(await verifies(state.record!, headers, request)).toBe(true)
    // a different body, path or fetch id does not verify
    expect(await verifies(state.record!, headers, { ...request, body: '{}' })).toBe(false)
    expect(await verifies(state.record!, headers, { ...request, fetchId: null })).toBe(false)

    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).toBe(`https://api.test${TURBOCODE_DEVICE_KEYS_PATH}`)
    expect(new Headers(calls[0]!.init.headers).get('authorization')).toBe('Bearer tok-1')
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({
      publicKey: state.record!.publicKey,
      client: 'cli',
    })
    expect(base64UrlDecode(state.record!.publicKey)).toHaveLength(32)

    // a body-less request signs the empty body
    const get = { method: 'GET', url: 'https://api.test/api/v1/turbocode/session' }
    const getHeaders = await signer.headers(ACCOUNT, get)
    expect(await verifies(state.record!, getHeaders, get)).toBe(true)
    expect(calls).toHaveLength(1)
  })

  test('the key and its registration survive a restart; a new account or host registers once each', async () => {
    const { state, store } = memoryStore()
    const first = registrar()
    await new TurboCodeDeviceSigner({ store, client: 'cli', fetch: first.fetchImpl })
      .headers(ACCOUNT, { method: 'GET', url: 'https://api.test/x' })
    const publicKey = state.record!.publicKey

    const second = registrar(() => Response.json({ keyId: 'key-2' }))
    const signer = new TurboCodeDeviceSigner({ store, client: 'cli', fetch: second.fetchImpl })
    const headers = await signer.headers(ACCOUNT, { method: 'GET', url: 'https://api.test/x' })
    expect(headers[TURBOCODE_DEVICE_KEY_HEADER]).toBe('key-1')
    expect(second.calls).toHaveLength(0)
    expect(state.record!.publicKey).toBe(publicKey)

    await signer.headers({ ...ACCOUNT, accountId: 'user-2' }, { method: 'GET', url: 'https://api.test/x' })
    await signer.headers({ ...ACCOUNT, accountId: 'user-2' }, { method: 'GET', url: 'https://api.test/x' })
    await signer.headers({ ...ACCOUNT, apiHost: 'https://other.test' }, { method: 'GET', url: 'https://other.test/x' })
    expect(second.calls.map((c) => c.url)).toEqual([
      `https://api.test${TURBOCODE_DEVICE_KEYS_PATH}`,
      `https://other.test${TURBOCODE_DEVICE_KEYS_PATH}`,
    ])
    await signer.settled()
    expect(Object.keys(state.record!.registrations)).toHaveLength(3)
  })

  test('concurrent first requests share one registration', async () => {
    const { store } = memoryStore()
    const { calls, fetchImpl } = registrar()
    const signer = new TurboCodeDeviceSigner({ store, client: 'desktop', fetch: fetchImpl })
    const all = await Promise.all(
      [1, 2, 3].map(() => signer.headers(ACCOUNT, { method: 'GET', url: 'https://api.test/x' })),
    )
    expect(all.every((h) => h[TURBOCODE_DEVICE_KEY_HEADER] === 'key-1')).toBe(true)
    expect(calls).toHaveLength(1)
  })

  test('forgetting a registration registers again on the next request', async () => {
    const { store } = memoryStore()
    let next = 1
    const { calls, fetchImpl } = registrar(() => Response.json({ keyId: `key-${next++}` }))
    const signer = new TurboCodeDeviceSigner({ store, client: 'cli', fetch: fetchImpl })
    const request = { method: 'GET', url: 'https://api.test/x' }
    expect((await signer.headers(ACCOUNT, request))[TURBOCODE_DEVICE_KEY_HEADER]).toBe('key-1')
    signer.forgetRegistration(ACCOUNT)
    await signer.settled()
    expect((await signer.headers(ACCOUNT, request))[TURBOCODE_DEVICE_KEY_HEADER]).toBe('key-2')
    expect(calls).toHaveLength(2)
  })

  test('a failed registration sends unsigned and is not retried on every request', async () => {
    const { store } = memoryStore()
    let now = 1_000
    const { calls, fetchImpl } = registrar(() => new Response('nope', { status: 404 }))
    const signer = new TurboCodeDeviceSigner({ store, client: 'cli', fetch: fetchImpl, now: () => now })
    const request = { method: 'GET', url: 'https://api.test/x' }
    expect(await signer.headers(ACCOUNT, request)).toEqual({})
    expect(await signer.headers(ACCOUNT, request)).toEqual({})
    expect(calls).toHaveLength(1)
    now += 61 * 60_000
    expect(await signer.headers(ACCOUNT, request)).toEqual({})
    expect(calls).toHaveLength(2)
  })

  test('register: false never registers or generates, but signs with a registration it has', async () => {
    const { state, store } = memoryStore()
    const { calls, fetchImpl } = registrar()
    const signer = new TurboCodeDeviceSigner({ store, client: 'cli', fetch: fetchImpl })
    const request = { method: 'GET', url: 'https://api.test/api/v1/turbocode/models' }
    expect(await signer.headers(ACCOUNT, request, { register: false })).toEqual({})
    expect(calls).toHaveLength(0)
    expect(state.record).toBeNull()

    await signer.headers(ACCOUNT, request)
    const headers = await signer.headers(ACCOUNT, request, { register: false })
    expect(headers[TURBOCODE_DEVICE_KEY_HEADER]).toBe('key-1')
    expect(await verifies(state.record!, headers, request)).toBe(true)
  })

  test('no WebCrypto Ed25519: nothing is signed, stored or registered', async () => {
    const { state, store } = memoryStore()
    const { calls, fetchImpl } = registrar()
    const signer = new TurboCodeDeviceSigner({ store, client: 'cli', fetch: fetchImpl, subtle: null })
    expect(await signer.headers(ACCOUNT, { method: 'GET', url: 'https://api.test/x' })).toEqual({})
    expect(calls).toHaveLength(0)
    expect(state.record).toBeNull()
  })

  test('an Ed25519 the runtime refuses falls back to unsigned', async () => {
    const { store } = memoryStore()
    const { calls, fetchImpl } = registrar()
    const refusing = {
      generateKey: async () => {
        throw new Error('Ed25519 not supported')
      },
    } as unknown as SubtleCrypto
    const signer = new TurboCodeDeviceSigner({ store, client: 'cli', fetch: fetchImpl, subtle: refusing })
    expect(await signer.headers(ACCOUNT, { method: 'GET', url: 'https://api.test/x' })).toEqual({})
    expect(calls).toHaveLength(0)
  })

  test('a store that cannot be read turns signing off instead of replacing the key', async () => {
    const save = mock(async () => {})
    const { calls, fetchImpl } = registrar()
    const signer = new TurboCodeDeviceSigner({
      store: {
        load: async () => {
          throw new Error('keychain refused')
        },
        save,
      },
      client: 'desktop',
      fetch: fetchImpl,
    })
    expect(await signer.headers(ACCOUNT, { method: 'GET', url: 'https://api.test/x' })).toEqual({})
    expect(save).not.toHaveBeenCalled()
    expect(calls).toHaveLength(0)
  })

  test('a slow registration does not hold the request past waitMs, and signs the next one', async () => {
    const { store } = memoryStore()
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const fetchImpl = (async () => {
      await gate
      return Response.json({ keyId: 'late' })
    }) as unknown as typeof fetch
    const signer = new TurboCodeDeviceSigner({ store, client: 'cli', fetch: fetchImpl, waitMs: 20 })
    const request = { method: 'GET', url: 'https://api.test/x' }
    expect(await signer.headers(ACCOUNT, request)).toEqual({})
    release()
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect((await signer.headers(ACCOUNT, request))[TURBOCODE_DEVICE_KEY_HEADER]).toBe('late')
  })

  test('an account without a known id is scoped by its token', async () => {
    const { calls, fetchImpl } = registrar()
    const signer = new TurboCodeDeviceSigner({ store: memoryStore().store, client: 'cli', fetch: fetchImpl })
    const anon = { token: 't-a', apiHost: 'https://api.test' }
    await signer.headers(anon, { method: 'GET', url: 'https://api.test/x' })
    await signer.headers(anon, { method: 'GET', url: 'https://api.test/x' })
    await signer.headers({ ...anon, token: 't-b' }, { method: 'GET', url: 'https://api.test/x' })
    expect(calls).toHaveLength(2)
  })
})

test('isTurboCodeDeviceKeyUnknownError matches device-key codes only', () => {
  expect(isTurboCodeDeviceKeyUnknownError('turbocode_device_key_unknown')).toBe(true)
  expect(isTurboCodeDeviceKeyUnknownError('device_key_not_found')).toBe(true)
  expect(isTurboCodeDeviceKeyUnknownError('invalid_device_key')).toBe(true)
  expect(isTurboCodeDeviceKeyUnknownError('turbocode_catalog_stale')).toBe(false)
  expect(isTurboCodeDeviceKeyUnknownError('not_found')).toBe(false)
  expect(isTurboCodeDeviceKeyUnknownError(undefined)).toBe(false)
})
