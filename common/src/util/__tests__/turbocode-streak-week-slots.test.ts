import { describe, expect, test } from 'bun:test'

import { getTurboCodeStreakWeekSlots } from '../turbocode-streak-line'

describe('getTurboCodeStreakWeekSlots', () => {
  test('no streak: today is the first slot', () => {
    expect(getTurboCodeStreakWeekSlots(0, false)).toEqual([
      'today', 'empty', 'empty', 'empty', 'empty', 'empty', 'empty',
    ])
  })

  test('mid-week: done days, then today while it is unsent', () => {
    expect(getTurboCodeStreakWeekSlots(3, false)).toEqual([
      'done', 'done', 'done', 'today', 'empty', 'empty', 'empty',
    ])
    expect(getTurboCodeStreakWeekSlots(3, true)).toEqual([
      'done', 'done', 'done', 'empty', 'empty', 'empty', 'empty',
    ])
  })

  test('past the week the row stays full', () => {
    expect(getTurboCodeStreakWeekSlots(19, false)).toEqual(Array(7).fill('done'))
  })
})
