import {
  DEFAULT_TURBOCODE_MODEL_ID,
  resolveAvailableTurboCodeModel,
} from '@turbocode/common/constants/turbocode-models'
import {
  getFreebucksInfo,
  getTurboCodeServerAccessTier,
  getSubscriptionInfo,
} from '@turbocode/common/types/turbocode-session'
import { getTurboCodeModelPresets } from '@turbocode/common/util/turbocode-model-presets'
import { getTurboCodeModelMeter } from '@turbocode/common/util/turbocode-session-pools'
import { create } from 'zustand'

import { getTurboCodeModelDirectory } from './turbocode-catalog-store'
import {
  loadTurboCodeCatalogReasoningEfforts,
  loadTurboCodeModelKeyPreference,
  loadTurboCodeModelPreference,
  loadTurboCodeReasoningEfforts,
  saveTurboCodeCatalogReasoningEffort,
  saveTurboCodeModelKeyPreference,
  saveTurboCodeModelPreference,
  saveTurboCodeReasoningEffort,
} from '../utils/settings'

import type { TurboCodeSessionResponse } from '../types/turbocode-session'
import type { ReasoningEffort } from '@turbocode/common/constants/reasoning-effort'

/**
 * Holds the user's currently-selected turbocode model. Initialized from the
 * persisted settings file so turbocode defaults to whatever model the user
 * last picked.
 *
 * `setSelectedModel` is in-memory only — it does NOT persist. Persistence
 * happens on an explicit model pick (`selectTurboCodeChatModel`, or the legacy
 * `startTurboCodeSession` picker path), so
 * server-driven auto-flips (`model_locked`, `model_unavailable`, takeover)
 * can update the in-memory selection without overwriting the user's saved
 * preference. The latter previously caused users to get permanently flipped
 * to the fallback model after a single auto-fallback.
 *
 * Components on the landing screen read this to highlight the current row in
 * the model picker; the session hook reads it to decide which model to start.
 *
 * Reasoning effort is the opposite: `setReasoningEffort` DOES persist, because
 * every write to it is an explicit user act (the model picker). There is no
 * server-driven effort flip to protect against — the server clamps rather than
 * telling the client what it chose.
 *
 * In catalog mode (docs/turbocode-model-catalog.md) `selectedModel` holds a
 * catalog KEY rather than a model id, the same value the session response
 * carries there. Keys and ids never collide, so both kinds share this field
 * and the effort map; the directory decides what a value means.
 */
interface TurboCodeModelStore {
  selectedModel: string
  setSelectedModel: (model: string) => void
  /** Until the user picks, the selection follows turbocodeDefaultModelForSession. */
  hasExplicitPick: boolean
  /** Per-model effort overrides. A model absent from this map runs its catalog
   *  default; see saveTurboCodeReasoningEffort for why absence is the "default"
   *  state rather than a stored null. */
  reasoningEffortByModel: Record<string, ReasoningEffort>
  setReasoningEffort: (
    model: string,
    effort: ReasoningEffort | undefined,
  ) => void
}

const savedTurboCodeModelPick = loadTurboCodeModelPreference()

export const useTurboCodeModelStore = create<TurboCodeModelStore>((set) => ({
  selectedModel: resolveAvailableTurboCodeModel(
    savedTurboCodeModelPick ?? DEFAULT_TURBOCODE_MODEL_ID,
  ),
  setSelectedModel: (model) =>
    set({ selectedModel: getTurboCodeModelDirectory().resolveSelection(model) }),
  hasExplicitPick:
    savedTurboCodeModelPick !== undefined ||
    loadTurboCodeModelKeyPreference() !== undefined,
  reasoningEffortByModel: {
    ...loadTurboCodeReasoningEfforts(),
    ...loadTurboCodeCatalogReasoningEfforts(),
  },
  setReasoningEffort: (model, effort) => {
    if (getTurboCodeModelDirectory().row(model)?.key === model) {
      saveTurboCodeCatalogReasoningEffort(model, effort)
    } else {
      saveTurboCodeReasoningEffort(model, effort)
    }
    set((state) => {
      const next = { ...state.reasoningEffortByModel }
      if (effort === undefined) {
        delete next[model]
      } else {
        next[model] = effort
      }
      return { reasoningEffortByModel: next }
    })
  },
}))

/** Imperative read for non-React callers (the session hook's tick loop and
 *  the chat-completions metadata builder). */
