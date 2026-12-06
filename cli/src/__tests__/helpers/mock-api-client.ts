import { mock } from 'bun:test'

import type { TurboCodeApiClient } from '../../utils/turbocode-api'

export interface MockApiClientOverrides {
  get?: ReturnType<typeof mock>
  post?: ReturnType<typeof mock>
  put?: ReturnType<typeof mock>
  patch?: ReturnType<typeof mock>
  delete?: ReturnType<typeof mock>
  request?: ReturnType<typeof mock>
  me?: ReturnType<typeof mock>
  usage?: ReturnType<typeof mock>
  loginCode?: ReturnType<typeof mock>
  loginStatus?: ReturnType<typeof mock>
  publish?: ReturnType<typeof mock>
  logout?: ReturnType<typeof mock>
  feedback?: ReturnType<typeof mock>
  baseUrl?: string
  authToken?: string
}

/**
 * Default OK response for mock API methods.
 * Returns { ok: true, status: 200 } without data, matching our ApiResponse type
 * where `data` is optional for responses without a body.
 */
const defaultOkResponse = () =>
  Promise.resolve({ ok: true as const, status: 200 })

/**
 * Creates a mock TurboCodeApiClient with sensible defaults.
 * All methods return { ok: true, status: 200 } by default.
 * Pass overrides to customize specific methods.
 */
export const createMockApiClient = (
  overrides: MockApiClientOverrides = {},
): TurboCodeApiClient => ({
  get: (overrides.get ?? mock(defaultOkResponse)) as TurboCodeApiClient['get'],
  post: (overrides.post ??
    mock(defaultOkResponse)) as TurboCodeApiClient['post'],
  put: (overrides.put ?? mock(defaultOkResponse)) as TurboCodeApiClient['put'],
  patch: (overrides.patch ??
    mock(defaultOkResponse)) as TurboCodeApiClient['patch'],
  delete: (overrides.delete ??
    mock(defaultOkResponse)) as TurboCodeApiClient['delete'],
  request: (overrides.request ??
    mock(defaultOkResponse)) as TurboCodeApiClient['request'],
  me: (overrides.me ?? mock(defaultOkResponse)) as TurboCodeApiClient['me'],
  usage: (overrides.usage ??
    mock(defaultOkResponse)) as TurboCodeApiClient['usage'],
  loginCode: (overrides.loginCode ??
    mock(defaultOkResponse)) as TurboCodeApiClient['loginCode'],
  loginStatus: (overrides.loginStatus ??
    mock(defaultOkResponse)) as TurboCodeApiClient['loginStatus'],
  publish: (overrides.publish ??
    mock(defaultOkResponse)) as TurboCodeApiClient['publish'],
  logout: (overrides.logout ??
    mock(defaultOkResponse)) as TurboCodeApiClient['logout'],
  feedback: (overrides.feedback ??
    mock(defaultOkResponse)) as TurboCodeApiClient['feedback'],
  baseUrl: overrides.baseUrl ?? 'https://test.turbocode.com',
  authToken: overrides.authToken,
})
