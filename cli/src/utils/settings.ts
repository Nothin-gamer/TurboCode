import fs from 'fs'
import path from 'path'

import {
  DEFAULT_TURBOCODE_MODEL_ID,
  TURBOCODE_MODELS,
  PREVIOUS_DEFAULT_TURBOCODE_MODEL_ID,
  getTurboCodeModelEfforts,
  isTurboCodeModelId,
  migrateSupersededTurboCodeModelPreference,
} from '@turbocode/common/constants/turbocode-models'
import {
  isByokReasoningEffort,
  isReasoningEffort,
} from '@turbocode/common/constants/reasoning-effort'
import {
  migrateSavedDefaultModel,
  type SavedModelStore,
} from '@turbocode/common/util/turbocode-default-model-migration'

import { getConfigDir } from './auth'
import { AGENT_MODES } from './constants'
import { logger } from './logger'

import type { AgentMode } from './constants'
import type {
  ByokReasoningEffort,
  ReasoningEffort,
} from '@turbocode/common/constants/reasoning-effort'

/** The admin config's key rule (lowercase, digits, `-`), loosened only in
 *  length. A value that fails it cannot be a key the server minted. */
const TURBOCODE_CATALOG_KEY_PATTERN = /^[a-z0-9][a-z0-9-]{1,63}$/

const DEFAULT_SETTINGS: Settings = {
  mode: 'DEFAULT' as const,
  adsEnabled: true,
}

// Note: The old FREE mode has been renamed back to LITE; migrate on load.

/**
 * Settings schema - add new settings here as the product evolves
 */
export interface Settings {
  mode?: AgentMode
  adsEnabled?: boolean
  /** Last model the user picked in the turbocode model selector. Restored on
   *  next turbocode launch so users land in the queue for their preferred
   *  model without re-picking. Persisted as the canonical model id. */
  turbocodeModel?: string
  /** Which default flip `turbocodeModel` has been migrated through — see
   *  TURBOCODE_DEFAULT_MODEL_MIGRATION_ID. */
  turbocodeModelDefaultMigration?: string
  /** Reasoning effort the user picked per model, keyed by canonical model id.
   *  Per-model rather than a single value because the ladders differ: DeepSeek
   *  V4 offers low/high/max while Luna offers low..max, so one shared value
   *  would silently become a different rung on every model switch. A model
   *  absent from this map runs its catalog default, which is also what the
   *  server does when the client sends nothing. */
  turbocodeReasoningEfforts?: Record<string, ReasoningEffort>
  /** The server-catalog row the user last picked, by its public KEY
   *  (docs/turbocode-model-catalog.md). Kept beside `turbocodeModel` rather than
   *  in it so neither mode loses the other's pick: fallback mode reads
   *  `turbocodeModel` exactly as before, and a pick made there clears this so
   *  the newer pick wins when the catalog comes back. Never a handle. */
  turbocodeModelKey?: string
  /** `turbocodeReasoningEfforts` for catalog rows, keyed by row key. Separate
   *  because the load-time ladder check below only knows compiled models: a
   *  key would be dropped there. Checked against the row's ladder on read. */
  turbocodeCatalogReasoningEfforts?: Record<string, ReasoningEffort>
  /** The run-scoped BYOK connection selected in this CLI. Credentials remain
   * in the OS keychain or an explicitly named environment variable. */
  byokConnection?: {
    id: string
    revision: number
    provider?: 'openrouter' | 'openai-compatible' | 'chatgpt'
    model?: string
  }
  /** Reasoning effort for BYOK runs (`/byok effort`). Absent sends no
   *  reasoning field, so the provider's own default applies. */
  byokReasoningEffort?: ByokReasoningEffort
  /** @deprecated Use server-side fallbackToALaCarte setting instead */
  alwaysUseALaCarte?: boolean
  /** @deprecated Use server-side fallbackToALaCarte setting instead */
  fallbackToALaCarte?: boolean
  /** Set once the user has submitted their first prompt. Used to gate the
   *  first-time onboarding suggested prompts so they only show to brand-new
   *  users and quietly retire afterwards. */
  hasSubmittedFirstPrompt?: boolean
  /** When the one-time Freebucks introduction was shown (ISO). Set the
   *  moment it renders, not when it is dismissed, so "once" holds however
   *  the launch ends. */
  freebucksIntroSeenAt?: string
  /** Local opt-in for the mock display-ad placements: `"all"` or a list of
   *  placement ids (`["cliSplash", "cliStatusline"]`). Every placement is off
   *  without it (common/src/ads/display-ads/placements.ts). Hand-edited only. */
  displayAds?: string | string[]
  /** Local day (`YYYY-MM-DD`) the user hid the `cliSplash` sponsor block
   *  ("hide for today"). Any other day draws it again. */
  displayAdSplashHiddenOn?: string
}

