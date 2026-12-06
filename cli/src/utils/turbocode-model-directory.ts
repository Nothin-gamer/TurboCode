/**
 * Every question the CLI asks about a TurboCode model, behind one seam.
 *
 * Two implementations, and exactly one is live at a time:
 *
 * - `compiledTurboCodeModelDirectory`: the compiled catalog and plain model
 *   ids, delegating to the same `turbocode-models` functions the CLI called
 *   before the server catalog existed. Fallback mode (an older server, the
 *   network) is this object, so it must stay a pure pass-through.
 * - `catalogTurboCodeModelDirectory(catalog)`: the server catalog
 *   (docs/turbocode-model-catalog.md). Every "model id" it hands out or accepts
 *   is a catalog KEY, because that is what a catalog-aware session response
 *   carries wherever it used to carry a model id. A legacy id still resolves,
 *   through the row's `legacyDigests`, so a pick or a relaunch record written
 *   before the catalog lands on its row.
 *
 * Keys and model ids never collide (keys carry no `/` and are opaque), which
 * is what lets a store hold either kind in one field across a mode switch.
 *
 * Nothing here selects a model on the wire. The HANDLE does that, and it is
 * looked up at send time (`turbocodeCatalogHandleFor`), never stored.
 */
import {
  FALLBACK_TURBOCODE_MODEL_ID,
  TURBOCODE_DEFAULT_CONTEXT_WINDOW,
  TURBOCODE_LIMITED_OFFER_MODEL_IDS,
  TURBOCODE_MODEL_CONTEXT_WINDOWS,
  turbocodeWithdrawnModelMessage,
  getTurboCodeModel,
  getTurboCodeModelDefaultEffort,
  getTurboCodeModelEfforts,
  getTurboCodeModelSupersededBy,
  getTurboCodeModelUnavailableLabel,
  getTurboCodeModelsForAccessTier,
  getRecommendedTurboCodeModelId,
  isTurboCodeLimitedOfferModelId,
  isTurboCodeModelAvailable,
  isTurboCodeModelId,
  isTurboCodePremiumModelId,
  isSupportedTurboCodeModelId,
  resolveTurboCodeModelForAccessTier,
  resolveSupportedTurboCodeModel,
} from '@turbocode/common/constants/turbocode-models'
import {
  findTurboCodeCatalogRowForLegacyId,
  listableTurboCodeCatalogRows,
} from '@turbocode/common/types/turbocode-model-catalog'
import { turbocodePlanRequired } from '@turbocode/common/util/turbocode-model-selection'

import type {
  TurboCodeAccessTier,
  TurboCodeModelOption,
} from '@turbocode/common/constants/turbocode-models'
import type { ReasoningEffort } from '@turbocode/common/constants/reasoning-effort'
import type {
  TurboCodeCatalogBadge,
  TurboCodeCatalogRow,
  TurboCodeModelCatalog,
} from '@turbocode/common/types/turbocode-model-catalog'
import type { TurboCodeFreebucksInfo } from '@turbocode/common/types/turbocode-session'

export interface TurboCodeModelDirectory {
  /** The catalog this directory answers from; null in fallback mode. */
  readonly catalog: TurboCodeModelCatalog | null
  /** The picker's rows for this viewer, in list order (before any price sort). */
  pickerModels(
    accessTier: TurboCodeAccessTier | null | undefined,
    hasPaidSubscription: boolean,
  ): readonly TurboCodeModelOption[]
  /** The row for an id (or key); an unknown one gets a best-effort row, as
   *  `getTurboCodeModel` does, so display code never has to null-check. */
  get(id: string): TurboCodeModelOption
  /** A model this client can name at all (`isSupportedTurboCodeModelId`). */
  isKnown(id: string | null | undefined): boolean
  /** A model the picker offers (`isTurboCodeModelId`). */
  isPickerModel(id: string | null | undefined): boolean
  /** The catalog row behind an id or key; always undefined in fallback mode. */
  row(id: string | null | undefined): TurboCodeCatalogRow | undefined
  efforts(id: string | null | undefined): readonly ReasoningEffort[] | null
  defaultEffort(id: string | null | undefined): ReasoningEffort | null
  isAvailable(id: string, now: Date): boolean
  unavailableLabel(id: string, now: Date): string | undefined
  isPremium(id: string | null | undefined): boolean
  isLimitedOffer(id: string | null | undefined): boolean
  /** The always-joinable row a pick steps down to. */
  readonly fallbackModelId: string
  recommendedModelId(
    accessTier: TurboCodeAccessTier | null | undefined,
    options?: { premiumExhausted?: boolean },
  ): string
  supersededBy(
    id: string,
    visibleIds: readonly string[],
  ): TurboCodeModelOption['supersededBy'] | undefined
  /** Whether the picker draws this row locked (paid plan required). */
  planRequired(
    id: string,
    hasPaidSubscription: boolean,
    freebucks: TurboCodeFreebucksInfo | null | undefined,
    /** Fallback mode only: the resolved access tier, read when the server
     *  sent no verdict (see `turbocodePlanRequired`). */
    accessTier?: TurboCodeAccessTier | null,
  ): boolean
  /** The pill set a row carries. Fallback mode draws its compiled flags
   *  itself and gets none here. */
  badges(id: string): readonly TurboCodeCatalogBadge[]
  contextWindow(id: string | null | undefined): number
  /** What an arbitrary stored value selects (`resolveSupportedTurboCodeModel`). */
  resolveSelection(id: string | null | undefined): string
  /** What an explicit pick sends to admission for this viewer. */
  resolveForAccessTier(
    id: string,
    accessTier: TurboCodeAccessTier | null | undefined,
    hasPaidSubscription: boolean,
  ): string
  withdrawnMessage(id: string): string
  /** Where a locked row's press goes; undefined means the CLI's own page. */
  readonly plansUrl: string | undefined
}

