import { TURBOCODE_DEEPSEEK_V4_FLASH_MODEL_ID } from '../constants/turbocode-model-ids'
import { compiledTurboCodeModelIdOfRow } from './turbocode-catalog-compiled-model'

import type { TurboCodeModelCatalog } from '../types/turbocode-model-catalog'

/**
 * Settings → General → Show all models, on Desktop and Web. The server
 * decides who has the switch and where it starts (the catalog's
 * `showAllModels`). On, the picker lists the whole catalog. Off, it lists one
 * model, DeepSeek V4.1 Flash, and a one-model catalog is drawn as that
 * model's thinking levels (Fast / Default / Max, `getTurboCodeModelPresets`).
 * Only what is listed changes: prices and admission never read this setting.
 */

/** What a one-model picker says its model is, on the info icon by the Model
 *  heading: with Show all models off here, and for a new account's one row
 *  (`TURBOCODE_ONE_ROW`). */
export const TURBOCODE_ONE_MODEL_TAGLINE =
  'Performs at the level of Claude Opus 5 on benchmarks'

/**
 * Where the switch stands for this viewer: undefined when the catalog does
 * not offer it (no switch, and every model is listed), else the viewer's own
 * `choice`, or the catalog's default until they make one.
 */
export function showAllModelsSwitch(
  catalog: Pick<TurboCodeModelCatalog, 'showAllModels'> | null | undefined,
  choice: boolean | undefined,
): boolean | undefined {
  const option = catalog?.showAllModels
  return option ? (choice ?? option.default) : undefined
}

/**
 * `catalog` as the picker lists it. With the switch off, only DeepSeek V4.1
 * Flash's row, under `TURBOCODE_ONE_MODEL_TAGLINE`, which is also the
 * recommended and fallback row; the whole
 * catalog when that row is missing or locked, so the picker is never left
 * empty or holding only a row nobody can start.
 */
export function pickerTurboCodeCatalog(
  catalog: TurboCodeModelCatalog,
  choice: boolean | undefined,
): TurboCodeModelCatalog {
  if (showAllModelsSwitch(catalog, choice) !== false) return catalog
  const row = catalog.rows.find(
    (candidate) =>
      compiledTurboCodeModelIdOfRow(candidate) ===
      TURBOCODE_DEEPSEEK_V4_FLASH_MODEL_ID,
  )
  if (!row || row.access !== 'open') return catalog
  return {
    ...catalog,
    // Clients redraw when the version changes.
    version: `${catalog.version}.one`,
    rows: [{ ...row, tagline: TURBOCODE_ONE_MODEL_TAGLINE }],
    recommendedKey: row.key,
    fallbackKey: row.key,
  }
}
