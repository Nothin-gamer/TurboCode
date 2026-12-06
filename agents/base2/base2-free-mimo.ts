import {
  TURBOCODE_MIMO_V25_MODEL_ID,
  getTurboCodeModel,
} from '@turbocode/common/constants/turbocode-models'

import { createBase2 } from './base2'

const definition = {
  ...createBase2('free', {
    model: TURBOCODE_MIMO_V25_MODEL_ID,
    modelLabel: getTurboCodeModel(TURBOCODE_MIMO_V25_MODEL_ID).displayName,
  }),
  id: 'base2-free-mimo',
  displayName: 'Buffy the MiMo Free Orchestrator',
}

export default definition