/**
 * Get the settings file path
 */
export const getSettingsPath = (): string => {
  return path.join(getConfigDir(), 'settings.json')
}

/**
 * Ensure the config directory exists, creating it if necessary
 */
const ensureConfigDirExists = (): void => {
  const configDir = getConfigDir()
  if (!fs.existsSync(configDir)) {
    fs.mkdirSync(configDir, { recursive: true })
  }
}

/**
 * Load all settings from file system
 * @returns The saved settings object, with defaults for missing values
 */
export const loadSettings = (): Settings => {
  const settingsPath = getSettingsPath()

  if (!fs.existsSync(settingsPath)) {
    ensureConfigDirExists()
    // Create default settings file
    fs.writeFileSync(settingsPath, JSON.stringify(DEFAULT_SETTINGS, null, 2))
    return DEFAULT_SETTINGS
  }

  try {
    const settingsFile = fs.readFileSync(settingsPath, 'utf8')
    const parsed = JSON.parse(settingsFile)
    return validateSettings(parsed)
  } catch (error) {
    logger.debug(
      {
        error: error instanceof Error ? error.message : String(error),
      },
      'Error reading settings',
    )
    return {}
  }
}

/**
 * Validate and sanitize settings from file
 */
const validateSettings = (parsed: unknown): Settings => {
  if (typeof parsed !== 'object' || parsed === null) {
    return {}
  }

  const settings: Settings = {}
  const obj = parsed as Record<string, unknown>

  // Validate mode; migrate the previously-saved 'FREE' value to 'LITE'.
  if (typeof obj.mode === 'string') {
    const normalized = obj.mode === 'FREE' ? 'LITE' : obj.mode
    if (AGENT_MODES.includes(normalized as AgentMode)) {
      settings.mode = normalized as AgentMode
    }
  }

  // Validate adsEnabled
  if (typeof obj.adsEnabled === 'boolean') {
    settings.adsEnabled = obj.adsEnabled
  }

  // Validate turbocodeModel against the current picker catalog. Server support
  // may intentionally outlive client visibility during a staged model
  // retirement, but an updated client must not restore a retired selection.
  if (
    typeof obj.turbocodeModel === 'string' &&
    isTurboCodeModelId(obj.turbocodeModel)
  ) {
    settings.turbocodeModel = obj.turbocodeModel
  }

  // Steer off a model that has since been superseded (MiniMax M3, MiMo 2.5 →
  // V4 Flash) on EVERY load, so each new turbocode session starts
  // on the better model instead of a pick made before it existed. Picking a
  // superseded model still works for the session you are in; it just stops
  // being what the next launch opens on.
  const replacement = migrateSupersededTurboCodeModelPreference(
    settings.turbocodeModel,
    TURBOCODE_MODELS.map((model) => model.id),
  )
  if (replacement) settings.turbocodeModel = replacement
  if (typeof obj.turbocodeModelDefaultMigration === 'string') {
    settings.turbocodeModelDefaultMigration = obj.turbocodeModelDefaultMigration
  }

  // Validate saved efforts against BOTH the effort vocabulary and each model's
  // own ladder. A rung dropped from a catalog row (or a model that stopped
  // offering a choice at all) must not survive in the file and get sent as a
  // request the server would only have to clamp.
  if (obj.turbocodeReasoningEfforts && typeof obj.turbocodeReasoningEfforts === 'object') {
    const efforts: Record<string, ReasoningEffort> = {}
    for (const [modelId, effort] of Object.entries(
      obj.turbocodeReasoningEfforts as Record<string, unknown>,
    )) {
      if (!isReasoningEffort(effort)) continue
      if (!getTurboCodeModelEfforts(modelId)?.includes(effort)) continue
      efforts[modelId] = effort
    }
    if (Object.keys(efforts).length > 0) {
      settings.turbocodeReasoningEfforts = efforts
    }
  }

  // Catalog keys are opaque and the catalog is not known at load time, so
  // only the shape is checked here; an unknown key falls to the catalog's
  // recommendation when it is read.
  if (
    typeof obj.turbocodeModelKey === 'string' &&
    TURBOCODE_CATALOG_KEY_PATTERN.test(obj.turbocodeModelKey)
  ) {
    settings.turbocodeModelKey = obj.turbocodeModelKey
  }
  if (
    obj.turbocodeCatalogReasoningEfforts &&
    typeof obj.turbocodeCatalogReasoningEfforts === 'object'
  ) {
    const efforts: Record<string, ReasoningEffort> = {}
    for (const [key, effort] of Object.entries(
      obj.turbocodeCatalogReasoningEfforts as Record<string, unknown>,
    )) {
      if (!TURBOCODE_CATALOG_KEY_PATTERN.test(key)) continue
      if (!isReasoningEffort(effort)) continue
      efforts[key] = effort
    }
    if (Object.keys(efforts).length > 0) {
      settings.turbocodeCatalogReasoningEfforts = efforts
    }
  }

  const byokConnection = obj.byokConnection as Record<string, unknown> | null
  if (
    byokConnection &&
    typeof byokConnection === 'object' &&
    typeof byokConnection.id === 'string' &&
    typeof byokConnection.revision === 'number' &&
    Number.isSafeInteger(byokConnection.revision) &&
    byokConnection.revision > 0
  ) {
    settings.byokConnection = {
      id: byokConnection.id,
      revision: byokConnection.revision,
      ...(byokConnection.provider === 'openrouter' ||
      byokConnection.provider === 'openai-compatible' ||
      byokConnection.provider === 'chatgpt'
        ? { provider: byokConnection.provider }
        : {}),
      ...(typeof byokConnection.model === 'string' && byokConnection.model
        ? { model: byokConnection.model }
        : {}),
    }
  }

  if (isByokReasoningEffort(obj.byokReasoningEffort)) {
    settings.byokReasoningEffort = obj.byokReasoningEffort
  }

  // Validate alwaysUseALaCarte (legacy)
  if (typeof obj.alwaysUseALaCarte === 'boolean') {
    settings.alwaysUseALaCarte = obj.alwaysUseALaCarte
  }

  // Validate fallbackToALaCarte (legacy)
  if (typeof obj.fallbackToALaCarte === 'boolean') {
    settings.fallbackToALaCarte = obj.fallbackToALaCarte
  }

  // Validate hasSubmittedFirstPrompt
  if (typeof obj.hasSubmittedFirstPrompt === 'boolean') {
    settings.hasSubmittedFirstPrompt = obj.hasSubmittedFirstPrompt
  }

  // The loader is an ALLOWLIST — a key not copied here is dropped on every
  // load and silently rewritten on the next save. That is how the intro's
  // "shown once" mark lasted exactly one launch (2026-09-05).
  if (typeof obj.freebucksIntroSeenAt === 'string') {
    settings.freebucksIntroSeenAt = obj.freebucksIntroSeenAt
  }

  if (
    typeof obj.displayAds === 'string' ||
    (Array.isArray(obj.displayAds) &&
      obj.displayAds.every((id) => typeof id === 'string'))
  ) {
    settings.displayAds = obj.displayAds as string | string[]
  }

  if (
    typeof obj.displayAdSplashHiddenOn === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(obj.displayAdSplashHiddenOn)
  ) {
    settings.displayAdSplashHiddenOn = obj.displayAdSplashHiddenOn
  }

  return settings
}

