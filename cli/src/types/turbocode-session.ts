export type { TurboCodeSessionServerResponse } from '@turbocode/common/types/turbocode-session'

import type { TurboCodeSessionServerResponse } from '@turbocode/common/types/turbocode-session'

/**
 * CLI session shape. Most states are wire-level `/api/v1/turbocode/session`
 * responses; `takeover_prompt` asks before displacing a server-named holder
 * at capacity (or taking over the legacy single-session trial).
 */
export type TurboCodeSessionResponse =
  | TurboCodeSessionServerResponse
  | {
      status: 'takeover_prompt'
      model: string
      /** Only this server-named holder may be displaced on confirmation. */
      currentInstanceId?: string
      message?: string
    }

/** On the wire of an `active` `/api/v1/turbocode/session` answer, every one of them (the compact
 *  heartbeat included): this account's background commands may wake its agent. Absent: never. */
export type TurboCodeBackgroundWakes = { backgroundWakes?: boolean }

export type TurboCodeSessionStatus = TurboCodeSessionResponse['status']
