import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { useTurboCodeSessionStore } from '../../state/turbocode-session-store'
import * as auth from '../auth'
import {
  consumeCrashedTurboCodeSession,
  forgetCrashRecordsFor,
  isProcessAlive,
  recordLiveTurboCodeSession,
} from '../turbocode-session-relaunch'

let configDir: string
let configSpy: ReturnType<typeof spyOn>
const deadPid = () => Bun.spawnSync(['true']).pid
const key = (token: string) => createHash('sha256').update(token).digest('hex')
const hour = () => Date.now() + 3_600_000

function writeRecord(
  pid: number,
  fields: Partial<{
    instanceId: string
    model: string
    token: string
    expiresAt: number
  }> = {},
) {
  writeFileSync(
    join(configDir, `turbocode-live-${pid}.json`),
    JSON.stringify({
      instanceId: fields.instanceId ?? 'cli:held',
      model: fields.model ?? 'mimo/mimo-v2.5',
      tokenKey: key(fields.token ?? 'account-a'),
      ownerPid: pid,
      expiresAt: fields.expiresAt ?? hour(),
    }),
  )
}

beforeEach(() => {
  configDir = mkdtempSync(join(tmpdir(), 'cli-crash-recovery-'))
  configSpy = spyOn(auth, 'getConfigDir').mockReturnValue(configDir)
})
afterEach(() => {
  configSpy.mockRestore()
  rmSync(configDir, { recursive: true, force: true })
})

test('a dead owner on the same account resumes its unexpired hour once', () => {
  writeRecord(deadPid())
  expect(consumeCrashedTurboCodeSession('account-a')).toEqual({
    instanceId: 'cli:held',
    model: 'mimo/mimo-v2.5',
  })
  // single-use: a second terminal opened at the same time buys its own hour
  expect(consumeCrashedTurboCodeSession('account-a')).toBeUndefined()
  expect(readdirSync(configDir)).toEqual([])
})

test('a running CLI is never resumed from under itself', () => {
  const child = Bun.spawn(['sleep', '5'])
  try {
    writeRecord(child.pid)
    expect(isProcessAlive(child.pid)).toBe(true)
    expect(consumeCrashedTurboCodeSession('account-a')).toBeUndefined()
    expect(existsSync(join(configDir, `turbocode-live-${child.pid}.json`))).toBe(
      true,
    )
  } finally {
    child.kill()
  }
})

test('another account cannot resume the hour', () => {
  writeRecord(deadPid(), { token: 'account-a' })
  expect(consumeCrashedTurboCodeSession('account-b')).toBeUndefined()
})

test('an expired hour is not resumed and its record is cleaned up', () => {
  const pid = deadPid()
  writeRecord(pid, { expiresAt: Date.now() - 1 })
  expect(consumeCrashedTurboCodeSession('account-a')).toBeUndefined()
  expect(existsSync(join(configDir, `turbocode-live-${pid}.json`))).toBe(false)
})

test('an instance a live CLI already holds is not resumed through a stale record', () => {
  // update restart: the dead parent's record and the live child's share one id
  writeRecord(deadPid(), { instanceId: 'cli:shared' })
  writeRecord(process.pid, { instanceId: 'cli:shared' })
  expect(consumeCrashedTurboCodeSession('account-a')).toBeUndefined()
})

test('an update handoff retires the dead parent record of the same instance', () => {
  const pid = deadPid()
  writeRecord(pid, { instanceId: 'cli:handed-off' })
  forgetCrashRecordsFor('cli:handed-off')
  expect(existsSync(join(configDir, `turbocode-live-${pid}.json`))).toBe(false)
})

test('the newest of several crashed hours is resumed first', () => {
  writeRecord(deadPid(), {
    instanceId: 'cli:older',
    expiresAt: hour() - 60_000,
  })
  writeRecord(deadPid(), { instanceId: 'cli:newer' })
  expect(consumeCrashedTurboCodeSession('account-a')?.instanceId).toBe(
    'cli:newer',
  )
})

test('only CLI multi-session claims are recorded', () => {
  recordLiveTurboCodeSession(
    {
      instanceId: 'legacy-id',
      model: 'm',
      expiresAt: new Date(hour()).toISOString(),
    },
    'account-a',
  )
  expect(readdirSync(configDir)).toEqual([])
  recordLiveTurboCodeSession(
    {
      instanceId: 'cli:x',
      model: 'm',
      expiresAt: new Date(hour()).toISOString(),
    },
    'account-a',
  )
  expect(readdirSync(configDir)).toEqual([`turbocode-live-${process.pid}.json`])
})

