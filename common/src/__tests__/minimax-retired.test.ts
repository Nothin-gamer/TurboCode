/**
 * MiniMax M3 was withdrawn from free mode on 2026-08-20 (on cost) and answered
 * with the retired-model 410 from 2026-10-01; on 2026-10-24 product retired
 * MiniMax from TurboCode altogether, together with the catalog-only MiniMax
 * M3.1 Flash row (whose half is pinned in
 * web/src/server/model-catalog/__tests__/model-catalog.test.ts).
 *
 * Like ox-alpha.test.ts, these tests pin a RETIREMENT and the two halves of it
 * that a later reader would otherwise "tidy" in opposite directions:
 *
 *   - it is out of every picker and every quota or offer list, on every
 *     surface and at every tier;
 *   - it is still a RECOGNISED id, with its roots still allowlisted to it.
 *
 * The second half is what tells a released CLI or Desktop binary (which holds
 * the pick in its compiled-in catalog and its roots in its bundled agents) to
 * update, instead of refusing an unknown id it will retry forever (#1801).
 */
import { describe, expect, it } from 'bun:test'

import {
  DEFAULT_TURBOCODE_MODEL_ID,
  FALLBACK_TURBOCODE_MODEL_ID,
  TURBOCODE_MINIMAX_M3_MODEL_ID,
  TURBOCODE_MODELS,
  TURBOCODE_PAUSED_FREE_MODEL_IDS,
  TURBOCODE_RETIRED_MODEL_IDS,
  TURBOCODE_STANDARD_MODEL_IDS,
  TURBOCODE_TRACED_MODEL_IDS,
  TURBOCODE_WEB_ALL_MODELS,
  TURBOCODE_WEB_GEO_EXEMPT_MODEL_IDS,
  TURBOCODE_WEB_LIMITED_MODEL_IDS,
  TURBOCODE_WEB_MODELS,
  TURBOCODE_WEB_PREMIUM_MODEL_IDS,
  turbocodeRetiredModelAvailabilityLabel,
  turbocodeRetiredModelMessage,
  getTurboCodeModelsForAccessTier,
  isTurboCodeModelId,
  isTurboCodePausedFreeModelId,
  isTurboCodeRetiredModelId,
  isTurboCodeSessionModelAllowedForAccessTier,
  isTurboCodeSessionModelId,
  isTurboCodeWebModelAllowedForLimitedTier,
  isTurboCodeWebModelId,
  isSupportedTurboCodeModelId,
  LIMITED_TURBOCODE_MODEL_IDS,
  SUPPORTED_TURBOCODE_MODELS,
} from '../constants/turbocode-models'
import {
  FREE_MODE_AGENT_MODELS,
  TURBOCODE_CLI_BASE3_AGENT_ID_BY_MODEL,
  TURBOCODE_ROOT_AGENT_ID_BY_MODEL,
  TURBOCODE_ROOT_AGENT_IDS,
  TURBOCODE_WEB_BASE3_AGENT_ID_BY_MODEL,
} from '../constants/free-agents'
import { turbocodePickerPlacement } from '../util/turbocode-picker-sections'

const M3 = TURBOCODE_MINIMAX_M3_MODEL_ID
const DATED = `${M3}-20260211`
const isMiniMaxName = (name: string) => /minimax/i.test(name)

