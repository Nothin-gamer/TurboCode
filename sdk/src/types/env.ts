/**
 * SDK-specific environment variable types.
 *
 * Extends base types from common with SDK-specific vars for:
 * - Ripgrep binary path configuration
 * - WASM module directory
 */

import type { BaseEnv } from '@turbocode/common/types/contracts/env'

/**
 * SDK-specific env vars for binary paths and WASM.
 */
export type SdkEnv = BaseEnv & {
  // SDK-specific paths
  TURBOCODE_RG_PATH?: string
  TURBOCODE_WASM_DIR?: string

  // Registry publishers whose executable (handleSteps) agents may run
  TURBOCODE_TRUSTED_AGENT_PUBLISHERS?: string

  // Build flags
  VERBOSE?: string
  OVERRIDE_TARGET?: string
  OVERRIDE_PLATFORM?: string
  OVERRIDE_ARCH?: string
}
