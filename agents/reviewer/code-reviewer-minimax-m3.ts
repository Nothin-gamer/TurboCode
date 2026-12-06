import { TURBOCODE_MINIMAX_M3_MODEL_ID } from '@turbocode/common/constants/turbocode-models'

import { publisher } from '../constants'
import type { SecretAgentDefinition } from '../types/secret-agent-definition'
import { createReviewer } from './code-reviewer'

const definition: SecretAgentDefinition = {
  id: 'code-reviewer-minimax-m3',
  publisher,
  ...createReviewer(TURBOCODE_MINIMAX_M3_MODEL_ID),
}

export default definition
