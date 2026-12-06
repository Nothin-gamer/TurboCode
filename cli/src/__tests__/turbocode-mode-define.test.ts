import { describe, expect, test } from 'bun:test'

import { turbocodeModeDefine } from '../../scripts/turbocode-mode'

describe('turbocodeModeDefine', () => {
  test('refuses a turbocode artifact that is not the free build', () => {
    expect(() => turbocodeModeDefine('turbocode', {})).toThrow(/TURBOCODE_MODE/)
    expect(() =>
      turbocodeModeDefine('turbocode', { TURBOCODE_MODE: 'false' }),
    ).toThrow(/TURBOCODE_MODE/)
    expect(() =>
      turbocodeModeDefine('turbocode', { TURBOCODE_MODE: '1' }),
    ).toThrow(/TURBOCODE_MODE/)
  })

  test('builds turbocode with the flag', () => {
    expect(turbocodeModeDefine('turbocode', { TURBOCODE_MODE: 'true' })).toBe(
      'true',
    )
  })

  test('other artifacts default to the TurboCode client', () => {
    expect(turbocodeModeDefine('turbocode', {})).toBe('false')
    expect(turbocodeModeDefine('codecane', { TURBOCODE_MODE: '1' })).toBe('false')
    expect(turbocodeModeDefine('codecane', { TURBOCODE_MODE: 'true' })).toBe(
      'true',
    )
  })
})