describe('MiniMax is offered on no TurboCode surface', () => {
  it('is in no picker list: CLI, Desktop, Web/Cloud, either tier', () => {
    for (const models of [
      TURBOCODE_MODELS,
      TURBOCODE_WEB_MODELS,
      TURBOCODE_WEB_ALL_MODELS,
      getTurboCodeModelsForAccessTier('full'),
      getTurboCodeModelsForAccessTier('limited'),
    ]) {
      expect(models.map((m) => m.id)).not.toContain(M3)
      // By name as well: no other row may carry MiniMax into a picker.
      expect(models.filter((m) => isMiniMaxName(m.displayName))).toEqual([])
    }
    expect(isTurboCodeModelId(M3)).toBe(false)
    expect(isTurboCodeWebModelId(M3)).toBe(false)
    expect(isTurboCodeWebModelId(M3, { includeGodOnly: true })).toBe(false)
  })

  it('is in no quota, price or limited-tier list', () => {
    expect(TURBOCODE_WEB_PREMIUM_MODEL_IDS as readonly string[]).not.toContain(M3)
    expect(TURBOCODE_STANDARD_MODEL_IDS as readonly string[]).not.toContain(M3)
    expect(LIMITED_TURBOCODE_MODEL_IDS as readonly string[]).not.toContain(M3)
    expect(TURBOCODE_WEB_GEO_EXEMPT_MODEL_IDS as readonly string[]).not.toContain(M3)
    expect(TURBOCODE_WEB_LIMITED_MODEL_IDS as readonly string[]).not.toContain(M3)
    expect(isTurboCodeWebModelAllowedForLimitedTier(M3)).toBe(false)
    // Unpriced (no Freebucks entry) is pinned in turbocode-freebucks.test.ts:
    // that module is excluded from the public export, so this file may not
    // import it.
    expect(TURBOCODE_TRACED_MODEL_IDS as readonly string[]).not.toContain(M3)
  })

  it('is refused at session admission on both tiers, dated builds included', () => {
    for (const id of [M3, DATED]) {
      expect(isTurboCodeSessionModelAllowedForAccessTier(id, 'full')).toBe(false)
      expect(isTurboCodeSessionModelAllowedForAccessTier(id, 'limited')).toBe(
        false,
      )
    }
  })

  it('has no compiled picker placement', () => {
    const fallback = { premium: true, locked: false, price: undefined }
    expect(turbocodePickerPlacement([M3], fallback)).toMatchObject({
      order: Number.POSITIVE_INFINITY,
      more: true,
    })
  })

  it('is not the default or the fallback anything steps down to', () => {
    expect(DEFAULT_TURBOCODE_MODEL_ID).not.toBe(M3)
    expect(FALLBACK_TURBOCODE_MODEL_ID).not.toBe(M3)
  })
})

describe('MiniMax M3 is RETIRED, not deleted', () => {
  it('is paused and retired, so both admission and completions answer it', () => {
    expect(TURBOCODE_PAUSED_FREE_MODEL_IDS).toContain(M3)
    expect(TURBOCODE_RETIRED_MODEL_IDS).toContain(M3)
    for (const id of [M3, DATED]) {
      expect(isTurboCodePausedFreeModelId(id)).toBe(true)
      expect(isTurboCodeRetiredModelId(id)).toBe(true)
    }
  })

  /**
   * The load-bearing half. Dropping the row from SUPPORTED looks like
   * finishing the scrub and is the outage: admission can only refuse an id it
   * does not recognise, and the completions route cannot name it.
   */
  it('stays a recognised id, and the answer tells the client to update', () => {
    expect(SUPPORTED_TURBOCODE_MODELS.some((m) => m.id === M3)).toBe(true)
    expect(isSupportedTurboCodeModelId(M3)).toBe(true)
    expect(isTurboCodeSessionModelId(M3)).toBe(true)
    // Completions: 410 turbocode_model_retired with this message.
    const message = turbocodeRetiredModelMessage(M3)
    expect(message).toContain('MiniMax M3 is no longer available')
    expect(message).toContain('npm install -g turbocode@latest')
    expect(message).toContain('TurboCode Desktop')
    // Admission: 409 model_unavailable, withdrawn, with this label.
    expect(turbocodeRetiredModelAvailabilityLabel()).toContain('update TurboCode')
  })

  it('keeps its roots allowlisted to M3 alone, which is how the 410 knows them', () => {
    // web/src/llm-api/retired-model-agents.ts derives the retired roots from
    // FREE_MODE_AGENT_MODELS: an agent pinned to retired models only. Drop
    // these entries and a released binary sending `base2-free-minimax-m3`
    // gets a generic refusal instead of "update TurboCode".
    expect(TURBOCODE_ROOT_AGENT_ID_BY_MODEL[M3]).toBe('base2-free-minimax-m3')
    expect(TURBOCODE_WEB_BASE3_AGENT_ID_BY_MODEL[M3]).toBe('base3-free-minimax-m3')
    expect(TURBOCODE_CLI_BASE3_AGENT_ID_BY_MODEL[M3]).toBe('base3-free-minimax-m3')
    for (const id of ['base2-free-minimax-m3', 'base3-free-minimax-m3']) {
      expect(TURBOCODE_ROOT_AGENT_IDS as readonly string[]).toContain(id)
    }
    for (const id of [
      'base2-free-minimax-m3',
      'base3-free-minimax-m3',
      'code-reviewer-minimax-m3',
    ]) {
      // Pinned to exactly one model: a retired root that widened would be a
      // door onto everything it allows.
      expect([...(FREE_MODE_AGENT_MODELS[id] ?? [])]).toEqual([M3])
    }
  })
})
