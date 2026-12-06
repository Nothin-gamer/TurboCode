import type { TurboCodeToolHandlerFunction } from '../handler-function-type'
import type {
  ClientToolCall,
  TurboCodeToolCall,
  TurboCodeToolOutput,
} from '@turbocode/common/tools/list'

type ToolName = 'run_file_change_hooks'
export const handleRunFileChangeHooks = (async (params: {
  previousToolCallFinished: Promise<void>
  toolCall: TurboCodeToolCall<ToolName>
  requestClientToolCall: (
    toolCall: ClientToolCall<ToolName>,
  ) => Promise<TurboCodeToolOutput<ToolName>>
}): Promise<{ output: TurboCodeToolOutput<ToolName> }> => {
  const { previousToolCallFinished, toolCall, requestClientToolCall } = params

  await previousToolCallFinished
  return { output: await requestClientToolCall(toolCall) }
}) satisfies TurboCodeToolHandlerFunction<'run_file_change_hooks'>
