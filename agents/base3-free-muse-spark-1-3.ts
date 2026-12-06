import { TURBOCODE_MUSE_SPARK_13_CONTRIBUTOR_MODEL_ID } from '@turbocode/common/constants/turbocode-models'

import { createBase3CliRoot } from './base3'

/**
 * Muse Spark 1.3 Contributor on the CLI, and by the shared root id on Desktop.
 *
 * Uses the single-loop harness, which keeps the provider request count per
 * turn low. No `reasoningOptions`, like every TurboCode root — the catalog owns the ladder
 * (`xhigh` is a rung the shared AgentDefinition enum cannot express) and the
 * server fills it in, so the picker and the wire cannot drift.
 */
const definition = {
  ...createBase3CliRoot({
    model: TURBOCODE_MUSE_SPARK_13_CONTRIBUTOR_MODEL_ID,
    isTurboCode: true,
  }),
  id: 'base3-free-muse-spark-1-3',
  displayName: 'Buffy on Muse Spark 1.3',
}

export default definition
