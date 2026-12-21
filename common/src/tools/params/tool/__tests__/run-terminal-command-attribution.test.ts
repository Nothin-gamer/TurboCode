import { describe, expect, test } from 'bun:test'

import {
  buildGitCommitGuidePrompt,
  gitCommitGuidePrompt,
  runTerminalCommandNoAttributionDescription,
  runTerminalCommandParams,
} from '../run-terminal-command'

/**
 * Every spelling of the trailer that has ever shipped in this description.
 *
 * Asserted as a LIST rather than as one string because the guidance carries it
 * twice, in two different orders (`Generated with TurboCode 🤖` in the footer
 * block, `🤖 Generated with TurboCode` in the HEREDOC), and a suppression that
 * removed only one of them would still put a co-author line in a stranger's
 * repository.
 */
const ATTRIBUTION_MARKERS = [
  'Co-Authored-By',
  'noreply@turbocode.com',
  'Generated with TurboCode',
  '🤖',
]

describe('run_terminal_command commit attribution', () => {
  test('the default still teaches the trailer, in both spellings', () => {
    for (const marker of ATTRIBUTION_MARKERS) {
      expect(gitCommitGuidePrompt).toContain(marker)
      expect(runTerminalCommandParams.description).toContain(marker)
    }
    // The description is what actually reaches the model; the guide alone is
    // not enough, because the description also ships a worked `git commit`
    // example. Both halves must carry it, or the default has changed.
    expect(
      runTerminalCommandParams.description.split('Co-Authored-By').length - 1,
    ).toBeGreaterThanOrEqual(2)
  })

  test('the suppressed variant never MODELS the trailer', () => {
    // `Co-Authored-By` and `Generated with` still appear in the suppressed
    // variant, and that is deliberate: the prohibition names the exact strings
    // it forbids, which is stronger than "no trailer" and is why it is asserted
    // rather than banned. What must be gone is every place the trailer is
    // MODELLED -- the footer step and the worked example -- so the check is
    // "no marker survives once the prohibition sentence is removed", not "the
    // words never occur".
    const prohibition =
      /Do NOT add any trailer[^\n]*\n/g
    for (const text of [
      buildGitCommitGuidePrompt({ attribution: false }),
      runTerminalCommandNoAttributionDescription,
    ]) {
      expect(text).toMatch(prohibition)
      const withoutProhibition = text.replace(prohibition, '')
      for (const marker of ATTRIBUTION_MARKERS) {
        expect(withoutProhibition).not.toContain(marker)
      }
      // The address and the emoji are never needed to state the rule, so they
      // must be absent outright.
      expect(text).not.toContain('noreply@turbocode.com')
      expect(text).not.toContain('🤖')
    }
  })

  test('suppression removes the trailer from the commit guidance', () => {
    expect(runTerminalCommandParams.description).toContain('noreply@turbocode.com')
    expect(runTerminalCommandParams.description).toContain('🤖')
    const suppressed = runTerminalCommandNoAttributionDescription
    expect(suppressed).not.toContain('noreply@turbocode.com')
    expect(suppressed).not.toContain('🤖')
    expect(suppressed).toContain('Do NOT add any trailer')
  })

  test('suppression changes ONLY the commit guidance', () => {
    // Everything a normal run relies on is still there: the two variants differ
    // in the step-4 block and the second example and nowhere else.
    const commitHeading = '### Using git to commit changes'
    const executionGuidance = runTerminalCommandParams.description.split(
      commitHeading,
    )[0]
    expect(executionGuidance.trim().length).toBeGreaterThan(0)
    expect(
      runTerminalCommandNoAttributionDescription.split(commitHeading)[0],
    ).toBe(executionGuidance)
    for (const shared of [
      '- The user\'s request lets you do the normal steps for it: run scripts, install packages, build, test, start servers. Do not ask again for these.',
      '- Ask first before you push, deploy, publish, change production data, delete data you did not make, or change system settings.',
      '- If a tool refuses an action, do not try to go around it.',
      commitHeading,
      'Change git configuration only when the task requires it; prefer repository-local settings.',
      'Do not create an empty commit if there are no changes.',
    ]) {
      expect(runTerminalCommandParams.description).toContain(shared)
      expect(runTerminalCommandNoAttributionDescription).toContain(shared)
    }
  })

  test('buildGitCommitGuidePrompt(true) is the shipped default', () => {
    expect(buildGitCommitGuidePrompt({ attribution: true })).toBe(
      gitCommitGuidePrompt,
    )
  })
})

/**
 * A user asked in #⚠️-help on 2026-10-14 how to stop the trailer, and the
 * answer was "you cannot": the default description modelled it three times,
 * and the file's own comment says a prose instruction in the run's prompt
 * loses to a worked example in the description. The default still adds the
 * footer unasked; it just no longer overrides someone who declines it.
 */
describe('an explicit request for no attribution can win', () => {
  const texts = () => [
    gitCommitGuidePrompt,
    runTerminalCommandParams.description,
    buildGitCommitGuidePrompt({ attribution: true }),
  ]

  test('the exception is stated where the footer is taught', () => {
    for (const text of texts()) {
      expect(text).toContain('Unless this repository or this user has asked')
      // Named surfaces, so "the user said so" is not the only way in: an
      // instruction file the agent already read counts.
      for (const surface of ['AGENTS.md', 'CLAUDE.md', 'knowledge file'])
        expect(text).toContain(surface)
    }
  })

  test('the exception is repeated beside the worked example', () => {
    // The whole point. The example is the strongest thing in the description,
    // so the carve-out has to reach it, not only the prose above it.
    for (const text of texts()) {
      const afterExample = text.slice(text.lastIndexOf('EOF'))
      expect(afterExample).toContain('attribution has been declined')
    }
  })

  test('the suppressed variant is untouched by it', () => {
    // It forbids the trailer outright; it must not acquire a conditional.
    const plain = buildGitCommitGuidePrompt({ attribution: false })
    expect(plain).toContain('Do NOT add any trailer')
    expect(plain).not.toContain('Unless this repository or this user has asked')
    expect(runTerminalCommandNoAttributionDescription).not.toContain(
      'Unless this repository or this user has asked',
    )
  })
})
