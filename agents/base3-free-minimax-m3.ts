import { TURBOCODE_MINIMAX_M3_MODEL_ID } from '@turbocode/common/constants/turbocode-models'

import { createBase3CliRoot } from './base3'

const definition = {
  ...createBase3CliRoot({
    model: TURBOCODE_MINIMAX_M3_MODEL_ID,
    isTurboCode: true,
  }),
  id: 'base3-free-minimax-m3',
  displayName: 'Buffy on MiniMax M3',
}

export default definition
