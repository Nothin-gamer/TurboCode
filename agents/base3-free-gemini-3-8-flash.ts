import { TURBOCODE_GEMINI_38_FLASH_MODEL_ID } from '@turbocode/common/constants/turbocode-models'

import { createBase3CliRoot } from './base3'

/**
 * Gemini 3.8 Flash on the CLI (and, by the shared root id, the Desktop).
 *
 * No `reasoningOptions`, like every TurboCode root: the catalog owns the ladder
 * and the server fills the effort in, so the picker and the wire cannot drift.
 * That is worth more on this row than most — reasoning bills as output at
 * $1.875/M here, so the effort control is a cost lever rather than a latency
 * one (see TURBOCODE_GEMINI_38_FLASH_MODEL_ID).
 */
const definition = {
  ...createBase3CliRoot({
    model: TURBOCODE_GEMINI_38_FLASH_MODEL_ID,
    isTurboCode: true,
  }),
  id: 'base3-free-gemini-3-8-flash',
  displayName: 'Buffy on Gemini 3.8 Flash',
}

export default definition
