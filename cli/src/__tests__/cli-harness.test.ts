import { describe, expect, test } from 'bun:test'
import { TURBOCODE_DEEPSEEK_V4_FLASH_MODEL_ID } from '@turbocode/common/constants/turbocode-models'

import {
  AGENT_MODE_TO_ID,
  AGENT_MODES,
  CLI_HARNESS,
  IS_TURBOCODE,
} from '../utils/constants'
import { getTurboCodeCliAgentIdForModel } from '../utils/turbocode-agent-selection'

/**
 * Which harness real CLI turns run.
 *
 * `CLI_HARNESS` routes TurboCode DEFAULT and LITE plus every TurboCode picker
 * model to base3 (docs/turbocode-base3-harness.md).
 *
 * The values below are written out rather than derived from `CLI_HARNESS`, and
 * that is the entire point: an expectation computed from the constant would
 * follow it and pass either way. Switching harness has to fail here and be
 * updated deliberately, with the benchmark that justifies it.
 */
describe('CLI harness routing', () => {
  test('DEFAULT, LITE, and TurboCode turns run base3', () => {
    expect(CLI_HARNESS).toBe('base3')
    expect(AGENT_MODE_TO_ID.DEFAULT).toBe('base3')
    // TurboCode overrides LITE per selected model at send time
    // (getAgentIdForMode); this constant is the non-runtime fallback, so it is
    // the paid TurboCode value that tracks the harness.
    // IS_TURBOCODE is a build flag, not the harness — deriving from it is fine.
    expect(AGENT_MODE_TO_ID.LITE).toBe(
      IS_TURBOCODE ? 'base2-free' : 'base3-lite',
    )
    expect(
      getTurboCodeCliAgentIdForModel(TURBOCODE_DEEPSEEK_V4_FLASH_MODEL_ID),
    ).toBe('base3-free-deepseek-flash')
  })

  test('MAX and PLAN never followed the harness switch', () => {
    // MAX's multi-prompt editor and reviewer fan-out are what the mode is for,
    // and PLAN's <PLAN> extraction is tuned against base2's plan-only prompt.
    expect(AGENT_MODE_TO_ID.MAX).toBe('base2-max')
    expect(AGENT_MODE_TO_ID.PLAN).toBe('base2-plan')
  })

  test('every mode still resolves to an agent id', () => {
    expect(AGENT_MODES).toEqual(['DEFAULT', 'LITE', 'MAX', 'PLAN'])
    for (const mode of AGENT_MODES) {
      expect(AGENT_MODE_TO_ID[mode]).toBeTruthy()
    }
  })
})
