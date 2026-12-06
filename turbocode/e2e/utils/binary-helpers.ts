import { existsSync } from 'fs'
import { dirname, resolve } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))
export const REPO_ROOT = resolve(__dirname, '../../..')

export function getTurboCodeBinaryPath(): string {
  if (process.env.TURBOCODE_BINARY) {
    return resolve(process.env.TURBOCODE_BINARY)
  }
  return resolve(REPO_ROOT, 'cli/bin/turbocode')
}

export function requireTurboCodeBinary(): string {
  const binaryPath = getTurboCodeBinaryPath()
  if (!existsSync(binaryPath)) {
    throw new Error(
      `TurboCode binary not found at ${binaryPath}. ` +
        'Build with: bun turbocode/cli/build.ts <version>',
    )
  }
  return binaryPath
}
