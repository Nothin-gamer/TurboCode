import {
  TURBOCODE_CLI_CATALOG_ROOT_AGENT_ID,
  getTurboCodeBase3RootAgentIdForModel,
  getTurboCodeRootAgentIdForModel,
} from '@turbocode/common/constants/free-agents'

import { getTurboCodeModelDirectory } from '../state/turbocode-catalog-store'
import { getSelectedTurboCodeModel } from '../state/turbocode-model-store'
import {
  AGENT_MODE_TO_ID,
  CLI_HARNESS,
  IS_TURBOCODE,
  type AgentMode,
} from './constants'

/**
 * TurboCode is locked to LITE (chat-store's setAgentMode is a no-op when
 * IS_TURBOCODE), so this is effectively "which root does the selected model
 * run". Both harnesses have a root per picker model; CLI_HARNESS picks the
 * family. Fable 5.1 is a deliberate base2 exception for its trace campaign.
 * The default is currently base3; keeping both branches live preserves the
 * release-based rollback path for the CLI.
 *
 * Takes a plain model id: a catalog row has no id and runs the catalog root
 * (see `getAgentIdForMode`).
 */
export function getTurboCodeCliAgentIdForModel(model: string): string {
  return CLI_HARNESS === 'base3'
    ? getTurboCodeBase3RootAgentIdForModel(model)
    : getTurboCodeRootAgentIdForModel(model)
}

/**
 * The root a turn on this selection runs. A catalog row (the selection is a
 * catalog key) runs the ONE catalog root, whose definition is built at runtime
 * from the row (`turbocodeCatalogRootAgent`); a compiled model keeps its own.
 */
export function getTurboCodeCliAgentIdForSelection(selection: string): string {
  return getTurboCodeModelDirectory().row(selection)?.key === selection
    ? TURBOCODE_CLI_CATALOG_ROOT_AGENT_ID
    : getTurboCodeCliAgentIdForModel(selection)
}

export function getAgentIdForMode(agentMode: AgentMode): string {
  if (IS_TURBOCODE && agentMode === 'LITE') {
    return getTurboCodeCliAgentIdForSelection(getSelectedTurboCodeModel())
  }

  return AGENT_MODE_TO_ID[agentMode]
}
