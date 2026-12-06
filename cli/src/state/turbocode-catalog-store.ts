import { listableTurboCodeCatalogRows } from '@turbocode/common/types/turbocode-model-catalog'
import { create } from 'zustand'

import {
  catalogTurboCodeModelDirectory,
  compiledTurboCodeModelDirectory,
} from '../utils/turbocode-model-directory'

import type { TurboCodeModelDirectory } from '../utils/turbocode-model-directory'
import type { TurboCodeModelCatalog } from '@turbocode/common/types/turbocode-model-catalog'

/**
 * The server model catalog this process holds, if any
 * (docs/turbocode-model-catalog.md). In memory only: a catalog carries handles,
 * which are minted per account and rotate, so none of it is ever written to
 * disk.
 *
 * `catalog !== null` IS catalog mode. Everything that differs between the two
 * modes reads `directory`, which is the compiled directory whenever there is
 * no catalog, so fallback mode is the pre-catalog behaviour by construction.
 *
 * Deliberately dependency-free (no settings, no session, no model store): the
 * model store and the session API read it, and the fetch controller
 * (utils/turbocode-model-catalog.ts) is the only writer.
 */
interface TurboCodeCatalogStore {
  catalog: TurboCodeModelCatalog | null
  directory: TurboCodeModelDirectory
  /**
   * Refetch the catalog after the server answered `turbocode_catalog_stale`.
   * Resolves true when a fresh catalog is now held (retry with the new
   * handle), false otherwise (surface the error). Registered by the
   * controller while it runs; null means nobody can refresh.
   */
  refreshAfterStale: (() => Promise<boolean>) | null
}

export const useTurboCodeCatalogStore = create<TurboCodeCatalogStore>(() => ({
  catalog: null,
  directory: compiledTurboCodeModelDirectory,
  refreshAfterStale: null,
}))

/** Replace the held catalog (null returns to fallback mode). Only the fetch
 *  controller and tests call this; it does not reconcile any selection.
 *
 *  Rows that have not opened yet (scheduled launches) are dropped here, before
 *  anything can read them, so the held catalog only ever has rows this client
 *  may list, select and send. A row that opens later appears with the next
 *  fetch (the server schedules one by `refreshAt`). */
export function setTurboCodeCatalog(catalog: TurboCodeModelCatalog | null): void {
  const now = Date.now()
  const held = catalog ? withoutUnopenedRows(catalog, now) : null
  useTurboCodeCatalogStore.setState({
    catalog: held,
    directory: held
      ? catalogTurboCodeModelDirectory(held, now)
      : compiledTurboCodeModelDirectory,
  })
}

function withoutUnopenedRows(
  catalog: TurboCodeModelCatalog,
  now: number,
): TurboCodeModelCatalog {
  const rows = listableTurboCodeCatalogRows(catalog, now)
  return rows.length === catalog.rows.length ? catalog : { ...catalog, rows }
}

export function getTurboCodeCatalog(): TurboCodeModelCatalog | null {
  return useTurboCodeCatalogStore.getState().catalog
}

export function isTurboCodeCatalogMode(): boolean {
  return useTurboCodeCatalogStore.getState().catalog !== null
}

/** Imperative read for non-React callers. */
export function getTurboCodeModelDirectory(): TurboCodeModelDirectory {
  return useTurboCodeCatalogStore.getState().directory
}

/** The directory for render code; re-renders when the mode or catalog changes. */
export function useTurboCodeModelDirectory(): TurboCodeModelDirectory {
  return useTurboCodeCatalogStore((s) => s.directory)
}
