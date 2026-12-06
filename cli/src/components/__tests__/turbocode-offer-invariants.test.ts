// The CLI can offer two kinds of turbocode row: the picker grid, and the referral banner's earned
// GLM 5.2 action. Both end up as a POST the server gates, and as a free-mode root agent that has
// to allow the model — so a row this surface can show must survive all of it. Desktop shipped the
// mirror-image of this bug (an offered GLM row its own route answered 400 for), which is what
// these lock down here.

import { describe, expect, test } from 'bun:test'

import { getTurboCodeRootAgentIdForModel } from '@turbocode/common/constants/free-agents'
import {
  TURBOCODE_LIMITED_TIER_PLAN_ONLY_MODEL_IDS,
  TURBOCODE_PRO_ONLY_CATALOG_MODEL_IDS,
  getTurboCodeModelsForAccessTier,
  TURBOCODE_GLM_V52_MODEL_ID,
  TURBOCODE_GPT_6_LUNA_MODEL_ID,
  LIMITED_TURBOCODE_MODEL_ID,
} from '@turbocode/common/constants/turbocode-models'
import { turbocodeOfferViolations } from '@turbocode/common/testing/turbocode-offer-invariants'
import { turbocodePlanRequired } from '@turbocode/common/util/turbocode-model-selection'

import {
  resolveTurboCodeModelPickForSession,
  resolveTurboCodeModelSelectionForSession,
} from '../../hooks/use-turbocode-session'
import { turbocodeCliOfferedModelIds } from '../turbocode-model-selector'

import type { TurboCodeAccessTier } from '@turbocode/common/constants/turbocode-models'
import type { TurboCodeSessionResponse } from '../../types/turbocode-session'

function cliAcceptsModel(
  model: string,
  accessTier: TurboCodeAccessTier,
  hasPaidSubscription = false,
): boolean {
  const session: TurboCodeSessionResponse = {
    status: 'none',
    accessTier,
    ...(hasPaidSubscription
      ? { subscription: { tierId: 'starter', tiers: [] } }
      : {}),
  }
  return resolveTurboCodeModelPickForSession(model, session) === model
}

/** The plan-lock list the server sends a planless viewer on this tier
 *  (`planRequiredModelIds` in web/src/server/free-session/public-api.ts). */
const serverLockList = (accessTier: TurboCodeAccessTier) =>
  accessTier === 'full'
    ? TURBOCODE_PRO_ONLY_CATALOG_MODEL_IDS
    : TURBOCODE_LIMITED_TIER_PLAN_ONLY_MODEL_IDS

/** Whether the picker draws this row LOCKED for a planless account, both
 *  with the server's verdict and with the tier fallback an older server (or
 *  an unavailable balance) leaves it on. The two must agree. */
const lockedForPlanless = (model: string, accessTier: TurboCodeAccessTier) => {
  const withVerdict = turbocodePlanRequired(
    model,
    false,
    { planRequiredModelIds: serverLockList(accessTier) },
    accessTier,
  )
  expect(turbocodePlanRequired(model, false, undefined, accessTier)).toBe(
    withVerdict,
  )
  return withVerdict
}