export function getSelectedTurboCodeModel(): string {
  return useTurboCodeModelStore.getState().selectedModel
}

/** The Desktop and Web slider's Balanced stop, or the catalog's
 *  recommendation when the meter cannot start it, as on Desktop and Web. */
export function turbocodeDefaultModelForSession(
  session: TurboCodeSessionResponse,
): string {
  const directory = getTurboCodeModelDirectory()
  const accessTier = getTurboCodeServerAccessTier(session)
  const freebucks = getFreebucksInfo(session)
  const isSubscriber = Boolean(
    getSubscriptionInfo(session)?.tierId ?? freebucks?.planId,
  )
  const balanced = getTurboCodeModelPresets({
    accessTier,
    isSubscriber,
    balance: freebucks?.balance,
    // The catalog's rows, so a catalog-only stop (MiMo v2.6 Flash Slow) is offered only
    // while it is listed and open, and the server's pick for this viewer (MiMo
    // Slow for a planless limited account). Without a catalog the compiled
    // ladder stands.
    ...(directory.catalog
      ? {
          models: directory
            .pickerModels(accessTier, isSubscriber)
            .map((model) => ({
              id: model.id,
              displayName: model.displayName,
              available: !directory.planRequired(
                model.id,
                isSubscriber,
                freebucks,
              ),
            })),
          recommendedModelId: directory.recommendedModelId(accessTier),
        }
      : {}),
  }).find((preset) => preset.id === 'balanced')!
  const model = directory.resolveSelection(balanced.modelId)
  return getTurboCodeModelMeter({ model, freebucks }).canStart
    ? model
    : directory.recommendedModelId(accessTier)
}

/**
 * The user's effort override for a model, or null when they have none.
 *
 * Re-checked against the model's CURRENT ladder on every read rather than
 * trusted from the map. A rung can leave a catalog row between the save and
 * this read (a client update, a model re-tuned), and sending a rung the model
 * no longer offers is worse than sending nothing: the server would clamp it
 * down to something the user never picked, while sending nothing lands on the
 * model's own default — the same place a fresh user lands.
 */
export function getTurboCodeReasoningEffortForModel(
  model: string,
): ReasoningEffort | null {
  const directory = getTurboCodeModelDirectory()
  const efforts = useTurboCodeModelStore.getState().reasoningEffortByModel
  const saved = efforts[model] ?? legacyEffortForCatalogKey(model, efforts)
  if (!saved) return null
  return directory.efforts(model)?.includes(saved) ? saved : null
}

/**
 * A catalog row with no effort of its own inherits the one saved for the
 * compiled model it replaces, so a user's pick survives the move to the
 * catalog. Read-only: the first explicit choice on the row is what persists.
 */
function legacyEffortForCatalogKey(
  key: string,
  efforts: Record<string, ReasoningEffort>,
): ReasoningEffort | undefined {
  const directory = getTurboCodeModelDirectory()
  if (directory.row(key)?.key !== key) return undefined
  for (const [id, effort] of Object.entries(efforts)) {
    if (id !== key && directory.row(id)?.key === key) return effort
  }
  return undefined
}

/**
 * Persist an explicit pick so the next launch opens on it: the row key in
 * catalog mode, the model id in fallback mode (which also clears the saved
 * key; see `saveTurboCodeModelPreference`).
 */
export function persistTurboCodeModelPick(model: string): void {
  useTurboCodeModelStore.setState({ hasExplicitPick: true })
  if (getTurboCodeModelDirectory().row(model)?.key === model) {
    saveTurboCodeModelKeyPreference(model)
  } else {
    saveTurboCodeModelPreference(model)
  }
}

/** What a turn on this model will ACTUALLY run at, override or not — the value
 *  the pickers display. Null when the model exposes no ladder. */
export function getEffectiveTurboCodeReasoningEffort(
  model: string,
): ReasoningEffort | null {
  return (
    getTurboCodeReasoningEffortForModel(model) ??
    getTurboCodeModelDirectory().defaultEffort(model)
  )
}

/** The override for whichever model is selected right now. Sent verbatim as
 *  `turbocode_reasoning_effort`; null means "send nothing". */
export function getSelectedTurboCodeReasoningEffort(): ReasoningEffort | null {
  return getTurboCodeReasoningEffortForModel(getSelectedTurboCodeModel())
}
