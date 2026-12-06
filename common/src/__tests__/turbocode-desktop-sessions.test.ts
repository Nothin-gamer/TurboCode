import { describe, expect, test } from 'bun:test'

import { turbocodeLegacyModelDigest } from '../types/turbocode-model-catalog'
import {
  TURBOCODE_DEEPSEEK_V4_FLASH_FAST_MODEL_ID,
  TURBOCODE_DEEPSEEK_V4_FLASH_MODEL_ID,
  TURBOCODE_GEMINI_38_FLASH_MODEL_ID,
  TURBOCODE_GLM_V53_FLASH_MODEL_ID,
  TURBOCODE_GPT_6_LUNA_MODEL_ID,
  TURBOCODE_MIMO_V26_PRO_MODEL_ID,
  TURBOCODE_MODELS,
  TURBOCODE_MUSE_SPARK_MODEL_IDS,
  TURBOCODE_MUSE_SPARK_13_CONTRIBUTOR_MODEL_ID,
  TURBOCODE_SOLAR_PRO_4_MODEL_ID,
  TURBOCODE_WEB_PREMIUM_MODEL_IDS,
} from '../constants/turbocode-models'
import {
  TURBOCODE_CLAUDE_HAIKU_55_CATALOG_KEY,
  TURBOCODE_CLAUDE_HAIKU_55_MODEL_ID,
  TURBOCODE_DESKTOP_UNCAPPED_TAB_LIMIT,
  turbocodeDesktopConcurrencyLimits,
  turbocodeDesktopModelTabLimit,
  getTurboCodeDesktopConcurrency,
} from '../constants/turbocode-desktop-sessions'

