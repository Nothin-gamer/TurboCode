import { afterEach, describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  TURBOCODE_DEEPSEEK_V4_FLASH_MODEL_ID,
  getTurboCodeModelDefaultEffort,
} from '@turbocode/common/constants/turbocode-models'
import {
  useTurboCodeModelStore,
  getTurboCodeReasoningEffortForModel,
  getEffectiveTurboCodeReasoningEffort,
} from '../../state/turbocode-model-store'

const previous = useTurboCodeModelStore.getState().reasoningEffortByModel
afterEach(() =>
  useTurboCodeModelStore.setState({ reasoningEffortByModel: previous }),
)

describe('per-model reasoning', () => {
  const model = TURBOCODE_DEEPSEEK_V4_FLASH_MODEL_ID
  test('uses the catalog default without sending an override', () => {
    useTurboCodeModelStore.setState({ reasoningEffortByModel: {} })
    expect(getTurboCodeReasoningEffortForModel(model)).toBeNull()
    expect(getEffectiveTurboCodeReasoningEffort(model)).toBe(
      getTurboCodeModelDefaultEffort(model),
    )
  })
  test('uses supported overrides and ignores stale unsupported levels', () => {
    useTurboCodeModelStore.setState({
      reasoningEffortByModel: { [model]: 'low' },
    })
    expect(getTurboCodeReasoningEffortForModel(model)).toBe('low')
    useTurboCodeModelStore.setState({
      reasoningEffortByModel: { [model]: 'xhigh' },
    })
    expect(getTurboCodeReasoningEffortForModel(model)).toBeNull()
  })
})

/**
 * The send path, asserted by reading the source for the same reason the runner's
 * effortForwarding test does: an absent metadata field IS how "use the default"
 * is expressed, so a dropped value is invisible to every other test.
 */
describe('the CLI turn carries the chosen effort', () => {
  const source = readFileSync(
    join(import.meta.dir, '..', '..', 'hooks', 'use-send-message.ts'),
    'utf8',
  )

  test('it reaches extraTurboCodeMetadata under the name the server reads', () => {
    const metadata = source.slice(source.indexOf('extraTurboCodeMetadata:'))
    expect(metadata).toContain('turbocode_reasoning_effort')
    expect(metadata).toContain('turbocodeReasoningEffort')
  })
})
