import type { TurboCodeToolHandlerFunction } from '../handler-function-type'
import type {
  TurboCodeToolCall,
  TurboCodeToolOutput,
} from '@turbocode/common/tools/list'

export const handleRenderUI = (async ({
  previousToolCallFinished,
}: {
  previousToolCallFinished: Promise<unknown>
  toolCall: TurboCodeToolCall<'render_ui'>
}): Promise<{ output: TurboCodeToolOutput<'render_ui'> }> => {
  await previousToolCallFinished
  return { output: [{ type: 'json', value: { message: 'UI rendered.' } }] }
}) satisfies TurboCodeToolHandlerFunction<'render_ui'>
