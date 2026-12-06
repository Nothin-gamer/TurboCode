import type { TurboCodeToolHandlerFunction } from '../handler-function-type'
import type {
  TurboCodeToolCall,
  TurboCodeToolOutput,
} from '@turbocode/common/tools/list'
import type { AgentState } from '@turbocode/common/types/session-state'

export const handleSetMessages = (async (params: {
  previousToolCallFinished: Promise<void>
  toolCall: TurboCodeToolCall<'set_messages'>

  agentState: AgentState
}): Promise<{ output: TurboCodeToolOutput<'set_messages'> }> => {
  const { previousToolCallFinished, toolCall, agentState } = params

  await previousToolCallFinished
  agentState.messageHistory = toolCall.input.messages
  agentState.contextTokenBaseline = undefined
  return { output: [{ type: 'json', value: { message: 'Messages set.' } }] }
}) satisfies TurboCodeToolHandlerFunction<'set_messages'>
