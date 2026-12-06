import { describe, test, expect } from 'bun:test'

import { holdsLiveTurboCodeSlot } from '../../utils/turbocode-session-api'

import type { TurboCodeSessionResponse } from '../../types/turbocode-session'

// Gate predicate for both the message queue (may queued work still be sent?)
// and slot release (is there a server row to DELETE?). The load-bearing cases
// are the two 'ended' variants: WITH an instance id we're inside the server's
// grace window and requests are still admissible; WITHOUT one the session is
// fully over and any request would be rejected by the chat-completions gate.

const activeSession: TurboCodeSessionResponse = {
  status: 'active',
  accessTier: 'full',
  instanceId: 'inst-1',
  model: 'deepseek/deepseek-v4',
  admittedAt: new Date().toISOString(),
  expiresAt: new Date(Date.now() + 60_000).toISOString(),
  remainingMs: 60_000,
}

describe('holdsLiveTurboCodeSlot', () => {
  test('active session holds a slot', () => {
    expect(holdsLiveTurboCodeSlot(activeSession)).toBe(true)
  })

  test('ended WITH instance id (grace window) still holds a slot', () => {
    expect(
      holdsLiveTurboCodeSlot({ status: 'ended', instanceId: 'inst-1' }),
    ).toBe(true)
  })

  test('ended WITHOUT instance id (post-grace) does not hold a slot', () => {
    expect(holdsLiveTurboCodeSlot({ status: 'ended' })).toBe(false)
  })

  test('null session does not hold a slot', () => {
    expect(holdsLiveTurboCodeSlot(null)).toBe(false)
  })

  test('pre-join and terminal states do not hold a slot', () => {
    expect(holdsLiveTurboCodeSlot({ status: 'none' })).toBe(false)
    expect(holdsLiveTurboCodeSlot({ status: 'superseded' })).toBe(false)
    expect(
      holdsLiveTurboCodeSlot({ status: 'takeover_prompt', model: 'm' }),
    ).toBe(false)
  })
})
