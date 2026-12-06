// AI training disclosure and sign-up agreement added to both documents.
const POLICY_EFFECTIVE_DATE = 'December 26, 2026'

export const TURBOCODE_POLICY_METADATA = {
  version: '2026-12-26',
  effectiveDate: POLICY_EFFECTIVE_DATE,
  lastUpdated: 'November 25, 2026',
  privacyPolicyLastUpdated: 'November 25, 2026',
} as const

export const TURBOCODE_PRIVACY_POLICY_URL = 'https://turbocode.com/privacy-policy'

export const TURBOCODE_AI_TRAINING_NOTICE = 'May use data for AI training'

export type TurboCodeModelDataUse = 'service' | 'training'

/**
 * Canonical short-form public copy derived from the Privacy Policy.
 * Product surfaces should import these answers instead of restating data-use
 * promises. Static Markdown/MDX copies are protected by the drift test in
 * `turbocode-public-data-use-copy.test.ts`.
 */
export const TURBOCODE_PUBLIC_DATA_USE_COPY = {
  collectionQuestion: 'Does TurboCode collect my data?',
  collectionAnswer:
    'TurboCode collects prompts, messages, code, files, repository data, and agent traces when you use features that need them. Depending on the model or feature, AI model providers may also process that data. See the Privacy Policy for the uses and limits that apply.',
  trainingQuestion: 'Is my data used to train AI?',
  trainingAnswer:
    'Some models and features collect limited data for advertising, AI training, and sharing or selling with third parties.',
  storageQuestion: 'How is my data used and stored?',
  storageAnswer: `TurboCode uses your messages, agent traces, and files to run the service and respond to your requests. We may analyze this data, and how you use the app, to personalize ads and train ad models. We do not give separately uploaded files, project files, or connected repositories to advertising providers. Restricted partners may evaluate repositories you connect to TurboCode Cloud, but cannot otherwise use, broadly share, or train on them. See the Privacy Policy for details.`,
  localFilesQuestion: 'Does TurboCode read files outside my project?',
  localFilesAnswer:
    'No, with a few exceptions, such as files an agent reads in the conversation, files you share, and settings like your agent instructions and skills. See the Privacy Policy for details.',
  compactTrainingSummary:
    'Some models and features collect your data for AI training, and TurboCode may share or sell it to third parties.',
  compactPrivacySummary: `Messages, agent traces, files, and app usage may be analyzed to personalize ads and train ad models. Separately uploaded files, project files, and connected repositories are not provided to advertising providers. Restricted partners may evaluate connected Cloud repositories, but cannot otherwise use, broadly share, or train on them. Some models and features also collect your data for AI training, and TurboCode may share or sell it to third parties.`,
  localExecutionSummary:
    'TurboCode edits files locally but sends relevant prompts, code, files, and repository context to its servers and model providers. See the Privacy Policy for details.',
  compactLocalExecutionSummary:
    'Edits run locally, but relevant prompts, code, files, and repository context are sent to TurboCode and model providers.',
} as const

export const TURBOCODE_DATA_USE_GENERATED_MARKDOWN_BLOCK = {
  start: '<!-- BEGIN GENERATED TURBOCODE DATA USE -->',
  end: '<!-- END GENERATED TURBOCODE DATA USE -->',
} as const

export const TURBOCODE_DATA_USE_GENERATED_MDX_BLOCK = {
  start: '{/* BEGIN GENERATED TURBOCODE DATA USE */}',
  end: '{/* END GENERATED TURBOCODE DATA USE */}',
} as const

export function renderTurboCodeDataUseFaqMarkdown(): string {
  return `${TURBOCODE_DATA_USE_GENERATED_MARKDOWN_BLOCK.start}

**${TURBOCODE_PUBLIC_DATA_USE_COPY.trainingQuestion}** ${TURBOCODE_PUBLIC_DATA_USE_COPY.trainingAnswer}

**${TURBOCODE_PUBLIC_DATA_USE_COPY.storageQuestion}** ${TURBOCODE_PUBLIC_DATA_USE_COPY.storageAnswer}

**${TURBOCODE_PUBLIC_DATA_USE_COPY.localFilesQuestion}** ${TURBOCODE_PUBLIC_DATA_USE_COPY.localFilesAnswer}

See the [Privacy Policy](${TURBOCODE_PRIVACY_POLICY_URL}) for complete details.

${TURBOCODE_DATA_USE_GENERATED_MARKDOWN_BLOCK.end}`
}

export function renderTurboCodeDataUseFaqMdx(): string {
  return `${TURBOCODE_DATA_USE_GENERATED_MDX_BLOCK.start}

## ${TURBOCODE_PUBLIC_DATA_USE_COPY.storageQuestion}

${TURBOCODE_PUBLIC_DATA_USE_COPY.storageAnswer}

## ${TURBOCODE_PUBLIC_DATA_USE_COPY.trainingQuestion}

${TURBOCODE_PUBLIC_DATA_USE_COPY.trainingAnswer}

## ${TURBOCODE_PUBLIC_DATA_USE_COPY.localFilesQuestion}

${TURBOCODE_PUBLIC_DATA_USE_COPY.localFilesAnswer}

See the [Privacy Policy](${TURBOCODE_PRIVACY_POLICY_URL}) for complete details.

${TURBOCODE_DATA_USE_GENERATED_MDX_BLOCK.end}`
}
