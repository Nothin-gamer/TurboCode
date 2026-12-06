import type { TurboCodeToolHandlerFunction } from '../handler-function-type'
import type {
  ClientToolCall,
  TurboCodeToolCall,
  TurboCodeToolOutput,
} from '@turbocode/common/tools/list'

export const handleCodeSearch = (async (params: {
  previousToolCallFinished: Promise<void>
  toolCall: TurboCodeToolCall<'code_search'>
  requestClientToolCall: (
    toolCall: ClientToolCall<'code_search'>,
  ) => Promise<TurboCodeToolOutput<'code_search'>>
}): Promise<{
  output: TurboCodeToolOutput<'code_search'>
}> => {
  const { previousToolCallFinished, toolCall, requestClientToolCall } = params

  await previousToolCallFinished
  return { output: await requestClientToolCall(toolCall) }
}) satisfies TurboCodeToolHandlerFunction<'code_search'>