// "The CLI crashed (went blank) ... when manually opened again the Freebucks
// are deducted": closing the terminal of a frozen CLI sent SIGHUP, whose exit
// path ENDED the hour, so the next launch had nothing to resume and bought it
// again. An exit caused from outside the app now keeps the hour like a crash.
describe('an exit from outside the app keeps the hour for the next launch', () => {
  const token = 'account-a'
  const held = {
    status: 'active' as const,
    accessTier: 'full' as const,
    model: 'mimo/mimo-v2.5',
    instanceId: 'cli:closed-terminal',
    admittedAt: new Date().toISOString(),
    expiresAt: new Date(hour()).toISOString(),
    remainingMs: 3_000_000,
  }
  let fetchSpy: ReturnType<typeof spyOn>
  let authSpy: ReturnType<typeof spyOn>
  beforeEach(() => {
    authSpy = spyOn(auth, 'getAuthTokenDetails').mockReturnValue({
      token,
      source: 'environment',
    })
    fetchSpy = spyOn(globalThis, 'fetch').mockImplementation((async () =>
      Response.json({ status: 'ended' })) as unknown as typeof fetch)
    useTurboCodeSessionStore.getState().setSession(held)
    recordLiveTurboCodeSession(held, token)
  })
  afterEach(() => {
    fetchSpy.mockRestore()
    authSpy.mockRestore()
    useTurboCodeSessionStore.setState({ slotKeptForRelaunch: false })
    useTurboCodeSessionStore.getState().setSession(null)
  })

  /** What the next launch sees once this process has exited. */
  function relaunch() {
    const own = join(configDir, `turbocode-live-${process.pid}.json`)
    if (!existsSync(own)) return consumeCrashedTurboCodeSession(token)
    const pid = deadPid()
    const record = JSON.parse(readFileSync(own, 'utf8'))
    rmSync(own)
    writeFileSync(
      join(configDir, `turbocode-live-${pid}.json`),
      JSON.stringify({ ...record, ownerPid: pid }),
    )
    return consumeCrashedTurboCodeSession(token)
  }

  test('terminal closed: no end is sent and the relaunch resumes the hour', async () => {
    useTurboCodeSessionStore.getState().keepSlotForResume()
    // exitCliCleanly and the session hook's unmount both release on the way out
    await useTurboCodeSessionStore.getState().releaseSlot()
    await useTurboCodeSessionStore.getState().releaseSlot(held)
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(relaunch()).toEqual({
      instanceId: 'cli:closed-terminal',
      model: 'mimo/mimo-v2.5',
    })
  })

  test('an in-app quit still ends the hour, leaving nothing to resume', async () => {
    await useTurboCodeSessionStore.getState().releaseSlot()
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(fetchSpy.mock.calls[0]![1].method).toBe('DELETE')
    expect(relaunch()).toBeUndefined()
  })

  // A quit exits a second after sending its DELETE. When that DELETE never
  // landed, the record was already gone and the hour still held on the
  // server, so the next launch bought another (2026-11-27).
  test.each(['still in flight when the process exits', 'failed'] as const)(
    'an in-app quit whose end is %s leaves the hour for the next launch',
    async (outcome) => {
      let exit = () => {}
      fetchSpy.mockImplementation((() =>
        outcome === 'failed'
          ? Promise.reject(new Error('network down'))
          : new Promise((_, reject) => {
              exit = () => reject(new Error('process exited'))
            })) as unknown as typeof fetch)
      const released = useTurboCodeSessionStore
        .getState()
        .releaseSlot()
        .catch(() => {})
      try {
        for (let i = 0; i < 100 && fetchSpy.mock.calls.length === 0; i++)
          await Bun.sleep(1)
        await Bun.sleep(5)
        expect(fetchSpy).toHaveBeenCalledTimes(1)
        expect(fetchSpy.mock.calls[0]![1].method).toBe('DELETE')
        expect(relaunch()).toEqual({
          instanceId: 'cli:closed-terminal',
          model: 'mimo/mimo-v2.5',
        })
      } finally {
        exit()
        await released
      }
    },
  )

  test('only an active hour is kept; anything else is released as before', async () => {
    useTurboCodeSessionStore
      .getState()
      .setSession({ ...held, status: 'ended' } as any)
    useTurboCodeSessionStore.getState().keepSlotForResume()
    expect(useTurboCodeSessionStore.getState().slotKeptForRelaunch).toBe(false)
    await useTurboCodeSessionStore.getState().releaseSlot()
    expect(fetchSpy).toHaveBeenCalledTimes(1)
  })
})
