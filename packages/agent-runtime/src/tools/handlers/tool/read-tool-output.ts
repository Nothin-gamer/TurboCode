import { jsonToolResult } from '@turbocode/common/util/messages'

import { readToolOutput } from '../../../util/tool-output-cap'

import type { TurboCodeToolHandlerFunction } from '../handler-function-type'
import type {
  TurboCodeToolCall,
  TurboCodeToolOutput,
} from '@turbocode/common/tools/list'
import type { AgentState } from '@turbocode/common/types/session-state'

export const handleReadToolOutput = (async (params: {
  previousToolCallFinished: Promise<void>
  toolCall: TurboCodeToolCall<'read_tool_output'>
  agentState: AgentState
}): Promise<{ output: TurboCodeToolOutput<'read_tool_output'> }> => {
  const { previousToolCallFinished, toolCall, agentState } = params
  await previousToolCallFinished
  return { output: jsonToolResult(readToolOutput(agentState, toolCall.input)) }
}) satisfies TurboCodeToolHandlerFunction<'read_tool_output'>
