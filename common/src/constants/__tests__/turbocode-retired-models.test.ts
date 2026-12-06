import { describe, expect, test } from 'bun:test'

import {
  TURBOCODE_MODELS,
  TURBOCODE_PAUSED_FREE_MODEL_IDS,
  TURBOCODE_SPACE_BUNNY_ALPHA_MODEL_ID,
  turbocodeRetiredModelMessage,
  getTurboCodeModelsForAccessTier,
  isTurboCodeModelId,
  isTurboCodeRetiredModelId,
  SUPPORTED_TURBOCODE_MODELS,
} from '../turbocode-models'

describe('retired free models', () => {
  test('recognised retired ids are retired; every listed model is not', () => {
    for (const id of [
      'minimax/minimax-m3',
      'minimax/minimax-m3-20260211',
      'z-ai/glm-5.2',
      'stealth/ox-alpha',
      'stealth/ox-alpha-20260820',
      'deepseek/deepseek-v4-pro',
    ])
      expect(isTurboCodeRetiredModelId(id)).toBe(true)
    for (const model of TURBOCODE_MODELS)
      expect(isTurboCodeRetiredModelId(model.id)).toBe(false)
    expect(isTurboCodeRetiredModelId('some/unknown-model')).toBe(false)
    // Paused, but still a paid path on TurboCode's own Luna agents.
    expect(isTurboCodeRetiredModelId('openai/gpt-5.6-luna')).toBe(false)
    expect(isTurboCodeRetiredModelId(null)).toBe(false)
  })

  test('the message names the model and how to update', () => {
    const message = turbocodeRetiredModelMessage('minimax/minimax-m3')
    expect(message).toContain('MiniMax M3 is no longer available')
    expect(message).toContain('npm install -g turbocode@latest')
    expect(message).toContain('TurboCode Desktop')
  })
})

test('Space Bunny Alpha is withdrawn: in no picker at any tier, still recognised', () => {
  for (const tier of ['full', 'limited'] as const) {
    expect(
      getTurboCodeModelsForAccessTier(tier).map((m) => m.id),
    ).not.toContain(TURBOCODE_SPACE_BUNNY_ALPHA_MODEL_ID)
  }
  expect(TURBOCODE_PAUSED_FREE_MODEL_IDS).toContain(
    TURBOCODE_SPACE_BUNNY_ALPHA_MODEL_ID,
  )
  expect(isTurboCodeModelId(TURBOCODE_SPACE_BUNNY_ALPHA_MODEL_ID)).toBe(false)
  expect(
    SUPPORTED_TURBOCODE_MODELS.some(
      (m) => m.id === TURBOCODE_SPACE_BUNNY_ALPHA_MODEL_ID,
    ),
  ).toBe(true)
})
