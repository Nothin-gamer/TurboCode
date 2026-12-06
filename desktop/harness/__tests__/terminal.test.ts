import { expect, test } from 'bun:test'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { TerminalRunner, type TerminalEvent } from '../terminal'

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

