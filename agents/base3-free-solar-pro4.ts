import { TURBOCODE_SOLAR_PRO_4_MODEL_ID } from '@turbocode/common/constants/turbocode-models'

import { createBase3CliRoot } from './base3'

const definition = {
  ...createBase3CliRoot({
    model: TURBOCODE_SOLAR_PRO_4_MODEL_ID,
    isTurboCode: true,
  }),
  id: 'base3-free-solar-pro4',
  displayName: 'Buffy on Solar Pro 4',
}

export default definition
