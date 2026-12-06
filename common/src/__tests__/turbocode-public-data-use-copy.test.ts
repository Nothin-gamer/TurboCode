import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import {
  TURBOCODE_AI_TRAINING_NOTICE,
  TURBOCODE_DATA_USE_GENERATED_MARKDOWN_BLOCK,
  TURBOCODE_DATA_USE_GENERATED_MDX_BLOCK,
  TURBOCODE_POLICY_METADATA,
  TURBOCODE_PUBLIC_DATA_USE_COPY,
  renderTurboCodeDataUseFaqMarkdown,
  renderTurboCodeDataUseFaqMdx,
} from '../constants/turbocode-data-use'

const REPO_ROOT = resolve(import.meta.dir, '../../..')

function readRepoFile(path: string): string {
  return readFileSync(resolve(REPO_ROOT, path), 'utf8')
}

function generatedBlock(
  source: string,
  markers: { start: string; end: string },
): string {
  const start = source.indexOf(markers.start)
  const end = source.indexOf(markers.end, start)

  expect(start).toBeGreaterThanOrEqual(0)
  expect(end).toBeGreaterThan(start)

  return source.slice(start, end + markers.end.length)
}

describe('public TurboCode data-use copy', () => {
  test('the legal metadata stays aligned', () => {
    expect(TURBOCODE_POLICY_METADATA).toEqual({
      version: '2026-12-26',
      effectiveDate: 'December 26, 2026',
      lastUpdated: 'November 25, 2026',
      privacyPolicyLastUpdated: 'November 25, 2026',
    })
    expect(TURBOCODE_AI_TRAINING_NOTICE).toBe('May use data for AI training')
    expect(TURBOCODE_PUBLIC_DATA_USE_COPY.storageAnswer).not.toContain(
      'Starting ',
    )
  })

  test.each([
    [
      'README.md',
      TURBOCODE_DATA_USE_GENERATED_MARKDOWN_BLOCK,
      renderTurboCodeDataUseFaqMarkdown(),
    ],
    [
      'turbocode/cli/release/README.md',
      TURBOCODE_DATA_USE_GENERATED_MARKDOWN_BLOCK,
      renderTurboCodeDataUseFaqMarkdown(),
    ],
    [
      'web/src/content/advanced/privacy.mdx',
      TURBOCODE_DATA_USE_GENERATED_MDX_BLOCK,
      renderTurboCodeDataUseFaqMdx(),
    ],
    [
      'web/src/content/help/faq.mdx',
      TURBOCODE_DATA_USE_GENERATED_MDX_BLOCK,
      renderTurboCodeDataUseFaqMdx(),
    ],
  ] as const)('%s matches canonical generated copy', (path, markers, copy) => {
    expect(generatedBlock(readRepoFile(path), markers)).toBe(copy)
  })

  test('landing-lab uses the canonical data-use FAQ', () => {
    expect(readRepoFile('landing-lab/src/components/sections/Faq.tsx'))
      .toContain(`    q: '${TURBOCODE_PUBLIC_DATA_USE_COPY.storageQuestion}',
    a: '${TURBOCODE_PUBLIC_DATA_USE_COPY.storageAnswer}',`)
  })
})