export const compiledTurboCodeModelDirectory: TurboCodeModelDirectory = {
  catalog: null,
  pickerModels: (accessTier, hasPaidSubscription) =>
    getTurboCodeModelsForAccessTier(accessTier, hasPaidSubscription),
  get: (id) => getTurboCodeModel(id),
  isKnown: (id) => isSupportedTurboCodeModelId(id),
  isPickerModel: (id) => isTurboCodeModelId(id),
  row: () => undefined,
  efforts: (id) => getTurboCodeModelEfforts(id),
  defaultEffort: (id) => getTurboCodeModelDefaultEffort(id),
  isAvailable: (id, now) => isTurboCodeModelAvailable(id, now),
  unavailableLabel: (id, now) => getTurboCodeModelUnavailableLabel(id, now),
  isPremium: (id) => isTurboCodePremiumModelId(id),
  isLimitedOffer: (id) => isTurboCodeLimitedOfferModelId(id),
  fallbackModelId: FALLBACK_TURBOCODE_MODEL_ID,
  recommendedModelId: (accessTier, options) =>
    getRecommendedTurboCodeModelId(accessTier, options),
  supersededBy: (id, visibleIds) => getTurboCodeModelSupersededBy(id, visibleIds),
  planRequired: (id, hasPaidSubscription, freebucks, accessTier) =>
    turbocodePlanRequired(id, hasPaidSubscription, freebucks, accessTier),
  badges: () => [],
  contextWindow: (id) =>
    (id ? TURBOCODE_MODEL_CONTEXT_WINDOWS[id] : undefined) ??
    TURBOCODE_DEFAULT_CONTEXT_WINDOW,
  resolveSelection: (id) => resolveSupportedTurboCodeModel(id),
  resolveForAccessTier: (id, accessTier, hasPaidSubscription) =>
    resolveTurboCodeModelForAccessTier(id, accessTier, hasPaidSubscription),
  withdrawnMessage: (id) => turbocodeWithdrawnModelMessage(id),
  plansUrl: undefined,
}

/**
 * A catalog row in the shape the picker already draws. `id` is the KEY.
 *
 * The compiled presentation flags (`isNew`, `experimental`, `promotional`,
 * ...) stay unset on purpose: a catalog row says all of that through its
 * `badges`, which the picker draws generically, so a new kind of pill needs
 * no client release. Availability is always `always`: a row the server does
 * not want joined is one it does not list, or lists `locked`.
 */
export function turbocodeCatalogRowModelOption(
  row: TurboCodeCatalogRow,
): TurboCodeModelOption {
  return {
    id: row.key,
    displayName: row.displayName,
    tagline: row.tagline,
    ...(row.taglineTooltip ? { taglineTooltip: row.taglineTooltip } : {}),
    availability: 'always',
    ...(row.warning ? { warning: row.warning } : {}),
    dataUse: row.dataUse,
    premium: row.premium,
    multimodal: row.multimodal,
    // Display only (the server owns the wire effort), so the option's
    // narrower provider-scale union is widened rather than a rung dropped.
    ...(row.reasoningEffort || row.defaultEffort
      ? {
          reasoningEffort: (row.reasoningEffort ??
            row.defaultEffort) as TurboCodeModelOption['reasoningEffort'],
        }
      : {}),
    ...(row.efforts?.length ? { efforts: row.efforts } : {}),
    ...(row.defaultEffort ? { defaultEffort: row.defaultEffort } : {}),
  }
}

