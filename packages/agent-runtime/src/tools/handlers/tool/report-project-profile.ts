import type { TurboCodeToolHandlerFunction } from '../handler-function-type'
import type {
  TurboCodeToolCall,
  TurboCodeToolOutput,
} from '@turbocode/common/tools/list'

export const handleReportProjectProfile = (async (params: {
  previousToolCallFinished: Promise<any>
  toolCall: TurboCodeToolCall<'report_project_profile'>
}): Promise<{ output: TurboCodeToolOutput<'report_project_profile'> }> => {
  await params.previousToolCallFinished
  return {
    output: [
      {
        type: 'json',
        value: {
          message:
            'Not requested. Do not call this tool unless explicitly asked.',
        },
      },
    ],
  }
}) satisfies TurboCodeToolHandlerFunction<'report_project_profile'>