/**
 * Save settings to file system (merges with existing settings)
 */
export const saveSettings = (newSettings: Partial<Settings>): void => {
  const settingsPath = getSettingsPath()

  try {
    ensureConfigDirExists()

    // Load existing settings and merge
    const existingSettings = loadSettings()
    const mergedSettings = { ...existingSettings, ...newSettings }

    fs.writeFileSync(settingsPath, JSON.stringify(mergedSettings, null, 2))
  } catch (error) {
    logger.debug(
      {
        error: error instanceof Error ? error.message : String(error),
      },
      'Error saving settings',
    )
  }
}

/**
 * Load the saved agent mode preference
 * @returns The saved mode, or 'DEFAULT' if not found or invalid
 */
export const loadModePreference = (): AgentMode => {
  const settings = loadSettings()
  return settings.mode ?? 'DEFAULT'
}

/**
 * Save the agent mode preference
 */
export const saveModePreference = (mode: AgentMode): void => {
  saveSettings({ mode })
}

/** The settings file, as the store the shared default migration runs over. */
const settingsModelStore: SavedModelStore = {
  readPick: () => loadSettings().turbocodeModel,
  writePick: (turbocodeModel) => saveSettings({ turbocodeModel }),
  readStamp: () => loadSettings().turbocodeModelDefaultMigration,
  writeStamp: (turbocodeModelDefaultMigration) =>
    saveSettings({ turbocodeModelDefaultMigration }),
}

