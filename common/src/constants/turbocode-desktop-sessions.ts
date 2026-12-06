import {
  type TurboCodeAccessTier,
  type TurboCodeDesktopConcurrency,
} from './turbocode-model-entitlements'
import {
  TURBOCODE_GEMINI_38_FLASH_MODEL_ID,
  TURBOCODE_GPT_61_SOL_MODEL_ID,
  TURBOCODE_GPT_61_TERRA_MODEL_ID,
  TURBOCODE_GEMINI_4_ARGON_MODEL_ID,
  turbocodeModelIdMatches,
} from './turbocode-models'

/**
 * Claude Haiku 5.5 with full context, a catalog-only model: the server's
 * sessions name it by model id, Desktop's catalog picker by row key. The
 * 100k-context row (`fbc/claude-haiku-5.5-100k`) is a different model and
 * stays multi-tab.
 */
export const TURBOCODE_CLAUDE_HAIKU_55_MODEL_ID = 'fbc/claude-haiku-5.5'
export const TURBOCODE_CLAUDE_HAIKU_55_CATALOG_KEY = 'm-79293c5b7d'

/** Models that always use constrained Desktop concurrency. */
const TURBOCODE_DESKTOP_SLOT_BOUND_MODEL_IDS = [
  // A product choice per model. Metered admits stopped pairing ambiguously on
  // 2026-08-07, so being quota-metered no longer requires a slot; every other
  // row runs multi-tab, each tab buying its own session. GPT-6 Luna, MiMo 2.6
  // Pro and DeepSeek Flash fast mode sat here until 2026-10-14.
  TURBOCODE_GEMINI_38_FLASH_MODEL_ID,
  // GPT-6.1 Sol, the dearest row of all (2026-09-29), and Gemini 4 Argon on
  // the same card (2026-10-13).
  TURBOCODE_GPT_61_SOL_MODEL_ID,
  TURBOCODE_GEMINI_4_ARGON_MODEL_ID,
  // GPT-6.1 Terra (2026-10-26): one session a day, like Sol, so one tab.
  TURBOCODE_GPT_61_TERRA_MODEL_ID,
  // Claude Haiku 5.5 with full context, since 2026-10-14. Both names, so
  // the server and Desktop's catalog picker agree.
  TURBOCODE_CLAUDE_HAIKU_55_MODEL_ID,
  TURBOCODE_CLAUDE_HAIKU_55_CATALOG_KEY,
  // Muse Spark sat here from 2026-09-04 to 2026-10-10, held to one tab because
  // Meta rate-limited the Contributor tier per team. That limit is gone, so it
  // runs multi-tab like DeepSeek V4 Flash, each tab buying its own session.
] as const

const TURBOCODE_DESKTOP_CONCURRENCY_LIMITS = {
  free: { 'slot-bound': 1, 'multi-tab': 3 },
  // Free full access in the country tiers below (2026-10-29): 11% of those
  // accounts reached three ordinary tabs in two weeks and half of them then hit
  // the cap, with no sign it drove anyone away.
  freeWide: { 'slot-bound': 1, 'multi-tab': 5 },
  subscriber: { 'slot-bound': 3, 'multi-tab': 8 },
} as const

/** Country tiers (`TurboCodeCountryTier`) whose free full-access accounts get
 *  `freeWide`. Strings, because the CLI imports this module and the tier type
 *  lives in turbocode-freebucks (cut from the public export). */
const TURBOCODE_DESKTOP_WIDE_COUNTRY_TIERS: ReadonlySet<string> = new Set([
  'tier1',
  'tier2',
])

/**
 * Tabs in each bucket for an account the server exempts from the tab cap
 * (TurboCode admins, whose quota is already exempt), so a Projects coordinator
 * can fan out as many threads as it needs. Finite only because slot-bound
 * sessions are numbered slots; it is a runaway guard, not a product limit.
 */
export const TURBOCODE_DESKTOP_UNCAPPED_TAB_LIMIT = 64

export function turbocodeDesktopConcurrencyLimits(
  accessTier: TurboCodeAccessTier | null | undefined,
  hasPaidPlan: boolean,
  uncapped = false,
  countryTier?: string | null,
): Record<TurboCodeDesktopConcurrency, number> {
  if (uncapped) {
    return {
      'slot-bound': TURBOCODE_DESKTOP_UNCAPPED_TAB_LIMIT,
      'multi-tab': TURBOCODE_DESKTOP_UNCAPPED_TAB_LIMIT,
    }
  }
  if (accessTier === 'limited' && !hasPaidPlan) {
    return { 'slot-bound': 1, 'multi-tab': 0 }
  }
  if (hasPaidPlan) return TURBOCODE_DESKTOP_CONCURRENCY_LIMITS.subscriber
  return TURBOCODE_DESKTOP_WIDE_COUNTRY_TIERS.has(countryTier ?? '')
    ? TURBOCODE_DESKTOP_CONCURRENCY_LIMITS.freeWide
    : TURBOCODE_DESKTOP_CONCURRENCY_LIMITS.free
}

