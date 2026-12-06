import { afterEach, describe, expect, test } from 'bun:test'

import { TurboCodeSession, requireTurboCodeBinary } from '../utils'

const STARTUP_TIMEOUT = 60_000

describe('TurboCode: Startup', () => {
  let session: TurboCodeSession | null = null

  afterEach(async () => {
    if (session) {
      await session.stop()
      session = null
    }
  })

  test(
    'binary renders its boot screen',
    async () => {
      const binary = requireTurboCodeBinary()
      session = await TurboCodeSession.start(binary)

      // CI can land on multiple post-init screens; accept any known boot marker.
      const output = await session.waitForBootSignal()

      // Belt-and-braces: known fatal markers should never coexist with a
      // rendered logo, but if some race ever surfaces one we still want to
      // see it called out clearly rather than buried in raw output.
      expect(output).not.toContain('Fatal error during startup')
      expect(output).not.toContain('Internal error: tree-sitter.wasm not found')
      expect(output).not.toContain('FATAL')
      expect(output).not.toContain('panic')
      expect(output).not.toContain('Segmentation fault')
    },
    STARTUP_TIMEOUT,
  )

  test(
    'responds to Ctrl+C gracefully',
    async () => {
      const binary = requireTurboCodeBinary()
      session = await TurboCodeSession.start(binary)
      await session.waitForReady()

      await session.sendKey('C-c')

      // Give it a moment to process
      const output = await session.capture(1)

      // Should not show an unhandled error
      expect(output).not.toContain('Unhandled')
      expect(output).not.toContain('FATAL')
    },
    STARTUP_TIMEOUT,
  )
})
