import { buildArray } from '@turbocode/common/util/array'
import { jsonToolResult } from '@turbocode/common/util/messages'

import type { TurboCodeToolHandlerFunction } from '../handler-function-type'
import type {
  TurboCodeToolCall,
  TurboCodeToolOutput,
} from '@turbocode/common/tools/list'
import type { Subgoal } from '@turbocode/common/types/session-state'

export const handleAddSubgoal = (async (params: {
  previousToolCallFinished: Promise<void>
  toolCall: TurboCodeToolCall<'add_subgoal'>

  agentContext: Record<string, Subgoal>
}): Promise<{
  output: TurboCodeToolOutput<'add_subgoal'>
}> => {
  const { previousToolCallFinished, toolCall, agentContext } = params

  agentContext[toolCall.input.id] = {
    objective: toolCall.input.objective,
    status: toolCall.input.status,
    plan: toolCall.input.plan,
    logs: buildArray([toolCall.input.log]),
  }

  await previousToolCallFinished
  return { output: jsonToolResult({ message: 'Successfully added subgoal' }) }
}) satisfies TurboCodeToolHandlerFunction<'add_subgoal'>