export function catalogTurboCodeModelDirectory(
  catalog: TurboCodeModelCatalog,
  now: number = Date.now(),
): TurboCodeModelDirectory {
  // A row scheduled to open later does not exist for this client until it
  // opens: it
  // is never listed, selected, mapped onto, or sent. Every lookup below reads
  // these rows only, so no path through the directory can reach one.
  const listable = { rows: listableTurboCodeCatalogRows(catalog, now) }
  const rowsByKey = new Map(listable.rows.map((row) => [row.key, row]))
  const options = new Map(
    listable.rows.map((row) => [row.key, turbocodeCatalogRowModelOption(row)]),
  )
  /** The row an id or key names: a key directly, a legacy id by digest. */
  const rowFor = (id: string | null | undefined) =>
    id
      ? (rowsByKey.get(id) ?? findTurboCodeCatalogRowForLegacyId(listable, id))
      : undefined
  const keyForLegacy = (legacyId: string) =>
    findTurboCodeCatalogRowForLegacyId(listable, legacyId)?.key
  const recommendedKey = (() => {
    if (catalog.recommendedKey && rowsByKey.has(catalog.recommendedKey))
      return catalog.recommendedKey
    return (
      listable.rows.find((row) => row.access === 'open')?.key ??
      listable.rows[0]?.key ??
      FALLBACK_TURBOCODE_MODEL_ID
    )
  })()
  const fallbackKey =
    catalog.fallbackKey && rowsByKey.has(catalog.fallbackKey)
      ? catalog.fallbackKey
      : recommendedKey
  const limitedOfferKeys = new Set(
    TURBOCODE_LIMITED_OFFER_MODEL_IDS.flatMap((id) => {
      const key = keyForLegacy(id)
      return key ? [key] : []
    }),
  )
  const displayNameOf = (id: string) =>
    rowFor(id)?.displayName ?? getTurboCodeModel(id).displayName

  return {
    catalog,
    pickerModels: () => [...options.values()],
    get: (id) => {
      const row = rowFor(id)
      // An id no row names (a session admitted before the catalog arrived)
      // still gets its compiled name rather than a blank.
      return row ? options.get(row.key)! : getTurboCodeModel(id)
    },
    isKnown: (id) => rowFor(id) !== undefined,
    isPickerModel: (id) => rowFor(id) !== undefined,
    row: rowFor,
    efforts: (id) => {
      const efforts = rowFor(id)?.efforts
      return efforts && efforts.length > 0 ? efforts : null
    },
    defaultEffort: (id) => {
      const row = rowFor(id)
      if (!row?.efforts?.length) return null
      // Same rule as the compiled ladder: no stated default means the top.
      return row.defaultEffort ?? row.efforts[row.efforts.length - 1]!
    },
    isAvailable: (id) => rowFor(id) !== undefined,
    unavailableLabel: () => undefined,
    isPremium: (id) => rowFor(id)?.premium ?? false,
    isLimitedOffer: (id) => {
      const key = rowFor(id)?.key
      return key !== undefined && limitedOfferKeys.has(key)
    },
    fallbackModelId: fallbackKey,
    // The server already resolved the recommendation for THIS viewer; a
    // spent pool is handled by the picker stepping down to a joinable row.
    recommendedModelId: () => recommendedKey,
    // Supersession is a compiled concept. The catalog says it with a badge or
    // a warning, which the row already carries.
    supersededBy: () => undefined,
    // The server's per-viewer verdict, already folded into `access`.
    planRequired: (id) => rowFor(id)?.access === 'locked',
    badges: (id) => rowFor(id)?.badges ?? [],
    contextWindow: (id) =>
      rowFor(id)?.contextWindow ?? TURBOCODE_DEFAULT_CONTEXT_WINDOW,
    resolveSelection: (id) => rowFor(id)?.key ?? recommendedKey,
    // The rows are already this viewer's; nothing else is admissible.
    resolveForAccessTier: (id) => rowFor(id)?.key ?? recommendedKey,
    withdrawnMessage: (id) =>
      `${displayNameOf(id)} is no longer available in TurboCode. We recommend using ${displayNameOf(recommendedKey)} instead.`,
    plansUrl: catalog.plansUrl,
  }
}

/** The handle a key is sent as, from the catalog held right now. A row that
 *  has not opened yet has no handle this client will send. */
export function turbocodeCatalogHandleFor(
  catalog: TurboCodeModelCatalog | null,
  key: string,
  now: number = Date.now(),
): string | undefined {
  if (!catalog) return undefined
  return listableTurboCodeCatalogRows(catalog, now).find((row) => row.key === key)
    ?.handle
}
