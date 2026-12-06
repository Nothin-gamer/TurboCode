import { TURBOCODE_GLM_V52_MODEL_ID } from '@turbocode/common/constants/turbocode-models'

import { createBase2 } from './base2'

const definition = {
  ...createBase2('free', {
    model: TURBOCODE_GLM_V52_MODEL_ID,
  }),
  id: 'base2-free-glm',
  displayName: 'Buffy the GLM 5.2 Free Orchestrator',
}

export default definition
