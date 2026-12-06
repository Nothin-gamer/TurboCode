import {
  TURBOCODE_GEMINI_4_ARGON_MODEL_ID,
  TURBOCODE_GEMINI_4_ARGON_REASONING_EFFORT,
} from '@turbocode/common/constants/turbocode-models'

import { createBase2 } from './base2'

// The base2 rollback root for Gemini 4 Argon, bundled alongside its base3 twin
// so the TURBOCODE_BASE3_HARNESS_DISABLED kill switch has somewhere to route.
const definition = {
  ...createBase2('free', {
    model: TURBOCODE_GEMINI_4_ARGON_MODEL_ID,
  }),
  id: 'base2-free-gemini-4-argon',
  displayName: 'Buffy the Gemini 4 Argon Free Orchestrator',
  // The server applies this default too (applyTurboCodeReasoningDefaults), both
  // reading the shared constant.
  reasoningOptions: {
    enabled: true,
    effort: TURBOCODE_GEMINI_4_ARGON_REASONING_EFFORT,
  },
}

export default definition
