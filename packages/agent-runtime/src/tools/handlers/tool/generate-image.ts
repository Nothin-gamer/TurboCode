import { jsonToolResult } from '@turbocode/common/util/messages'

import { callGenerateImageAPI } from '../../../llm-api/turbocode-web-api'

import type { TurboCodeToolHandlerFunction } from '../handler-function-type'
import type {
  TurboCodeToolCall,
  TurboCodeToolOutput,
} from '@turbocode/common/tools/list'
import type { ClientEnv, CiEnv } from '@turbocode/common/types/contracts/env'
import type { Logger } from '@turbocode/common/types/contracts/logger'

/** Runs here, like web_search: the server returns a URL and the agent saves
 * it with its own terminal, so every surface (CLI, VM, device) works alike. */
export const handleGenerateImage = (async (params: {
  previousToolCallFinished: Promise<void>
  toolCall: TurboCodeToolCall<'generate_image'>
  logger: Logger
  apiKey: string
  fetch: typeof globalThis.fetch
  signal: AbortSignal
  clientEnv: ClientEnv
  ciEnv: CiEnv
}): Promise<{ output: TurboCodeToolOutput<'generate_image'> }> => {
  await params.previousToolCallFinished
  const result = await callGenerateImageAPI({
    prompt: params.toolCall.input.prompt,
    aspectRatio: params.toolCall.input.aspect_ratio,
    imageUrl: params.toolCall.input.image_url,
    signal: params.signal,
    fetch: params.fetch,
    logger: params.logger,
    apiKey: params.apiKey,
    env: { clientEnv: params.clientEnv, ciEnv: params.ciEnv },
  })
  return { output: jsonToolResult(result) }
}) satisfies TurboCodeToolHandlerFunction<'generate_image'>
