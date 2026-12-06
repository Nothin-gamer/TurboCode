import { TURBOCODE_BASE3_FAST_WORKER_AGENT_ID } from '@turbocode/common/constants/free-agents'
import { TURBOCODE_DEEPSEEK_V4_FLASH_FAST_MODEL_ID } from '@turbocode/common/constants/turbocode-models'

import { createBase3FastWorker } from './base3-fast'

/** The parallel worker a fast-mode DeepSeek Flash root spawns; pinned to the
 *  root's own model so the session gate accepts it. */
const definition = {
  ...createBase3FastWorker(TURBOCODE_DEEPSEEK_V4_FLASH_FAST_MODEL_ID),
  id: TURBOCODE_BASE3_FAST_WORKER_AGENT_ID,
  displayName: 'Buffy Worker on DeepSeek Flash',
}

export default definition
