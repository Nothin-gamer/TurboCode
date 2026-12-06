import { TURBOCODE_DEEPSEEK_V4_FLASH_MODEL_ID } from '@turbocode/common/constants/turbocode-models'

import { createBase2 } from './base2'

const definition = {
  ...createBase2('free', {
    model: TURBOCODE_DEEPSEEK_V4_FLASH_MODEL_ID,
  }),
  id: 'base2-free-deepseek-flash',
  displayName: 'Buffy the DeepSeek Flash Free Orchestrator',
}

export default definition
