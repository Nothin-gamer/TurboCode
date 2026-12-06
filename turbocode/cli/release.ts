#!/usr/bin/env bun

/**
 * TurboCode CLI release script.
 *
 * Triggers the turbocode-release.yml GitHub Actions workflow
 * to build, publish, and release the TurboCode CLI to npm.
 *
 * Usage:
 *   bun turbocode/cli/release.ts [patch|minor|major] [--ref <commit-sha>]
 *
 * Requires:
 *   TURBOCODE_GITHUB_TOKEN environment variable
 */

import { execSync } from 'child_process'

const args = process.argv.slice(2)

let versionType = 'patch'
let checkoutRef = ''

for (let i = 0; i < args.length; i++) {
  if (args[i] === '--ref' && args[i + 1]) {
    checkoutRef = args[i + 1]
    i++
  } else if (!args[i].startsWith('--')) {
    versionType = args[i]
  }
}

function log(message: string) {
  console.log(`${message}`)
}

function error(message: string): never {
  console.error(`❌ ${message}`)
  process.exit(1)
}

function formatTimestamp() {
  const now = new Date()
  const options = {
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZoneName: 'short',
  } as const
  return now.toLocaleDateString('en-US', options)
}

function checkGitHubToken() {
  const token = process.env.TURBOCODE_GITHUB_TOKEN
  if (!token) {
    error(
      'TURBOCODE_GITHUB_TOKEN environment variable is required but not set.\n' +
        'Please set it with your GitHub personal access token or use the infisical setup.',
    )
  }

  process.env.GITHUB_TOKEN = token
  return token
}

async function triggerWorkflow(versionType: string, checkoutRef: string) {
  if (!process.env.GITHUB_TOKEN) {
    error('GITHUB_TOKEN environment variable is required but not set')
  }

  try {
    const inputs: Record<string, string> = { version_type: versionType }
    if (checkoutRef) {
      inputs.checkout_ref = checkoutRef
    }
    const payload = JSON.stringify({ ref: 'main', inputs })

    const triggerCmd = `curl -s -w "HTTP Status: %{http_code}" -X POST \
      -H "Accept: application/vnd.github.v3+json" \
      -H "Authorization: token ${process.env.GITHUB_TOKEN}" \
      -H "Content-Type: application/json" \
      https://api.github.com/repos/TurboCode/turbocode-private/actions/workflows/turbocode-release.yml/dispatches \
      -d '${payload}'`

    const response = execSync(triggerCmd, { encoding: 'utf8' })

    if (response.includes('workflow_dispatch')) {
      log(`⚠️  Workflow dispatch failed: ${response}`)
      log(
        'Please manually trigger the workflow at: https://github.com/TurboCode/turbocode-private/actions/workflows/turbocode-release.yml',
      )
    } else {
      log('🎉 TurboCode release workflow triggered!')
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err)
    log(`⚠️  Failed to trigger workflow automatically: ${message}`)
    log(
      'You may need to trigger it manually at: https://github.com/TurboCode/turbocode-private/actions/workflows/turbocode-release.yml',
    )
  }
}

async function main() {
  log('🚀 Initiating TurboCode release...')
  log(`Date: ${formatTimestamp()}`)

  checkGitHubToken()
  log('✅ Using local TURBOCODE_GITHUB_TOKEN')

  log(`Version bump type: ${versionType}`)
  if (checkoutRef) {
    log(`Building from ref: ${checkoutRef}`)
  }

  await triggerWorkflow(versionType, checkoutRef)

  log('')
  log(
    'Monitor progress at: https://github.com/TurboCode/turbocode-private/actions/workflows/turbocode-release.yml',
  )
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err)
  error(`Release failed: ${message}`)
})
