import { describe, expect, test } from 'bun:test'

import {
  turbocodeChatPickerHint,
  turbocodeModelNavigationDirectionForKey,
  nextTurboCodeModelId,
} from '../turbocode-model-navigation'

describe('nextTurboCodeModelId', () => {
  test('moves to the next model when moving forward', () => {
    const modelIds = ['glm', 'minimax']

    expect(
      nextTurboCodeModelId({
        modelIds,
        focusedId: 'minimax',
        direction: 'forward',
      }),
    ).toBe('glm')
  })

  test('moves to the previous model when moving backward', () => {
    const modelIds = ['glm', 'minimax']

    expect(
      nextTurboCodeModelId({
        modelIds,
        focusedId: 'minimax',
        direction: 'backward',
      }),
    ).toBe('glm')
  })

  test('wraps through every model regardless of selectability', () => {
    const modelIds = ['glm', 'minimax', 'other']

    expect(
      nextTurboCodeModelId({
        modelIds,
        focusedId: 'minimax',
        direction: 'forward',
      }),
    ).toBe('other')
  })

  test('returns null when no model exists', () => {
    expect(
      nextTurboCodeModelId({
        modelIds: [],
        focusedId: 'glm',
        direction: 'forward',
      }),
    ).toBeNull()
  })
})

describe('turbocodeModelNavigationDirectionForKey', () => {
  test('maps arrow keys to model navigation directions', () => {
    expect(turbocodeModelNavigationDirectionForKey({ name: 'down' })).toBe(
      'forward',
    )
    expect(turbocodeModelNavigationDirectionForKey({ name: 'right' })).toBe(
      'forward',
    )
    expect(turbocodeModelNavigationDirectionForKey({ name: 'up' })).toBe(
      'backward',
    )
    expect(turbocodeModelNavigationDirectionForKey({ name: 'left' })).toBe(
      'backward',
    )
  })

  test('maps tab and shift-tab to model navigation directions', () => {
    expect(turbocodeModelNavigationDirectionForKey({ name: 'tab' })).toBe(
      'forward',
    )
    expect(
      turbocodeModelNavigationDirectionForKey({ name: 'tab', shift: true }),
    ).toBe('backward')
  })

  test('maps terminal tab sequences to model navigation directions', () => {
    expect(turbocodeModelNavigationDirectionForKey({ sequence: '\t' })).toBe(
      'forward',
    )
    expect(
      turbocodeModelNavigationDirectionForKey({ sequence: '\x1b[9u' }),
    ).toBe('forward')
    expect(
      turbocodeModelNavigationDirectionForKey({ sequence: '\x1b[Z' }),
    ).toBe('backward')
    expect(
      turbocodeModelNavigationDirectionForKey({ sequence: '\x1b[9;2u' }),
    ).toBe('backward')
    expect(
      turbocodeModelNavigationDirectionForKey({ sequence: '\x1b[27;2;9~' }),
    ).toBe('backward')
  })

  test('ignores non-navigation keys', () => {
    expect(turbocodeModelNavigationDirectionForKey({ name: 'enter' })).toBeNull()
  })
})

describe('turbocodeChatPickerHint', () => {
  test('names the arrows only when there is another model to move to', () => {
    expect(
      turbocodeChatPickerHint({ modelCount: 3, focusedHasReasoning: true }),
    ).toBe('↑↓ choose model · Tab reasoning · Enter select · Esc cancel')
    expect(
      turbocodeChatPickerHint({ modelCount: 1, focusedHasReasoning: true }),
    ).toBe('Tab reasoning · Enter select · Esc cancel')
  })

  test('names Tab only when the focused row has a reasoning ladder', () => {
    expect(
      turbocodeChatPickerHint({ modelCount: 2, focusedHasReasoning: false }),
    ).toBe('↑↓ choose model · Enter select · Esc cancel')
  })
})
