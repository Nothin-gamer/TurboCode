#!/usr/bin/env bun

/**
 * TurboCode CLI build script.
 *
 * Wraps the existing CLI build-binary.ts with TURBOCODE_MODE=true
 * to produce a free-only variant of the TurboCode CLI.
 *
 * Usage:
 *   bun turbocode/cli/build.ts <version>
 *
 * Example:
 *   bun turbocode/cli/build.ts 1.0.0
 */

import { spawnSync } from 'child_process'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const repoRoot = join(__dirname, '..', '..')

const version = process.argv[2]
if (!version) {
  console.error('Usage: bun turbocode/cli/build.ts <version>')
  process.exit(1)
}

console.log(`Building TurboCode v${version}...`)

const result = spawnSync(
  'bun',
  ['cli/scripts/build-binary.ts', 'turbocode', version],
  {
    cwd: repoRoot,
    stdio: 'inherit',
    env: {
      ...process.env,
      TURBOCODE_MODE: 'true',
    },
  },
)

if (result.status !== 0) {
  console.error('TurboCode build failed')
  process.exit(result.status ?? 1)
}

console.log(`✅ TurboCode v${version} built successfully`)
