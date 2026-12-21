/**
 * Desktop has no hosted free-mode plan. Only the agent ids and limit the shared
 * runtime reads are kept; the hosted model catalog and plan tables are omitted.
 */
export const FREE_COST_MODE = 'free' as const
export const TURBOCODE_DESKTOP_THREAD_AGENT_ID = 'turbocode-desktop-thread'
export const TURBOCODE_PROJECT_UNDERSTANDING_AGENT_ID = 'turbocode-project-understanding'
export const TURBOCODE_PROJECTS_SUBAGENT_ID = 'turbocode-projects-subagent'
export const TURBOCODE_PROJECTS_MAX_LIVE_SUBAGENTS = 20

export function isFreeMode(costMode: string | undefined): boolean {
  return costMode === FREE_COST_MODE
}
