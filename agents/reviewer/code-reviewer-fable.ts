import { TURBOCODE_FABLE_5_1_MODEL_ID } from '@turbocode/common/constants/turbocode-models'

import { FABLE_PROVIDER_OPTIONS, publisher } from '../constants'
import type { SecretAgentDefinition } from '../types/secret-agent-definition'
import { createReviewer } from './code-reviewer'

const definition: SecretAgentDefinition = {
  id: 'code-reviewer-fable',
  publisher,
  ...createReviewer(TURBOCODE_FABLE_5_1_MODEL_ID),
  providerOptions: FABLE_PROVIDER_OPTIONS,
}

export default definition
