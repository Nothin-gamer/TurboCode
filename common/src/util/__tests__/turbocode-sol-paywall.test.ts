import { describe, expect, it } from 'bun:test'

import {
  GEMINI_4_ARGON_MODEL_ID,
  GPT_61_SOL_MODEL_ID,
} from '../../constants/turbocode-sol-promo'
import {
  TURBOCODE_PRO_ONLY_CATALOG_MODEL_IDS,
  TURBOCODE_US_OR_PAID_MODEL_IDS,
} from '../../constants/turbocode-models'
import { turbocodePlanRequired } from '../turbocode-model-selection'

/**
 * GPT-6.1 Sol's and Gemini 4 Argon's paywall as every picker draws it
 * (Desktop, CLI, Web, mobile all call `turbocodePlanRequired`): the server
 * ships a per-viewer verdict, which leaves both out for a US viewer and in for
 * everyone else.
 */
for (const [name, modelId] of [
  ['GPT-6.1 Sol', GPT_61_SOL_MODEL_ID],
  ['Gemini 4 Argon', GEMINI_4_ARGON_MODEL_ID],
] as const) {
  describe(`the ${name} lock`, () => {
    const nonUsVerdict = {
      planRequiredModelIds: [...TURBOCODE_PRO_ONLY_CATALOG_MODEL_IDS],
    }
    const usVerdict = {
      planRequiredModelIds: TURBOCODE_PRO_ONLY_CATALOG_MODEL_IDS.filter(
        (id) => !TURBOCODE_US_OR_PAID_MODEL_IDS.includes(id),
      ),
    }

    it('is paid-only in the catalog, with the US as its one exemption', () => {
      expect(TURBOCODE_PRO_ONLY_CATALOG_MODEL_IDS).toContain(modelId)
      expect(TURBOCODE_US_OR_PAID_MODEL_IDS).toEqual([
        GPT_61_SOL_MODEL_ID,
        GEMINI_4_ARGON_MODEL_ID,
      ])
    })

    it('opens for a planless US viewer and locks for everyone else', () => {
      expect(turbocodePlanRequired(modelId, false, usVerdict)).toBe(false)
      expect(turbocodePlanRequired(modelId, false, nonUsVerdict)).toBe(true)
    })

    it('locks when the client has no verdict (fails closed) and opens on a plan', () => {
      expect(turbocodePlanRequired(modelId, false, null)).toBe(true)
      expect(turbocodePlanRequired(modelId, true, nonUsVerdict)).toBe(false)
    })

    it('keeps Gemini 3.8 Flash paid-only for the US too', () => {
      const gemini = 'google/gemini-3.8-flash'
      expect(turbocodePlanRequired(gemini, false, usVerdict)).toBe(true)
      expect(turbocodePlanRequired(gemini, true, usVerdict)).toBe(false)
    })

    it('draws Muse Spark 1.3 open for a planless full-access viewer', () => {
      const muse = 'meta/muse-spark-1.3-contributor'
      expect(turbocodePlanRequired(muse, false, nonUsVerdict)).toBe(false)
      expect(turbocodePlanRequired(muse, false, null, 'full')).toBe(false)
      expect(turbocodePlanRequired(muse, false, null, 'limited')).toBe(true)
    })
  })
}
