import { LITE_MODEL, publisher } from '../constants'
import type { SecretAgentDefinition } from '../types/secret-agent-definition'
import { createReviewer } from './code-reviewer'

/**
 * The reviewer TurboCode's paid LITE mode spawns, on the same model as the
 * orchestrator. TurboCode's free modes use the provider-specific reviewers (see
 * TURBOCODE_REVIEWER_AGENT_ID_BY_MODEL) or code-reviewer-deepseek-flash.
 */
const definition: SecretAgentDefinition = {
  id: 'code-reviewer-lite',
  publisher,
  ...createReviewer(LITE_MODEL),
}

export default definition
