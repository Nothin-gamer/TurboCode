import { describe, expect, test } from 'bun:test'

import {
  formatPlanUnits,
  formatPlanWindows,
  turbocodeFreeWindowsSummary,
  turbocodePlanSummary,
} from '../turbocode-plan-summary'

import type { TurboCodeSubscriptionInfo } from '../../types/turbocode-session'

const USAGE = {
  dayUsed: 1.3,
  dayLimit: 2,
  fiveDayUsed: 3,
  fiveDayLimit: 6,
  monthUsed: 11,
  monthLimit: 50,
  dayPremiumUsed: 1,
  dayPremiumLimit: 2,
  dayResetAt: '2026-08-29T07:00:00.000Z',
  periodEndsAt: '2026-09-28T16:12:48.000Z',
  monthSpendUsd: 3.21,
  monthSpendLimitUsd: 40,
}

function info(
  overrides: Partial<TurboCodeSubscriptionInfo> = {},
): TurboCodeSubscriptionInfo {
  return {
    tierId: 'starter',
    tiers: [
      {
        id: 'starter',
        displayName: 'Starter',
        priceUsd: 8,
        firstPeriodPriceUsd: 2.5,
        dailySessions: 2,
        fiveDaySessions: 6,
        monthlySessions: 50,
        monthlySpendLimitUsd: 40,
        dailyPremiumSessions: 2,
        disclaimers: [],
        current: true,
        upgrade: false,
        downgrade: false,
      },
    ],
    usage: USAGE,
    ...overrides,
  }
}

describe('turbocodePlanSummary', () => {
  test('summarises a live plan', () => {
    const s = turbocodePlanSummary(info())!
    expect(s.tierName).toBe('Starter')
    expect(formatPlanWindows(s)).toBe(
      'today 1.3 of 2 · week 3 of 6 · month 11 of 50',
    )
    expect(s.blocked).toBeUndefined()
    expect(s).not.toHaveProperty('spend')
  })

  test('ignores retired spend blocks from an older server', () => {
    expect(
      turbocodePlanSummary(info({ blockedBy: 'monthly_spend' }))!.blocked,
    ).toBeUndefined()
  })

  test('absent for no plan, and for a server that omits usage', () => {
    expect(turbocodePlanSummary(undefined)).toBeUndefined()
    expect(turbocodePlanSummary(info({ tierId: null }))).toBeUndefined()
    expect(turbocodePlanSummary(info({ usage: undefined }))).toBeUndefined()
  })

  test('falls back to the raw tier id when the catalog misses it', () => {
    const s = turbocodePlanSummary(
      info({ tiers: [] as TurboCodeSubscriptionInfo['tiers'] }),
    )!
    expect(s.tierName).toBe('starter')
  })

  test.each([
    ['daily', USAGE.dayResetAt],
    ['premium_daily', USAGE.dayResetAt],
    ['monthly', USAGE.periodEndsAt],
  ] as const)('blockedBy %s names the binding reset', (blockedBy, resetsAt) => {
    const s = turbocodePlanSummary(info({ blockedBy }))!
    expect(s.blocked?.resetsAt).toBe(resetsAt)
    expect(s.blocked?.label.length).toBeGreaterThan(0)
  })

  test('the rolling weekly window names no reset instant', () => {
    const s = turbocodePlanSummary(info({ blockedBy: 'five_day' }))!
    expect(s.blocked?.label).toBe('weekly limit reached')
    expect(s.blocked?.resetsAt).toBeUndefined()
  })

  test('formatPlanUnits drops the .0 and keeps one decimal otherwise', () => {
    expect(formatPlanUnits(2)).toBe('2')
    expect(formatPlanUnits(0.5)).toBe('0.5')
    expect(formatPlanUnits(1.2999999)).toBe('1.3')
  })
})

describe('turbocodeFreeWindowsSummary', () => {
  test('mirrors the plan window shape so the two share one layout', () => {
    const s = turbocodeFreeWindowsSummary({
      dayUsed: 1,
      dayLimit: 4,
      weekUsed: 3,
      weekLimit: 14,
      monthUsed: 9,
      monthLimit: 40,
      dayResetAt: '2026-09-02T07:00:00Z',
      monthResetAt: '2026-10-01T07:00:00Z',
    })!
    expect(formatPlanWindows(s as never)).toBe(
      'today 1 of 4 · week 3 of 14 · month 9 of 40',
    )
  })
  test('absent block renders nothing', () => {
    expect(turbocodeFreeWindowsSummary(undefined)).toBeUndefined()
  })
})

describe('formatPlanUnits', () => {
  test('rounds float artefacts before formatting', () => {
    // `limit - used` on fractional session draws: 7 - 6.3 is 0.7000000000000002
    // in IEEE 754, which once rendered as a 40-character ring centre.
    expect(formatPlanUnits(7 - 6.3)).toBe('0.7')
    expect(formatPlanUnits(0.1 + 0.2)).toBe('0.3')
    expect(formatPlanUnits(3)).toBe('3')
    expect(formatPlanUnits(3.94)).toBe('3.9')
  })
})
