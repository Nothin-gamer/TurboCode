import { STATE_SNAPSHOT_INTERRUPTION_MESSAGE } from '../../sdk/src/run'

import type { RunState } from '../../sdk/src/run-state'

/**
 * Recognising a turn that a restart or crash interrupted.
 *
 * While a turn runs, the SDK saves snapshots through `onStateSnapshot`. Each
 * snapshot is a cancelled run state: its output and the last history message
 * both carry the interruption note. A process that exits mid-turn leaves the
 * newest snapshot on disk, so that shape is what an interrupted conversation
 * looks like after launch. Finished turns overwrite it and never match.
 */

const contentText = (content: unknown): string => {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .filter(
      (part): part is { type: string; text: string } =>
        !!part &&
        typeof part === 'object' &&
        (part as { type?: unknown }).type === 'text' &&
        typeof (part as { text?: unknown }).text === 'string',
    )
    .map((part) => part.text)
    .join('\n')
}

export function isInterruptedRunState(
  state: RunState | null | undefined,
): boolean {
  if (!state) return false

  const output = state.output as
    | { type?: unknown; message?: unknown }
    | undefined
  if (
    output?.type === 'error' &&
    output.message === STATE_SNAPSHOT_INTERRUPTION_MESSAGE
  ) {
    return true
  }

  // Older or partially written snapshots can be recognised from the note the
  // SDK appends as the final history message.
  const history = state.sessionState?.mainAgentState?.messageHistory
  if (!Array.isArray(history) || history.length === 0) return false
  const last = history[history.length - 1]
  if (!last || last.role !== 'user') return false
  const text = contentText(last.content).trim()
  return (
    text.startsWith('<system>') &&
    text.endsWith('</system>') &&
    text.includes(STATE_SNAPSHOT_INTERRUPTION_MESSAGE)
  )
}
