import {
  TURBOCODE_GPT_5_6_LUNA_MODEL_ID,
  TURBOCODE_GPT_5_6_LUNA_REASONING_EFFORT,
} from '@turbocode/common/constants/turbocode-models'

import { createBase2 } from './base2'

const definition = {
  ...createBase2('free', {
    model: TURBOCODE_GPT_5_6_LUNA_MODEL_ID,
  }),
  id: 'base2-free-luna',
  displayName: 'Buffy the GPT-5.6 Luna Free Orchestrator',
  // Luna is cheap enough per token that high effort is worth the reasoning
  // tokens. The server applies the same default (applyTurboCodeReasoningDefaults)
  // for callers that don't come through a bundled agent; both read the shared
  // constant so they can't drift.
  reasoningOptions: {
    enabled: true,
    effort: TURBOCODE_GPT_5_6_LUNA_REASONING_EFFORT,
  },
}

export default definition