/**
 * Tabs one account may run at once on one model, given its Freebucks price at
 * session start: a free model buys parallel agents at no cost, so one tab.
 * Takes the price because the CLI imports this module and cannot import
 * turbocode-freebucks (cut from the public export).
 */
export function turbocodeDesktopModelTabLimit(
  sessionPrice: number | undefined,
  uncapped = false,
): number {
  return sessionPrice === 0 && !uncapped ? 1 : Infinity
}

export function getTurboCodeDesktopConcurrency(
  model: string,
  accessTier: TurboCodeAccessTier | null | undefined,
  hasPaidPlan = false,
): TurboCodeDesktopConcurrency {
  if (
    TURBOCODE_DESKTOP_SLOT_BOUND_MODEL_IDS.some((modelId) =>
      turbocodeModelIdMatches(model, modelId),
    )
  ) {
    return 'slot-bound'
  }
  return accessTier === 'limited' && !hasPaidPlan ? 'slot-bound' : 'multi-tab'
}

export function occupiesTurboCodeDesktopSlot(
  model: string,
  accessTier: TurboCodeAccessTier | null | undefined,
  hasPaidPlan = false,
): boolean {
  return (
    getTurboCodeDesktopConcurrency(model, accessTier, hasPaidPlan) ===
    'slot-bound'
  )
}

/** Idle time after which Desktop ends a hosted session and frees its slot. */
export const TURBOCODE_DESKTOP_IDLE_RELEASE_MS = 15 * 60 * 1000

/** Pins an end/refund request to one window of a stable Desktop tab. */
export const TURBOCODE_DESKTOP_ADMITTED_AT_HEADER =
  'x-turbocode-desktop-admitted-at'

/**
 * Names the app making a session call. TurboCode Desktop sends `desktop`:
 * current CLI builds share Desktop's multi-session header and table, so
 * nothing else on the wire tells the two apart.
 */
export const TURBOCODE_CLIENT_HEADER = 'x-turbocode-client'
export const TURBOCODE_CLIENT_DESKTOP = 'desktop'

/**
 * The calling app's own version (`0.0.212`, `1.4.0`), sent by the CLI and
 * Desktop on session calls and on chat completions (where the user agent is
 * the AI SDK's on every client). Observe-only: friction lines
 * (`turbocode_session_refused`) and the feedback flag line
 * (`prompt.feedback_flag`) carry it so a report can be tied to the build that
 * saw it. Never gates anything; a client may omit it.
 */
export const TURBOCODE_CLIENT_VERSION_HEADER = 'x-turbocode-client-version'

/** A random id TurboCode Desktop mints once per install and keeps across
 *  sign-ins. Not a credential. */
export const TURBOCODE_INSTALL_ID_HEADER = 'x-turbocode-install-id'

/**
 * Whether TurboCode Desktop's window was in front of the user when a
 * completions request left: `watching` (focused, recent input), `visible`
 * (on screen, another app focused) or `away` (hidden, minimized, locked or
 * idle). Omitted when the app cannot tell.
 */
export const TURBOCODE_ATTENTION_HEADER = 'x-turbocode-attention'
export const TURBOCODE_ATTENTION_STATES = ['watching', 'visible', 'away'] as const
export type TurboCodeAttention = (typeof TURBOCODE_ATTENTION_STATES)[number]

export function parseTurboCodeAttention(
  value: unknown,
): TurboCodeAttention | undefined {
  return (TURBOCODE_ATTENTION_STATES as readonly unknown[]).includes(value)
    ? (value as TurboCodeAttention)
    : undefined
}

/** Client-persisted identity for a possibly unacknowledged Desktop POST. */
export const TURBOCODE_DESKTOP_ATTEMPT_HEADER = 'x-turbocode-desktop-attempt-id'

/** Renew this tab's live paid hour in place: charge its price again and
 *  restart its hour. The value is a client UUID that makes retries
 *  charge once. */
export const TURBOCODE_SESSION_RENEWAL_HEADER = 'x-turbocode-session-renewal-id'

/** Versioned opt-in: instance ids become single-use execution claims. */
export const TURBOCODE_PURCHASE_CONTINUITY_HEADER =
  'x-turbocode-purchase-continuity'

/** Every claim a 0.0.197+ CLI mints on the purchase protocol starts with this.
 *  The server reads it to tell the CLI's claims from Desktop tabs: only a CLI
 *  claim can be the successor of a legacy single-session CLI hour. */
export const TURBOCODE_CLI_CLAIM_PREFIX = 'cli:'

export function isTurboCodeCliClaim(
  instanceId: string | null | undefined,
): boolean {
  return !!instanceId?.startsWith(TURBOCODE_CLI_CLAIM_PREFIX)
}
