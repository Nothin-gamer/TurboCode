import { jsonToolResult } from '@turbocode/common/util/messages'

import {
  hasFileEditTool,
  latestRecordedTodoListKey,
  todoListKey,
  writeTodosUnchangedMessage,
} from '../../../util/todo-loop'

import type { TurboCodeToolHandlerFunction } from '../handler-function-type'
import type {
  TurboCodeToolCall,
  TurboCodeToolOutput,
} from '@turbocode/common/tools/list'
import type { AgentState } from '@turbocode/common/types/session-state'
import type { AgentTemplate } from '@turbocode/common/types/agent-template'
import type { Logger } from '@turbocode/common/types/contracts/logger'

type ToolName = 'write_todos'
export const handleWriteTodos = (async (params: {
  previousToolCallFinished: Promise<void>
  toolCall: TurboCodeToolCall<ToolName>
  agentState?: AgentState
  agentTemplate?: AgentTemplate
  logger?: Logger
  runId?: string
  userId?: string
}): Promise<{ output: TurboCodeToolOutput<ToolName> }> => {
  const {
    previousToolCallFinished,
    toolCall,
    agentState,
    agentTemplate,
    logger,
    runId,
    userId,
  } = params

  await previousToolCallFinished

  // The history holds earlier steps only; a repeat within this same response
  // is left to the per-step streak detector in run-agent-step.
  const list = todoListKey(toolCall.input)
  if (
    list !== undefined &&
    agentState &&
    list === latestRecordedTodoListKey(agentState.messageHistory)
  ) {
    const toolNames = agentTemplate?.toolNames ?? []
    logger?.info(
      {
        metric: 'write_todos_unchanged',
        model: agentTemplate?.model,
        agentId: agentTemplate?.id,
        fileEditToolsOffered: hasFileEditTool(toolNames),
        todoCount: toolCall.input.todos.length,
        userId,
        runId,
      },
      'write_todos repeated the recorded list unchanged',
    )
    return {
      output: jsonToolResult({
        message: writeTodosUnchangedMessage(toolNames),
      }),
    }
  }

  return { output: jsonToolResult({ message: 'Todos written' }) }
}) satisfies TurboCodeToolHandlerFunction<ToolName>
