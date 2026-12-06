import { describe, expect, test } from 'bun:test'

import {
  TURBOCODE_GPT_61_TERRA_MODEL_ID,
  TURBOCODE_LIMITED_TIER_PLAN_ONLY_MODEL_IDS,
  TURBOCODE_MODELS,
  TURBOCODE_PLAN_METERED_CATALOG_MODEL_IDS,
  TURBOCODE_PRO_ONLY_CATALOG_MODEL_IDS,
  TURBOCODE_PRO_ONLY_EVERY_SURFACE_MODEL_IDS,
  TURBOCODE_US_OR_PAID_MODEL_IDS,
  isTurboCodeSessionModelAllowedForAccessTier,
} from '../turbocode-models'
import {
  turbocodeDailySessionLimit,
  GPT_61_TERRA_MODEL_ID,
  GPT_61_TERRA_PROMOTIONAL,
} from '../turbocode-sol-promo'

/**
 * GPT-6.1 Terra's terms. At launch (product, 2026-10-26): a promotional 100
 * Freebucks, one session a day, open on every full-access account and a paid
 * plan at limited access. From 2026-11-03 (product, Victor): 150, two a day,
 * a paid plan on every surface at full access (not Sol's US exemption); at
 * limited access only a new account's Pro plan opens it
 * (packages/internal/.../new-account-catalog.ts).
 */
describe('GPT-6.1 Terra launch terms', () => {
  test('the leaf module and the catalog name the same id', () => {
    expect(GPT_61_TERRA_MODEL_ID).toBe(TURBOCODE_GPT_61_TERRA_MODEL_ID)
  })

  // The 100 Freebucks price is pinned in turbocode-freebucks.test.ts ("prices
  // every row"): that module is excluded from the public export, which this
  // published test may not import.
  test('is offered on every surface, labelled promotional', () => {
    const row = TURBOCODE_MODELS.find((m) => m.id === TURBOCODE_GPT_61_TERRA_MODEL_ID)
    expect(row).toBeDefined()
    expect((row as { promotional?: unknown }).promotional).toEqual(
      GPT_61_TERRA_PROMOTIONAL,
    )
  })

  test('is two sessions a day for every account', () => {
    expect(turbocodeDailySessionLimit(TURBOCODE_GPT_61_TERRA_MODEL_ID)).toBe(2)
    expect(GPT_61_TERRA_PROMOTIONAL.short).toBe('2 per day')
  })

  test('the tier gate admits it at full access (the paywall is admission’s), and not at limited access even with a plan', () => {
    expect(
      isTurboCodeSessionModelAllowedForAccessTier(TURBOCODE_GPT_61_TERRA_MODEL_ID, 'full', false),
    ).toBe(true)
    expect(
      isTurboCodeSessionModelAllowedForAccessTier(TURBOCODE_GPT_61_TERRA_MODEL_ID, 'limited', false),
    ).toBe(false)
    // Withdrawn from limited access on 2026-11-02 (a plan opened it from 10-26).
    expect(
      isTurboCodeSessionModelAllowedForAccessTier(TURBOCODE_GPT_61_TERRA_MODEL_ID, 'limited', true),
    ).toBe(false)
    expect(TURBOCODE_LIMITED_TIER_PLAN_ONLY_MODEL_IDS).toContain(TURBOCODE_GPT_61_TERRA_MODEL_ID)
    expect(TURBOCODE_PLAN_METERED_CATALOG_MODEL_IDS).toContain(TURBOCODE_GPT_61_TERRA_MODEL_ID)
  })

  test('is paywalled at full access on every surface, and not tied to the US', () => {
    expect(TURBOCODE_PRO_ONLY_CATALOG_MODEL_IDS).toContain(TURBOCODE_GPT_61_TERRA_MODEL_ID)
    expect(TURBOCODE_PRO_ONLY_EVERY_SURFACE_MODEL_IDS).toContain(
      TURBOCODE_GPT_61_TERRA_MODEL_ID,
    )
    expect(TURBOCODE_US_OR_PAID_MODEL_IDS).not.toContain(TURBOCODE_GPT_61_TERRA_MODEL_ID)
  })
})
