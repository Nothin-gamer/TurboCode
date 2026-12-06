import { execFileSync } from 'node:child_process'

import { describe, expect, test } from 'bun:test'

import { requireTurboCodeBinary } from '../utils'

describe('TurboCode: --help flag', () => {
  test('shows CLI usage information', () => {
    const binary = requireTurboCodeBinary()
    const output = execFileSync(binary, ['--help'], {
      encoding: 'utf-8',
      timeout: 10_000,
    })

    // Should show the binary name
    expect(output.toLowerCase()).toContain('turbocode')

    // Should show usage info
    expect(output).toMatch(/usage|options|commands/i)
  })

  test('does not reference TurboCode', () => {
    const binary = requireTurboCodeBinary()
    const output = execFileSync(binary, ['--help'], {
      encoding: 'utf-8',
      timeout: 10_000,
    })

    // The --help output should say TurboCode, not TurboCode
    expect(output).not.toMatch(/\bturbocode\b/i)
  })
})
