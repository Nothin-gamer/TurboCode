import { bundledAgents } from '../../cli/src/agents/bundled-agents.generated'
import type { AgentDefinition } from '../../common/src/templates/initial-agents-dir/types/agent-definition'

/**
 * The agents shipped inside the app.
 *
 * A bring-your-own-key run never fetches an agent from a remote registry — the
 * runtime refuses to, so the definitions have to travel with the binary. These
 * come from the same source the command-line client bundles, so the desktop app
 * runs the identical set of agents with the identical prompts and tools.
 */

/** The general coding root: reads, edits, runs commands, spawns helpers. */
export const DEFAULT_AGENT_ID = 'base3'

/** Fallback for a build whose bundled set does not include the default root. */
const FALLBACK_AGENT_ID = 'base2'

export function loadAgentDefinitions(): AgentDefinition[] {
  return Object.values(bundledAgents) as AgentDefinition[]
}

export function resolveAgentId(): string {
  if (DEFAULT_AGENT_ID in bundledAgents) return DEFAULT_AGENT_ID
  if (FALLBACK_AGENT_ID in bundledAgents) return FALLBACK_AGENT_ID
  const first = Object.keys(bundledAgents)[0]
  if (!first) {
    throw new Error('This build has no agents bundled in it.')
  }
  return first
}
