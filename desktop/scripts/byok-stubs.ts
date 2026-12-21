import path from 'node:path'

import type { BunPlugin } from 'bun'

/**
 * Build-time replacements that keep hosted and account-only shared modules out
 * of the desktop bundle. The command-line client and the SDK keep the full
 * modules; only the desktop bundle swaps in `desktop/stubs/`.
 */

const here = import.meta.dir
const desktopRoot = path.resolve(here, '..')
const stub = (name: string) => path.join(desktopRoot, 'stubs', name)
const normalise = (value: string) => value.replace(/\\/g, '/')

export const byokOnlyPlugin: BunPlugin = {
  name: 'desktop-byok-only',
  setup(build) {
    build.onResolve({ filter: /.*/ }, (args) => {
      const spec = args.path
      const importer = normalise(args.importer)

      if (spec === '@turbocode/common/env') return { path: stub('common-env.ts') }
      if (spec === '@turbocode/common/analytics') return { path: stub('analytics.ts') }
      if (
        spec === '@turbocode/common/util/axiom-only-log' ||
        /(?:^|\/)common\/src\/util\/axiom-only-log$/.test(spec)
      ) {
        return { path: stub('axiom-only-log.ts') }
      }
      if (spec === '@turbocode/common/util/git-identity') {
        return { path: stub('git-identity.ts') }
      }
      if (spec === '@turbocode/common/constants/free-agents') {
        return { path: stub('free-agents.ts') }
      }
      if (spec === '@turbocode/common/constants/turbocode-models') {
        return { path: stub('turbocode-models.ts') }
      }
      if (spec === '@turbocode/common/constants/turbocode-errors') {
        return { path: stub('turbocode-errors.ts') }
      }
      if (spec === '@turbocode/common/types/turbocode-session') {
        return { path: stub('turbocode-session.ts') }
      }
      if (/turbocode-web-api$/.test(spec)) {
        return { path: stub('web-api.ts') }
      }

      if (importer.includes('/common/src/setup-import/formats')) {
        if (spec === '../desktop-cloud/project-settings') {
          return { path: stub('setup-import-project-settings.ts') }
        }
        if (spec === '../desktop-cloud/hooks-host') {
          return { path: stub('setup-import-hooks-host.ts') }
        }
      }

      if (importer.includes('/sdk/src/')) {
        if (spec === './chatgpt' || spec === '../chatgpt') {
          return { path: stub('chatgpt.ts') }
        }
        if (spec === './chatgpt-responses') {
          return { path: stub('chatgpt-responses.ts') }
        }
        if (spec === './impl/database' || spec === './database') {
          return { path: stub('database.ts') }
        }
        if (spec === './project-profile') {
          return { path: stub('project-profile.ts') }
        }
        if (spec === './credentials') {
          return { path: stub('credentials.ts') }
        }
        if (spec === './env' || spec === '../env') {
          return { path: stub('sdk-env.ts') }
        }
        if (spec === './constants' || spec === '../constants') {
          return { path: stub('sdk-constants.ts') }
        }
        if (spec === './free-session-stream-error') {
          return { path: stub('free-session-stream-error.ts') }
        }
      }

      return undefined
    })
  },
}

/** Module markers and package names that must not appear in the main bundle. */
export const forbiddenBundleMarkers = [
  '../sdk/src/impl/database.ts',
  '../sdk/src/chatgpt.ts',
  '../sdk/src/impl/chatgpt-responses.ts',
  '../sdk/src/impl/free-session-stream-error.ts',
  '../sdk/src/project-profile.ts',
  '../sdk/src/credentials.ts',
  '../sdk/src/env.ts',
  '../sdk/src/constants.ts',
  '../common/src/env-schema.ts',
  '../common/src/env.ts',
  '../common/src/analytics.ts',
  '../common/src/analytics-core.ts',
  '../common/src/util/axiom-only-log.ts',
  '../common/src/util/git-identity.ts',
  '../common/src/desktop-cloud/',
  '../common/src/ads/',
  '../common/src/constants/free-agents.ts',
  '../common/src/constants/turbocode-models.ts',
  '../common/src/constants/turbocode-errors.ts',
  'turbocode-web-api.ts',
  'posthog-node',
  'auth.openai.com',
] as const

export function assertCleanBundle(bundle: string): void {
  for (const marker of forbiddenBundleMarkers) {
    const present = marker.includes('.') && marker.includes('/')
      ? bundle.includes(`// ${marker}`)
      : bundle.includes(marker)
    if (present) {
      throw new Error(`Desktop bundle still includes hosted code (${marker}).`)
    }
  }
}
