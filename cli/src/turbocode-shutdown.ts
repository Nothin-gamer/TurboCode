import { spawn } from 'child_process'
import path from 'path'
import readline from 'readline'

import { getCliEnv } from './utils/env'

import type { CliEnv } from './types/env'

// TurboCode shut down on 2026-12-01. The last TurboCode release keeps only this
// entry path: it never calls a TurboCode endpoint, and sends users to TurboCode.

export const TURBOCODE_SHUTDOWN_NOTICE =
  'TurboCode has shut down. TurboCode is the free replacement: https://turbocode.com'

const INSTALL_HINT =
  'Install TurboCode with: npm install -g turbocode\nThen run: turbocode\n'

// The release smoke test (cli/scripts/smoke-binary.ts) still needs the full
// CLI for these probes.
const RELEASE_SMOKE_FLAGS = new Set([
  '--smoke-tree-sitter',
  '--smoke-api-url',
  '--smoke-terminal-broker',
])

/**
 * True for a compiled TurboCode (or codecane) binary. A TurboCode build and a
 * source run (`bun dev`, tests) keep the full CLI.
 */
export function isTurboCodeShutdown(
  argv: string[],
  env: Pick<CliEnv, 'TURBOCODE_MODE' | 'TURBOCODE_IS_BINARY'> = getCliEnv(),
): boolean {
  return (
    env.TURBOCODE_MODE !== 'true' &&
    env.TURBOCODE_IS_BINARY === 'true' &&
    !argv.slice(2).some((arg) => RELEASE_SMOKE_FLAGS.has(arg))
  )
}

export type ShutdownIo = {
  argv: string[]
  cwd: string
  interactive: boolean
  version: string
  write: (text: string) => void
  ask: (question: string) => Promise<string>
  /** Resolves to TurboCode's exit code, or the error that kept it from starting. */
  startTurboCode: (cwd: string) => Promise<number | Error>
}

/** Prints the notice, offers to start TurboCode, and returns the exit code. */
export async function runTurboCodeShutdown(
  overrides: Partial<ShutdownIo> = {},
): Promise<number> {
  const io: ShutdownIo = {
    argv: process.argv,
    cwd: process.cwd(),
    interactive: process.stdin.isTTY === true && process.stdout.isTTY === true,
    version: getCliEnv().TURBOCODE_CLI_VERSION ?? 'dev',
    write: (text) => process.stdout.write(text),
    ask: askOnTerminal,
    startTurboCode: startTurboCodeWithNpx,
    ...overrides,
  }
  const args = io.argv.slice(2)

  if (args.includes('--version') || args.includes('-v')) {
    io.write(`${io.version}\n`)
    return 0
  }

  io.write(`\n${TURBOCODE_SHUTDOWN_NOTICE}\n\n`)
  if (!io.interactive) {
    io.write(INSTALL_HINT)
    return 1
  }

  const answer = (
    await io.ask('Start TurboCode now? This runs `npx turbocode@latest`. [Y/n] ')
  )
    .trim()
    .toLowerCase()
  if (answer !== '' && answer !== 'y' && answer !== 'yes') {
    io.write(INSTALL_HINT)
    return 0
  }

  // TurboCode rejects TurboCode's prompt and mode arguments, so only the
  // working directory carries over.
  const result = await io.startTurboCode(resolveCwd(args, io.cwd))
  if (result instanceof Error) {
    io.write(`Could not start TurboCode (${result.message}).\n${INSTALL_HINT}`)
    return 1
  }
  return result
}

function resolveCwd(args: string[], cwd: string): string {
  const flagIndex = args.indexOf('--cwd')
  const value =
    flagIndex === -1
      ? args.find((arg) => arg.startsWith('--cwd='))?.slice('--cwd='.length)
      : args[flagIndex + 1]
  return value ? path.resolve(cwd, value) : cwd
}

function askOnTerminal(question: string): Promise<string> {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  })
  return new Promise((resolve) => {
    // Ctrl+C or Ctrl+D at the prompt declines.
    rl.once('SIGINT', () => rl.close())
    rl.once('close', () => resolve('n'))
    rl.question(question, (answer) => {
      resolve(answer)
      rl.close()
    })
  })
}

function startTurboCodeWithNpx(cwd: string): Promise<number | Error> {
  return new Promise((resolve) => {
    // TurboCode owns Ctrl+C while it runs; this process waits for its exit.
    const ignoreSigint = () => {}
    process.on('SIGINT', ignoreSigint)
    const finish = (result: number | Error) => {
      process.off('SIGINT', ignoreSigint)
      resolve(result)
    }
    // Fixed arguments only, so the Windows shell (needed for npx.cmd) never
    // sees user input.
    const child = spawn('npx', ['--yes', 'turbocode@latest'], {
      cwd,
      stdio: 'inherit',
      shell: process.platform === 'win32',
    })
    child.once('error', finish)
    child.once('exit', (code, signal) => finish(signal ? 1 : (code ?? 1)))
  })
}
