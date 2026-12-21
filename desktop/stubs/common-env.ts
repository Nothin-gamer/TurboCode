/**
 * Desktop values for the shared client environment object.
 *
 * The hosted schema requires public web settings (analytics, payments, support
 * address and the web app URL). The desktop app uses none of them, so the
 * bundle gets this fixed neutral object instead of the validation module and
 * its hosted defaults.
 */
import type { ClientEnv } from '../../common/src/types/contracts/env'

export const env = {
  NEXT_PUBLIC_CB_ENVIRONMENT: 'prod',
  NEXT_PUBLIC_TURBOCODE_APP_URL: '',
} as unknown as ClientEnv

export const IS_DEV = false
export const IS_TEST = false
export const IS_PROD = true
export const DEBUG_ANALYTICS = false