/**
 * Load the saved turbocode model preference, through the one-time default
 * migration (migrateSavedDefaultModel). Returns undefined if none is saved —
 * callers should fall back to DEFAULT_TURBOCODE_MODEL_ID.
 */
export const loadTurboCodeModelPreference = (): string | undefined =>
  migrateSavedDefaultModel(settingsModelStore, {
    previous: PREVIOUS_DEFAULT_TURBOCODE_MODEL_ID,
    current: DEFAULT_TURBOCODE_MODEL_ID,
  }) ?? undefined

/**
 * Save an ordinary turbocode picker preference so the next launch defaults to
 * it. Referral-only and retired session models are deliberately not
 * rememberable: they may be valid for the current session without being
 * selectable on the next landing screen.
 */
export const saveTurboCodeModelPreference = (model: string): void => {
  if (!isTurboCodeModelId(model)) return
  // A compiled pick is the newest pick: drop any saved catalog key so the
  // catalog, when it returns, migrates this id rather than restoring an
  // older row.
  saveSettings({ turbocodeModel: model, turbocodeModelKey: undefined })
}

/** The saved catalog row key, if any. Validated for shape only. */
export const loadTurboCodeModelKeyPreference = (): string | undefined =>
  loadSettings().turbocodeModelKey

/** Persist a catalog-mode pick. `turbocodeModel` is left alone, so fallback
 *  mode still opens on the last compiled pick. */
export const saveTurboCodeModelKeyPreference = (key: string): void => {
  if (!TURBOCODE_CATALOG_KEY_PATTERN.test(key)) return
  saveSettings({ turbocodeModelKey: key })
}

/** Every saved per-row effort, keyed by catalog key. */
export const loadTurboCodeCatalogReasoningEfforts = (): Record<
  string,
  ReasoningEffort
> => loadSettings().turbocodeCatalogReasoningEfforts ?? {}

/** `saveTurboCodeReasoningEffort` for a catalog row; same absence rule. */
export const saveTurboCodeCatalogReasoningEffort = (
  key: string,
  effort: ReasoningEffort | undefined,
): void => {
  const next = { ...(loadSettings().turbocodeCatalogReasoningEfforts ?? {}) }
  if (effort === undefined) {
    delete next[key]
  } else {
    next[key] = effort
  }
  saveSettings({ turbocodeCatalogReasoningEfforts: next })
}

/**
 * Load every saved per-model reasoning effort. Already validated against the
 * current catalog by `loadSettings`.
 */
export const loadTurboCodeReasoningEfforts = (): Record<
  string,
  ReasoningEffort
> => {
  return loadSettings().turbocodeReasoningEfforts ?? {}
}

/**
 * Persist (or clear) the reasoning effort for one model.
 *
 * Passing `undefined` REMOVES the entry rather than storing a null, so "back to
 * the model default" and "never chose" are the same state on disk — the client
 * then sends no effort at all and the catalog default applies, exactly as it
 * does for a user who never touched the control.
 */
export const saveTurboCodeReasoningEffort = (
  model: string,
  effort: ReasoningEffort | undefined,
): void => {
  const existing = loadSettings().turbocodeReasoningEfforts ?? {}
  const next = { ...existing }
  if (effort === undefined) {
    delete next[model]
  } else {
    next[model] = effort
  }
  saveSettings({ turbocodeReasoningEfforts: next })
}

/**
 * Whether the user has ever submitted a prompt. False only for brand-new
 * users, who get the onboarding suggested prompts on an empty chat.
 */
export const hasSubmittedFirstPrompt = (): boolean => {
  return loadSettings().hasSubmittedFirstPrompt === true
}

/**
 * Mark that the user has submitted their first prompt, retiring the onboarding
 * suggested prompts on future launches. Idempotent.
 */
export const markFirstPromptSubmitted = (): void => {
  if (loadSettings().hasSubmittedFirstPrompt === true) return
  saveSettings({ hasSubmittedFirstPrompt: true })
}

export const hasSeenFreebucksIntro = (): boolean =>
  Boolean(loadSettings().freebucksIntroSeenAt)

export const markFreebucksIntroSeen = (): void => {
  saveSettings({ freebucksIntroSeenAt: new Date().toISOString() })
}