describe('TurboCode Desktop session concurrency', () => {
  test('projects account ceilings', () => {
    expect(turbocodeDesktopConcurrencyLimits('full', false)).toEqual({
      'slot-bound': 1,
      'multi-tab': 3,
    })
    expect(turbocodeDesktopConcurrencyLimits('limited', false)).toEqual({
      'slot-bound': 1,
      'multi-tab': 0,
    })
    expect(turbocodeDesktopConcurrencyLimits('limited', true)).toEqual({
      'slot-bound': 3,
      'multi-tab': 8,
    })
  })

  test('free full access in country tiers 1 and 2 gets five ordinary tabs', () => {
    for (const countryTier of ['tier1', 'tier2']) {
      expect(
        turbocodeDesktopConcurrencyLimits('full', false, false, countryTier),
      ).toEqual({ 'slot-bound': 1, 'multi-tab': 5 })
      // A plan's ceilings and the limited tier's are unchanged.
      expect(
        turbocodeDesktopConcurrencyLimits('full', true, false, countryTier),
      ).toEqual({ 'slot-bound': 3, 'multi-tab': 8 })
      expect(
        turbocodeDesktopConcurrencyLimits('limited', false, false, countryTier),
      ).toEqual({ 'slot-bound': 1, 'multi-tab': 0 })
    }
    for (const countryTier of ['tier3', 'tier4', null, undefined]) {
      expect(
        turbocodeDesktopConcurrencyLimits('full', false, false, countryTier),
      ).toEqual({ 'slot-bound': 1, 'multi-tab': 3 })
    }
  })

  test('an uncapped account gets the runaway guard in every bucket and tier', () => {
    for (const tier of ['full', 'limited'] as const) {
      for (const paid of [false, true]) {
        expect(turbocodeDesktopConcurrencyLimits(tier, paid, true)).toEqual({
          'slot-bound': TURBOCODE_DESKTOP_UNCAPPED_TAB_LIMIT,
          'multi-tab': TURBOCODE_DESKTOP_UNCAPPED_TAB_LIMIT,
        })
      }
    }
    expect(turbocodeDesktopModelTabLimit(0)).toBe(1)
    expect(turbocodeDesktopModelTabLimit(0, true)).toBe(Infinity)
  })

  test('classifies models by tier and plan', () => {
    const cases = [
      [TURBOCODE_GEMINI_38_FLASH_MODEL_ID, 'full', false, 'slot-bound'],
      [`${TURBOCODE_GEMINI_38_FLASH_MODEL_ID}-20260922`, 'full', true, 'slot-bound'],
      // Claude Haiku 5.5 with full context is slot-bound since 2026-10-14,
      // under both of its names; its 100k-context row is not.
      [TURBOCODE_CLAUDE_HAIKU_55_MODEL_ID, 'full', false, 'slot-bound'],
      [TURBOCODE_CLAUDE_HAIKU_55_MODEL_ID, 'full', true, 'slot-bound'],
      [TURBOCODE_CLAUDE_HAIKU_55_CATALOG_KEY, 'full', true, 'slot-bound'],
      [`${TURBOCODE_CLAUDE_HAIKU_55_MODEL_ID}-100k`, 'full', true, 'multi-tab'],
      // GPT-6 Luna, MiMo 2.6 Pro and DeepSeek Flash fast mode are multi-tab
      // since 2026-10-14.
      [`${TURBOCODE_GPT_6_LUNA_MODEL_ID}-20260922`, 'full', false, 'multi-tab'],
      [TURBOCODE_MIMO_V26_PRO_MODEL_ID, 'full', true, 'multi-tab'],
      [TURBOCODE_DEEPSEEK_V4_FLASH_FAST_MODEL_ID, 'full', false, 'multi-tab'],
      [TURBOCODE_GPT_6_LUNA_MODEL_ID, 'limited', false, 'slot-bound'],
      [TURBOCODE_GLM_V53_FLASH_MODEL_ID, 'full', false, 'multi-tab'],
      [TURBOCODE_SOLAR_PRO_4_MODEL_ID, 'full', false, 'multi-tab'],
      [TURBOCODE_SOLAR_PRO_4_MODEL_ID, 'limited', false, 'slot-bound'],
      [TURBOCODE_SOLAR_PRO_4_MODEL_ID, 'limited', true, 'multi-tab'],
      [TURBOCODE_DEEPSEEK_V4_FLASH_MODEL_ID, 'limited', false, 'slot-bound'],
      // Muse Spark is multi-tab since 2026-10-10, when Meta lifted the
      // Contributor rate limit that held it to one tab.
      [TURBOCODE_MUSE_SPARK_13_CONTRIBUTOR_MODEL_ID, 'full', false, 'multi-tab'],
      [TURBOCODE_MUSE_SPARK_13_CONTRIBUTOR_MODEL_ID, 'full', true, 'multi-tab'],
      [TURBOCODE_MUSE_SPARK_13_CONTRIBUTOR_MODEL_ID, 'limited', true, 'multi-tab'],
    ] as const
    for (const [model, tier, paidPlan, expected] of cases) {
      expect(getTurboCodeDesktopConcurrency(model, tier, paidPlan)).toBe(
        expected,
      )
    }

    // Premium rows are slot-bound unless named multi-tab here, so a new
    // premium row takes one tab until someone decides otherwise.
    const multiTabPremium = new Set<string>([
      TURBOCODE_GPT_6_LUNA_MODEL_ID,
      TURBOCODE_MIMO_V26_PRO_MODEL_ID,
      TURBOCODE_DEEPSEEK_V4_FLASH_FAST_MODEL_ID,
    ])
    const desktopModels = new Set<string>(TURBOCODE_MODELS.map(({ id }) => id))
    for (const id of TURBOCODE_WEB_PREMIUM_MODEL_IDS) {
      if (desktopModels.has(id)) {
        expect(getTurboCodeDesktopConcurrency(id, 'full')).toBe(
          multiTabPremium.has(id) ? 'multi-tab' : 'slot-bound',
        )
      }
    }
    for (const id of TURBOCODE_MUSE_SPARK_MODEL_IDS) {
      expect(getTurboCodeDesktopConcurrency(id, 'full')).toBe('multi-tab')
    }
  })

  test("Haiku 5.5's catalog key is the default catalog's key for its id", () => {
    // packages/internal's defaultCatalogKey, which common cannot import.
    expect(TURBOCODE_CLAUDE_HAIKU_55_CATALOG_KEY).toBe(
      `m-${turbocodeLegacyModelDigest(`key:${TURBOCODE_CLAUDE_HAIKU_55_MODEL_ID}`).slice(0, 10)}`,
    )
  })
})
