import { expect, test } from 'bun:test'
import { mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { TerminalRunner, type TerminalEvent } from '../terminal'

const waitFor = async (check: () => boolean, timeoutMs = 8000) => {
  const started = Date.now()
  while (!check()) {
    if (Date.now() - started > timeoutMs) {
      throw new Error('Timed out waiting for the terminal check.')
    }
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

test('streams a command\'s output and reports the exit code', async () => {
  const events: TerminalEvent[] = []
  let resolveDone: (value?: unknown) => void = () => {}
  const finished = new Promise((resolve) => {
    resolveDone = resolve
  })

  const runner = new TerminalRunner((event) => {
    events.push(event)
    if (event.type === 'terminal-exit') resolveDone()
  })

  const cwd = await mkdtemp(path.join(tmpdir(), 'turbocode-term-'))
  runner.run({ id: 't1', cwd, command: 'echo term-check' })
  await finished

  const output = events
    .filter((event) => event.type === 'terminal-output')
    .map((event) => (event as { chunk: string }).chunk)
    .join('')

  expect(output).toContain('term-check')
  const exit = events.find((event) => event.type === 'terminal-exit')
  expect((exit as { exitCode: number | null }).exitCode).toBe(0)
  expect(runner.isRunning('t1')).toBe(false)
}, 15_000)

test('reports a failing command and refuses a second one at a time', async () => {
  const events: TerminalEvent[] = []
  let resolveDone: (value?: unknown) => void = () => {}
  const finished = new Promise((resolve) => {
    resolveDone = resolve
  })
  const runner = new TerminalRunner((event) => {
    events.push(event)
    if (event.type === 'terminal-exit') resolveDone()
  })

  const cwd = await mkdtemp(path.join(tmpdir(), 'turbocode-term-'))
  runner.run({ id: 't2', cwd, command: 'exit 3' })
  expect(() => runner.run({ id: 't2', cwd, command: 'echo again' })).toThrow(/already running/)
  await finished

  const exit = events.find((event) => event.type === 'terminal-exit')
  expect((exit as { exitCode: number | null }).exitCode).toBe(3)
}, 15_000)

test('stops the whole command tree and keeps the terminal busy until it exits', async () => {
  const events: TerminalEvent[] = []
  const runner = new TerminalRunner((event) => events.push(event))
  const cwd = await mkdtemp(path.join(tmpdir(), 'turbocode-term-'))
  await writeFile(
    path.join(cwd, 'hold.js'),
    "console.log('CHILD_READY ' + process.pid)\nsetInterval(() => {}, 1000)\n",
  )

  const outputText = () =>
    events
      .filter((event) => event.type === 'terminal-output')
      .map((event) => (event as { chunk: string }).chunk)
      .join('')

  runner.run({ id: 't3', cwd, command: 'bun hold.js' })
  await waitFor(() => /CHILD_READY \d+/.test(outputText()))
  const childPid = Number(/CHILD_READY (\d+)/.exec(outputText())![1])
  const exitCount = () =>
    events.filter((event) => event.type === 'terminal-exit').length

  runner.kill('t3')
  expect(runner.isRunning('t3')).toBe(true)
  expect(() => runner.run({ id: 't3', cwd, command: 'echo second' })).toThrow(
    /already running/,
  )

  await waitFor(() => exitCount() === 1)
  expect(runner.isRunning('t3')).toBe(false)
  await waitFor(() => {
    try {
      process.kill(childPid, 0)
      return false
    } catch {
      return true
    }
  })
  expect(() => process.kill(childPid, 0)).toThrow()

  runner.run({ id: 't3', cwd, command: 'echo second' })
  await waitFor(() => exitCount() === 2)
  expect(outputText()).toContain('second')
  expect(runner.isRunning('t3')).toBe(false)
}, 20_000)

