import { TURBOCODE_DEEPSEEK_V4_FLASH_MODEL_ID } from '@turbocode/common/constants/turbocode-models'

import { createBase3CliRoot } from './base3'

const definition = {
  ...createBase3CliRoot({
    model: TURBOCODE_DEEPSEEK_V4_FLASH_MODEL_ID,
    isTurboCode: true,
  }),
  id: 'base3-free-deepseek-flash',
  displayName: 'Buffy on DeepSeek Flash',
}

export default definition
