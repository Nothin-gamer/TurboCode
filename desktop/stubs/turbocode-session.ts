/**
 * Hosted session-gate codes kept for the shared runtime's response handling.
 *
 * Desktop runs have no hosted session, so only the gate lookup shape remains.
 */
export const TURBOCODE_GATE_CODES = {
  waiting_room_required: { status: 428, endsTheSession: true },
  session_expired: { status: 410, endsTheSession: true },
  session_superseded: { status: 409, endsTheSession: true },
  session_limit_reached: { status: 409, endsTheSession: false },
} as const

export type TurboCodeGateCode = keyof typeof TURBOCODE_GATE_CODES

export function getTurboCodeGateCode(output: {
  error?: string | undefined
  statusCode?: number | undefined
}): TurboCodeGateCode | null {
  const code = output.error
  if (!code || !Object.hasOwn(TURBOCODE_GATE_CODES, code)) return null
  const gate = TURBOCODE_GATE_CODES[code as TurboCodeGateCode]
  return gate.status === output.statusCode ? (code as TurboCodeGateCode) : null
}
