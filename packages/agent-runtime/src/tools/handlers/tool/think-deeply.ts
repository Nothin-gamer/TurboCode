import type { TurboCodeToolHandlerFunction } from '../handler-function-type'
import type {
  TurboCodeToolCall,
  TurboCodeToolOutput,
} from '@turbocode/common/tools/list'
import type { Logger } from '@turbocode/common/types/contracts/logger'

export const handleThinkDeeply = (async (params: {
  previousToolCallFinished: Promise<any>
  toolCall: TurboCodeToolCall<'think_deeply'>
  logger: Logger
}): Promise<{ output: TurboCodeToolOutput<'think_deeply'> }> => {
  const { previousToolCallFinished, toolCall, logger } = params
  const { thought } = toolCall.input

  logger.debug(
    {
      thought,
    },
    'Thought deeply',
  )

  await previousToolCallFinished
  return { output: [{ type: 'json', value: { message: 'Thought logged.' } }] }
}) satisfies TurboCodeToolHandlerFunction<'think_deeply'>
