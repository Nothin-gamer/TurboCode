import { describe, expect, test } from 'bun:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { initializeThemeStore } from '../../../hooks/use-theme'
import { chatThemes } from '../../../utils/theme-system'
import {
  getReadToolOutputParts,
  ReadToolOutputComponent,
} from '../read-tool-output'
import { getToolComponent, renderToolComponent } from '../registry'

import type { ToolBlock } from '../types'

initializeThemeStore()

const renderOptions = {
  availableWidth: 80,
  indentationOffset: 0,
  labelWidth: 0,
}

const createToolBlock = (
  input: unknown,
  output?: string,
): ToolBlock & { toolName: 'read_tool_output' } => ({
  type: 'tool',
  toolName: 'read_tool_output',
  toolCallId: 'read-tool-output-test',
  input,
  output,
})

describe('ReadToolOutputComponent', () => {
  test('is registered for read_tool_output tool calls', () => {
    expect(getToolComponent('read_tool_output')).toBe(ReadToolOutputComponent)
  })

  test('describes the cut result, field and offset', () => {
    expect(
      getReadToolOutputParts({
        id: 'mJ_SRiamK-U',
        field: 'stdout',
        offset: 6169,
      }),
    ).toEqual({
      name: 'Read Output',
      description: 'mJ_SRiamK-U stdout @6169',
    })
  })

  test('omits a missing field and a zero offset', () => {
    expect(getReadToolOutputParts({ id: 'call-1' })).toEqual({
      name: 'Read Output',
      description: 'call-1',
    })
    expect(getReadToolOutputParts({ id: 'call-1', offset: 0 })).toEqual({
      name: 'Read Output',
      description: 'call-1',
    })
  })

  test('marks a result that reports an error', () => {
    expect(
      getReadToolOutputParts(
        { id: 'missing-id', field: 'stdout' },
        'error: No stored output for id missing-id.',
      ),
    ).toEqual({
      name: 'Read Output',
      description: 'missing-id stdout (error)',
    })
  })

  test('renders the call as one line', () => {
    const result = renderToolComponent(
      createToolBlock(
        { id: 'call-1', field: 'stdout', offset: 250 },
        'id: call-1\nfield: stdout\ntext: |-\n  hello',
      ),
      chatThemes.dark,
      renderOptions,
    )

    expect(result).toBeDefined()
    const markup = renderToStaticMarkup(<>{result?.content}</>)
    expect(markup).toContain('Read Output')
    expect(markup).toContain('call-1 stdout @250')
  })
})
