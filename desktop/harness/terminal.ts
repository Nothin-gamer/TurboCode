import { spawn, type ChildProcess } from 'node:child_process'

/**
 * A small command runner for the terminal pane.
 *
 * Each command is a separate child process in the conversation's working folder,
 * streamed back through the same event channel the harness uses. Output is capped
 * so a runaway command (`yes`, a chatty build) cannot fill memory one line at a
 * time, and `kill` stops whatever is still running, including child processes.
 */

export type TerminalEvent =
  | { type: 'terminal-output'; id: string; chunk: string }
  | { type: 'terminal-exit'; id: string; exitCode: number | null }

type ActiveCommand = {
  child: ChildProcess
  output: number
  pending: string
  timer: NodeJS.Timeout | null
  stopping: boolean
}

const MAX_OUTPUT = 300_000
const FLUSH_MS = 24

export class TerminalRunner {
  private readonly emit: (event: TerminalEvent) => void
  private readonly running = new Map<string, ActiveCommand>()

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
      : spawn('/bin/sh', ['-lc', input.command], { cwd: input.cwd, detached: true })

    const entry: ActiveCommand = {
      child,
      output: 0,
      pending: '',
      timer: null,
      stopping: false,
    }
    this.running.set(input.id, entry)

    const flush = () => {
      entry.timer = null
      if (!entry.pending) return
      this.emit({ type: 'terminal-output', id: input.id, chunk: entry.pending })
      entry.pending = ''
    }

    const push = (text: string) => {
      if (entry.output >= MAX_OUTPUT) return
      const room = MAX_OUTPUT - entry.output
      const slice = text.length > room ? text.slice(0, room) : text
      entry.output += slice.length
      entry.pending += slice
      if (entry.output >= MAX_OUTPUT) {
        entry.pending += '\n[output truncated]\n'
      }
      if (!entry.timer) entry.timer = setTimeout(flush, FLUSH_MS)
    }

    child.stdout?.setEncoding('utf8')
    child.stderr?.setEncoding('utf8')
    child.stdout?.on('data', (chunk: string) => push(chunk))
    child.stderr?.on('data', (chunk: string) => push(chunk))

    child.on('error', (error) => {
      push(`\n${error.message}\n`)
    })

    child.on('close', (code) => {
      if (entry.timer) clearTimeout(entry.timer)
      entry.timer = null
      // The terminal entry stays until its own child closes, so a late close
      // from an older command can never clear a newer command's state.
      if (this.running.get(input.id) !== entry) return
      flush()
      this.running.delete(input.id)
      this.emit({ type: 'terminal-exit', id: input.id, exitCode: code })
    })

    return { started: true }
  }

  kill(id: string): void {
    const entry = this.running.get(id)
    if (!entry || entry.stopping) return
    entry.stopping = true
    this.terminate(entry.child)
    // Keep the running entry until the close event fires. That blocks a new
    // command on this id until the old process tree is gone and its exit is sent.
  }

  killAll(): void {
    for (const id of [...this.running.keys()]) this.kill(id)
  }

  private terminate(child: ChildProcess): void {
    if (process.platform === 'win32') {
      if (typeof child.pid !== 'number') {
        child.kill()
        return
      }
      // cmd.exe starts the real command as a child, so killing only cmd.exe
      // leaves the command running. taskkill /T ends the whole process tree.
      const killer = spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
      })
      killer.on('error', () => {
        if (child.exitCode === null) child.kill()
      })
      killer.on('exit', (code) => {
        if (code !== 0 && child.exitCode === null) child.kill()
      })
      return
    }
    if (typeof child.pid === 'number') {
      try {
        process.kill(-child.pid, 'SIGTERM')
        return
      } catch {
        // Fall through to the direct child signal.
      }
    }
    child.kill()
  }
}
