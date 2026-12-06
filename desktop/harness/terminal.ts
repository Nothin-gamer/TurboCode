import { spawn, type ChildProcess } from 'node:child_process'

/**
 * A small command runner for the terminal pane.
 *
 * Each command is a separate child process in the conversation's working folder,
 * streamed back through the same event channel the harness uses. Output is capped
 * so a runaway command (`yes`, a chatty build) cannot fill memory one line at a
 * time, and `kill` stops whatever is still running.
 */

export type TerminalEvent =
  | { type: 'terminal-output'; id: string; chunk: string }
  | { type: 'terminal-exit'; id: string; exitCode: number | null }

const MAX_OUTPUT = 300_000
const FLUSH_MS = 24

export class TerminalRunner {
  private readonly emit: (event: TerminalEvent) => void
  private readonly running = new Map<string, ChildProcess>()
  private readonly output = new Map<string, number>()

  constructor(emit: (event: TerminalEvent) => void) {
    this.emit = emit
  }

  isRunning(id: string): boolean {
    return this.running.has(id)
  }

  run(input: { id: string; cwd: string; command: string }): { started: boolean } {
    if (this.running.has(input.id)) {
      throw new Error('A command is already running in this terminal.')
    }

    const isWindows = process.platform === 'win32'
    const child = isWindows
      ? spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', input.command], {
          cwd: input.cwd,
          windowsHide: true,
        })
      : spawn('/bin/sh', ['-lc', input.command], { cwd: input.cwd })

    this.running.set(input.id, child)
    this.output.set(input.id, 0)

    let pending = ''
    let timer: NodeJS.Timeout | null = null

    const flush = () => {
      timer = null
      if (!pending) return
      this.emit({ type: 'terminal-output', id: input.id, chunk: pending })
      pending = ''
    }

    const push = (text: string) => {
      const seen = this.output.get(input.id) ?? 0
      if (seen >= MAX_OUTPUT) return
      const room = MAX_OUTPUT - seen
      const slice = text.length > room ? text.slice(0, room) : text
      this.output.set(input.id, seen + slice.length)
      pending += slice
      if (seen + slice.length >= MAX_OUTPUT) {
        pending += '\n[output truncated]\n'
      }
      if (!timer) timer = setTimeout(flush, FLUSH_MS)
    }

    child.stdout?.setEncoding('utf8')
    child.stderr?.setEncoding('utf8')
    child.stdout?.on('data', (chunk: string) => push(chunk))
    child.stderr?.on('data', (chunk: string) => push(chunk))

    child.on('error', (error) => {
      push(`\n${error.message}\n`)
    })

    child.on('close', (code) => {
      if (timer) clearTimeout(timer)
      flush()
      this.running.delete(input.id)
      this.output.delete(input.id)
      this.emit({ type: 'terminal-exit', id: input.id, exitCode: code })
    })

    return { started: true }
  }

  kill(id: string): void {
    const child = this.running.get(id)
    if (!child) return
    child.kill()
    this.running.delete(id)
  }

  killAll(): void {
    for (const id of [...this.running.keys()]) this.kill(id)
  }
}
