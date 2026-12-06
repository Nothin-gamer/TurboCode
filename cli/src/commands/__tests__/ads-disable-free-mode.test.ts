import { describe, expect, test } from 'bun:test'
import path from 'node:path'

import { TURBOCODE_ADS_FIXED_COPY, handleAdsDisable } from '../ads'

/**
 * `handleAdsDisable` on the TurboCode binary.
 *
 * The command is not registered there (turbocode-command-aliases.test.ts pins
 * that), so this is the backstop behind the registry: `getAdsEnabled()`
 * short-circuits to `true` when `IS_TURBOCODE`, and the shared settings file is
 * read by the TurboCode client, where `adsEnabled: false` does turn ads off. A
 * write here would preselect an ad-free TurboCode session.
 *
 * The mode is injected rather than read from `process.env`, because `IS_TURBOCODE`
 * is a module constant fixed at import time and bun shares one module registry
 * across test files: an env-based test would silently test whichever mode the
 * first file happened to import.
 */

describe('/ads:disable in TurboCode', () => {
  test('refuses in words and writes no setting', () => {
    const saves: Record<string, unknown>[] = []
    const next = handleAdsDisable({
      isTurboCode: true,
      save: (settings) => {
        saves.push(settings as Record<string, unknown>)
      },
    }).postUserMessage([])

    expect(next.at(-1)?.content).toBe(TURBOCODE_ADS_FIXED_COPY)
    expect(saves).toEqual([])
  })

  /**
   * The injected flag proves the LOGIC; this proves the WIRING.
   *
   * `IS_TURBOCODE` is fixed at import time and bun shares one module registry
   * across test files, so no in-process test can put this file in the free
   * build. A child process can: `TURBOCODE_MODE=true` with the same preload the
   * package's bunfig gives every test. Without this case, deleting the
   * `?? IS_TURBOCODE` default — the one line that makes the refusal reach
   * production — would leave both tests above green.
   */
  test('the production default refuses on a TURBOCODE_MODE=true build', () => {
    const cliRoot = path.resolve(import.meta.dir, '../../..')
    const preload = path.resolve(
      import.meta.dir,
      '../../../../sdk/test/setup-env.ts',
    )
    const script = [
      "const m = await import('./src/commands/ads.ts')",
      'let saves = 0',
      'const r = m.handleAdsDisable({ save: () => { saves += 1 } })',
      'const [msg] = r.postUserMessage([])',
      'console.log(JSON.stringify({',
      '  refusal: msg.content === m.TURBOCODE_ADS_FIXED_COPY,',
      '  saves,',
      '}))',
    ].join('\n')

    const proc = Bun.spawnSync({
      cmd: ['bun', '--preload', preload, '-e', script],
      cwd: cliRoot,
      env: { ...process.env, TURBOCODE_MODE: 'true' },
      stdout: 'pipe',
      stderr: 'pipe',
    })

    expect(proc.stderr.toString()).toBe('')
    expect(proc.exitCode).toBe(0)
    const last = proc.stdout.toString().trim().split('\n').at(-1)!
    expect(JSON.parse(last)).toEqual({ refusal: true, saves: 0 })
  })

  test('still disables ads on the paid (non-TurboCode) build', () => {
    const saves: Record<string, unknown>[] = []
    const next = handleAdsDisable({
      isTurboCode: false,
      save: (settings) => {
        saves.push(settings as Record<string, unknown>)
      },
    }).postUserMessage([])

    expect(saves).toEqual([{ adsEnabled: false }])
    expect(next.at(-1)?.content).toBe('Ads disabled.')
  })
})
