import { SimpleToolCallItem } from './tool-call-item'
import { defineToolComponent } from './types'

import type { ToolRenderConfig } from './types'

const asTrimmedString = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : ''

export interface ReadToolOutputParts {
  name: string
  description: string
}

const resultHasError = (output?: string): boolean => {
  if (!output) return false
  const text = output.trimStart()
  if (text.startsWith('{') || text.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(text)
      const first = Array.isArray(parsed) ? parsed[0] : parsed
      const value =
        first && typeof first === 'object' && 'value' in first
          ? (first as { value?: unknown }).value
          : first
      if (value && typeof value === 'object' && 'error' in value) {
        return true
      }
    } catch {
      // Not JSON; check the plain result text below.
    }
  }
  return text.startsWith('error:')
}

/**
 * Splits a read_tool_output call into its label and the target it reads: the
 * cut result's id, then its field and starting offset.
 */
export const getReadToolOutputParts = (
  input: unknown,
  output?: string,
): ReadToolOutputParts => {
  const params =
    input && typeof input === 'object'
      ? (input as Record<string, unknown>)
      : undefined
  const id = asTrimmedString(params?.id)
  const field = asTrimmedString(params?.field)
  const rawOffset = params?.offset
  const offset =
    typeof rawOffset === 'number' && Number.isFinite(rawOffset) && rawOffset > 0
      ? Math.floor(rawOffset)
      : undefined

  const target = [id, field, offset === undefined ? '' : `@${offset}`]
    .filter(Boolean)
    .join(' ')

  return {
    name: 'Read Output',
    description: resultHasError(output)
      ? [target, '(error)'].filter(Boolean).join(' ')
      : target,
  }
}

/**
 * UI component for read_tool_output tool.
 * Displays the cut result's id, field and offset in a compact format.
 */
export const ReadToolOutputComponent = defineToolComponent({
  toolName: 'read_tool_output',

  render(toolBlock): ToolRenderConfig {
    const { name, description } = getReadToolOutputParts(
      toolBlock.input,
      toolBlock.output,
    )
    return {
      content: <SimpleToolCallItem name={name} description={description} />,
    }
  },
})
