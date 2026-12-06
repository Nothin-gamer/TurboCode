import { SUPPORTED_TURBOCODE_MODELS } from '../constants/turbocode-models'
import { turbocodeLegacyModelDigest } from '../types/turbocode-model-catalog'

import type { TurboCodeCatalogRow } from '../types/turbocode-model-catalog'

const COMPILED_ID_BY_DIGEST: ReadonlyMap<string, string> = new Map(
  SUPPORTED_TURBOCODE_MODELS.map((model) => [
    turbocodeLegacyModelDigest(model.id),
    model.id,
  ]),
)

/**
 * The compiled model id a server-catalog row replaces, by its legacy digests;
 * undefined for a catalog-only row. The CLI and Desktop both read it wherever
 * local policy is still keyed by compiled ids (which harness a row runs, the
 * picker's compiled flags), because a row's handle is opaque.
 */
export function compiledTurboCodeModelIdOfRow(
  row: Pick<TurboCodeCatalogRow, 'legacyDigests'>,
): string | undefined {
  for (const digest of row.legacyDigests ?? []) {
    const id = COMPILED_ID_BY_DIGEST.get(digest)
    if (id) return id
  }
  return undefined
}
