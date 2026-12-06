import { TURBOCODE_GLM_V52_MODEL_ID } from '@turbocode/common/constants/turbocode-models'

import { createBase3CliRoot } from './base3'

const definition = {
  ...createBase3CliRoot({
    model: TURBOCODE_GLM_V52_MODEL_ID,
    isTurboCode: true,
  }),
  id: 'base3-free-glm',
  displayName: 'Buffy on GLM 5.2',
}

export default definition
