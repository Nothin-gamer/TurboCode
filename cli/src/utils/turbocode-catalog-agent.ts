/**
 * The root a catalog-mode turn runs as (docs/turbocode-model-catalog.md).
 *
 * ONE root id for every catalog row, `base3-free-catalog`, whose definition is
 * built here from the row at send time: the row's HANDLE is the model (the
 * server resolves it; it admits no plain id on this root), the row's display
 * name is what the prompt tells the model it runs on (the handle is opaque and
 * must not be), and the row's compaction policy replaces the per-model lookup
 * that cannot key on a handle. A new model therefore needs no new root and no
 * release.
 *
 * Built fresh for every run rather than cached, because the handle rotates:
 * `loadAgentDefinitions` is read per send, so a refetched catalog reaches the
 * very next turn.
 */
import { createBase3CliRoot } from '../../../agents/base3'
import { TURBOCODE_CLI_CATALOG_ROOT_AGENT_ID } from '@turbocode/common/constants/free-agents'
import { compiledTurboCodeModelIdOfRow } from '@turbocode/common/util/turbocode-catalog-compiled-model'

import type { TurboCodeCatalogRow } from '@turbocode/common/types/turbocode-model-catalog'
import type { AgentDefinition } from '@turbocode/sdk'

export function turbocodeCatalogRootAgent(
  row: Pick<
    TurboCodeCatalogRow,
    'handle' | 'displayName' | 'compaction' | 'legacyDigests'
  >,
): AgentDefinition {
  const root = createBase3CliRoot({
    model: row.handle,
    isTurboCode: true,
    modelLabel: row.displayName,
    compaction: row.compaction,
    compiledModelId: compiledTurboCodeModelIdOfRow(row),
  })
  return {
    ...root,
    id: TURBOCODE_CLI_CATALOG_ROOT_AGENT_ID,
    // The bundled roots' naming ("Buffy on MiMo"), from the row.
    displayName: `Buffy on ${row.displayName}`,
  } as AgentDefinition
}
