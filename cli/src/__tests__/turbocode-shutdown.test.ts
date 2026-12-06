import { describe, expect, test } from 'bun:test'

import {
  TURBOCODE_SHUTDOWN_NOTICE,
  isTurboCodeShutdown,
  runTurboCodeShutdown,
} from '../turbocode-shutdown'

import type { ShutdownIo } from '../turbocode-shutdown'

const TURBOCODE_BINARY = { TURBOCODE_MODE: 'false', TURBOCODE_IS_BINARY: 'true' }
const TURBOCODE_FREE_MODE_BINARY = { TURBOCODE_MODE: 'true', TURBOCODE_IS_BINARY: 'true' }

describe('isTurboCodeShutdown', () => {
  test('a TurboCode binary shuts down', () => {
    expect(isTurboCodeShutdown(['turbocode', 'turbocode'], TURBOCODE_BINARY)).toBe(
      true,
    )
    expect(
      isTurboCodeShutdown(['turbocode', 'turbocode', '--max', 'fix it'], {
        TURBOCODE_IS_BINARY: 'true',
      }),
    ).toBe(true)
  })

  test('a TurboCode binary and a source run keep the full CLI', () => {
    expect(isTurboCodeShutdown(['turbocode', 'turbocode'], TURBOCODE_FREE_MODE_BINARY)).toBe(
      false,
    )
    expect(
      isTurboCodeShutdown(['bun', 'src/entry.ts'], { TURBOCODE_MODE: 'false' }),
    ).toBe(false)
  })

  test('the release smoke probes still reach the full TurboCode CLI', () => {
    for (const flag of ['--smoke-tree-sitter', '--smoke-api-url']) {
      expect(
        isTurboCodeShutdown(['turbocode', 'turbocode', flag], TURBOCODE_FREE_MODE_BINARY),
      ).toBe(false)
    }
  })
})

function harness(overrides: Partial<ShutdownIo> = {}, turbocodeExitCode = 0) {
  const output: string[] = []
  const started: string[] = []
  const io: Partial<ShutdownIo> = {
    argv: ['turbocode', 'turbocode'],
    cwd: '/work/project',
    interactive: true,
    version: '1.0.689',
    write: (text) => output.push(text),
    ask: async () => '',
    startTurboCode: async (cwd) => {
      started.push(cwd)
      return turbocodeExitCode
    },
    ...overrides,
  }
  return { io, output: () => output.join(''), started }
}

describe('runTurboCodeShutdown', () => {
  test('an interactive user who accepts is handed to TurboCode in their project', async () => {
    const { io, output, started } = harness({}, 7)

    expect(await runTurboCodeShutdown(io)).toBe(7)
    expect(output()).toContain(TURBOCODE_SHUTDOWN_NOTICE)
    expect(started).toEqual(['/work/project'])
  })

  test('--cwd carries over to TurboCode', async () => {
    for (const argv of [
      ['turbocode', 'turbocode', '--cwd', 'app'],
      ['turbocode', 'turbocode', '--cwd=app'],
    ]) {
      const { io, started } = harness({ argv, ask: async () => 'y' })
      await runTurboCodeShutdown(io)
      expect(started).toEqual(['/work/project/app'])
    }
  })

  test('declining prints the install command and starts nothing', async () => {
    const { io, output, started } = harness({ ask: async () => 'n' })

    expect(await runTurboCodeShutdown(io)).toBe(0)
    expect(output()).toContain('npm install -g turbocode')
    expect(started).toEqual([])
  })

  test('a non-interactive run prints the notice and fails without prompting', async () => {
    const { io, output, started } = harness({
      interactive: false,
      ask: async () => {
        throw new Error('must not prompt')
      },
    })

    expect(await runTurboCodeShutdown(io)).toBe(1)
    expect(output()).toContain(TURBOCODE_SHUTDOWN_NOTICE)
    expect(output()).toContain('npm install -g turbocode')
    expect(started).toEqual([])
  })

  test('a missing npx falls back to the install command', async () => {
    const { io, output } = harness({
      startTurboCode: async () => new Error('spawn npx ENOENT'),
    })

    expect(await runTurboCodeShutdown(io)).toBe(1)
    expect(output()).toContain('npm install -g turbocode')
  })

  test('--version still prints only the version', async () => {
    const { io, output, started } = harness({
      argv: ['turbocode', 'turbocode', '--version'],
    })

    expect(await runTurboCodeShutdown(io)).toBe(0)
    expect(output()).toBe('1.0.689\n')
    expect(started).toEqual([])
  })
})
