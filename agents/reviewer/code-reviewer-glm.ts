import { TURBOCODE_GLM_V52_MODEL_ID } from '@turbocode/common/constants/turbocode-models'

import { publisher } from '../constants'
import type { SecretAgentDefinition } from '../types/secret-agent-definition'
import { createReviewer } from './code-reviewer'

const definition: SecretAgentDefinition = {
  id: 'code-reviewer-glm',
  publisher,
  ...createReviewer(TURBOCODE_GLM_V52_MODEL_ID),
}

export default definition
