import { TURBOCODE_GPT_61_SOL_MODEL_ID } from '@turbocode/common/constants/turbocode-models'

import { createBase3CliRoot } from './base3'

/**
 * GPT-6.1 Sol on the CLI (and, by the shared root id, the Desktop). A paid-only
 * row (TURBOCODE_PRO_ONLY_EVERY_SURFACE_MODEL_IDS); admission is the gate.
 *
 * No `reasoningOptions`, like every base3 root: the catalog owns the ladder and
 * the server fills the effort in, so the picker and the wire cannot drift.
 */
const definition = {
  ...createBase3CliRoot({
    model: TURBOCODE_GPT_61_SOL_MODEL_ID,
    isTurboCode: true,
  }),
  id: 'base3-free-gpt-6-1-sol',
  displayName: 'Buffy on GPT-6.1 Sol',
}

export default definition