describe('turbocode rows the CLI offers', () => {
  // Every row the picker offers a planless account is either USABLE on the
  // tier, or LOCKED: drawn with no price, and a press opens the plans page
  // instead of starting a session (`turbocodePlanRequired`). Locked rows are
  // listed at full access since 2026-09-21 and at limited access since
  // 2026-09-30, and the subscriber cases below hold them to the usable bar.
  for (const accessTier of ['full', 'limited'] as const) {
    test(`are all usable or locked on the ${accessTier} tier`, () => {
      expect(
        turbocodeOfferViolations({
          surface: `cli picker + referral banner (${accessTier})`,
          accessTier,
          offered: turbocodeCliOfferedModelIds(accessTier).filter(
            (model) =>
              // Full access admits a paid-only row at the tier layer (the plan
              // gate is `checkProOnlyModel`), so only limited needs the filter.
              accessTier === 'full' || !lockedForPlanless(model, accessTier),
          ),
          // the CLI's own resolver, which every session start runs the selection through: a model
          // it coerces away is one the user picked and never got
          accepts: (model) => cliAcceptsModel(model, accessTier),
          rootAgentIdFor: getTurboCodeRootAgentIdForModel,
          catalog: 'supported',
        }),
      ).toEqual([])
    })
  }

  // A paid plan reaches limited regions, so a limited-region subscriber's grid gains the models
  // their plan meters. Its own surface: the CLI's own resolver has to keep the pick too, or the
  // user picks the model they bought and the session starts on MiMo.
  test('are all usable on the limited tier for a subscriber', () => {
    expect(
      turbocodeOfferViolations({
        surface: 'cli picker + referral banner (limited, subscriber)',
        accessTier: 'limited',
        hasPaidSubscription: true,
        offered: turbocodeCliOfferedModelIds('limited', true),
        accepts: (model) => cliAcceptsModel(model, 'limited', true),
        rootAgentIdFor: getTurboCodeRootAgentIdForModel,
        catalog: 'supported',
      }),
    ).toEqual([])
  })

  // The plan widens what may be PICKED, never what the free pools give. Since
  // 2026-09-30 it does not change which rows are LISTED either — only which
  // are locked — so the two grids are the same rows.
  test('the limited grid keeps every free row for a subscriber', () => {
    const free = turbocodeCliOfferedModelIds('limited')
    const paid = turbocodeCliOfferedModelIds('limited', true)
    expect(paid).toEqual(free)
    for (const id of free) {
      expect(turbocodePlanRequired(id, true, undefined, 'limited')).toBe(false)
    }
  })

  // The locked rows at limited access are EXACTLY the ones the server locks
  // for a planless viewer there: a row locked here but open on the server
  // hides something admission allows, and one open here but locked on the
  // server is the offered-but-refused row this file exists to catch.
  test('the limited grid locks exactly the server-locked rows for a planless account', () => {
    const offered = turbocodeCliOfferedModelIds('limited')
    const locked = offered.filter((id) => lockedForPlanless(id, 'limited'))
    expect(locked).toEqual(
      offered.filter((id) =>
        TURBOCODE_LIMITED_TIER_PLAN_ONLY_MODEL_IDS.includes(id),
      ),
    )
    expect(locked.length).toBeGreaterThan(0)
  })

  test('a limited subscriber startup keeps their saved plan model selected', () => {
    const paidSession: TurboCodeSessionResponse = {
      status: 'none',
      accessTier: 'limited',
      subscription: { tierId: 'starter', tiers: [] },
    }
    const unpaidSession: TurboCodeSessionResponse = {
      status: 'none',
      accessTier: 'limited',
    }

    expect(
      resolveTurboCodeModelSelectionForSession(
        TURBOCODE_GPT_6_LUNA_MODEL_ID,
        paidSession,
        true,
      ),
    ).toBe(TURBOCODE_GPT_6_LUNA_MODEL_ID)
    expect(
      resolveTurboCodeModelSelectionForSession(
        TURBOCODE_GPT_6_LUNA_MODEL_ID,
        unpaidSession,
        true,
      ),
    ).toBe(LIMITED_TURBOCODE_MODEL_ID)
  })

  test('offers exactly the tier grid, with no reward row appended', () => {
    // Rewards are hours now, so nothing outside the grid is offered.
    for (const tier of ['full', 'limited'] as const) {
      expect(turbocodeCliOfferedModelIds(tier)).toEqual(
        getTurboCodeModelsForAccessTier(tier).map((m) => m.id),
      )
    }
  })

  // 'base2-free' is the fallback root, and its allowlist has never included the referral reward.
  // A GLM row that fell through to it would 403 with free_mode_invalid_agent_model on the first
  // turn instead of failing at selection, so the mapping is what keeps the reward runnable.
  test('the reward maps to its own root agent rather than the fallback', () => {
    expect(getTurboCodeRootAgentIdForModel(TURBOCODE_GLM_V52_MODEL_ID)).toBe(
      'base2-free-glm',
    )
  })
})
