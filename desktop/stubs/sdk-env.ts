import { BYOK_OPENROUTER_ENV_VAR } from '@turbocode/common/constants/byok'
import { getBaseEnv } from '@turbocode/common/env-process'

import type { SdkEnv } from '../../sdk/src/types/env'

/**
 * SDK environment helpers without the hosted runtime app URL or registry
 * publisher settings. Only the local process helpers and the user's own
 * OpenRouter key variable remain.
 */
export const isAllowedRuntimeAppUrl = (_value: string): boolean => false

export const getSdkEnv = (): SdkEnv => ({
  ...getBaseEnv(),
  TURBOCODE_RG_PATH: process.env.TURBOCODE_RG_PATH,
  TURBOCODE_WASM_DIR: process.env.TURBOCODE_WASM_DIR,
  VERBOSE: process.env.VERBOSE,
  OVERRIDE_TARGET: process.env.OVERRIDE_TARGET,
  OVERRIDE_PLATFORM: process.env.OVERRIDE_PLATFORM,
  OVERRIDE_ARCH: process.env.OVERRIDE_ARCH,
})

export const getTurboCodeApiKeyFromEnv = (): string | undefined => undefined

export const isCustomRuntimeAppUrlAllowed = (): boolean => false

export const getTrustedAgentPublishersFromEnv = (): string | undefined => undefined

export const getRuntimeAppUrlFromEnv = (): string | undefined => undefined

export const getSystemProcessEnv = (): NodeJS.ProcessEnv => process.env

const PROXY_ENV_VARS = [
  'HTTPS_PROXY',
  'https_proxy',
  'HTTP_PROXY',
  'http_proxy',
  'ALL_PROXY',
  'all_proxy',
] as const

export const isHttpProxyConfiguredFromEnv = (): boolean =>
  PROXY_ENV_VARS.some((name) => !!process.env[name])

export const getByokOpenrouterApiKeyFromEnv = (): string | undefined =>
  process.env[BYOK_OPENROUTER_ENV_VAR]
