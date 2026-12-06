import { env, IS_DEV, IS_TEST, IS_PROD } from '@turbocode/common/env'

import { getRuntimeAppUrlFromEnv } from './env'

export { IS_DEV, IS_TEST, IS_PROD }

export const TURBOCODE_BINARY = 'turbocode'

/** URL baked in at bundle time (CLI / local dev shell). */
const bundledWebsiteUrl = env.NEXT_PUBLIC_TURBOCODE_APP_URL

/**
 * Resolve the TurboCode backend base URL at call time. Remote hosts that bundle
 * the SDK (Convex Node actions, Next server routes) must not rely on the
 * bundle-time value: esbuild can inline a dev-machine localhost URL that the
 * remote runtime cannot reach. Deployment env wins when present.
 */
export function getWebsiteUrl(): string {
  return (getRuntimeAppUrlFromEnv() ?? bundledWebsiteUrl).replace(/\/$/, '')
}

/** @deprecated Prefer {@link getWebsiteUrl} for runtime resolution. */
export const WEBSITE_URL = bundledWebsiteUrl
