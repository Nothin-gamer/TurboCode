import type { TurboCodeToolHandlerFunction } from '../handler-function-type'
import type {
  TurboCodeToolCall,
  TurboCodeToolOutput,
} from '@turbocode/common/tools/list'

export const handleCloudPlanReady = (async (params: {
  previousToolCallFinished: Promise<unknown>
  toolCall: TurboCodeToolCall<'cloud_plan_ready'>
}): Promise<{ output: TurboCodeToolOutput<'cloud_plan_ready'> }> => {
  await params.previousToolCallFinished
  return {
    output: [
      {
        type: 'json',
        value: { message: 'The project plan is ready for approval.' },
      },
    ],
  }
}) satisfies TurboCodeToolHandlerFunction<'cloud_plan_ready'>
