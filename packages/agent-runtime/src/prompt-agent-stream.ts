import type { AgentTemplate } from './templates/types'
import type { TrackEventFn } from '@turbocode/common/types/contracts/analytics'
import type { SendActionFn } from '@turbocode/common/types/contracts/client'
import type {
  CacheDebugUsageData,
  ModelUsageData,
  PromptAiSdkStreamFn,
} from '@turbocode/common/types/contracts/llm'
import type { Logger } from '@turbocode/common/types/contracts/logger'
import type { ParamsOf } from '@turbocode/common/types/function-params'
import type { Message } from '@turbocode/common/types/messages/turbocode-message'
import type { OpenRouterProviderOptions } from '@turbocode/common/types/agent-template'
import type { ToolSet } from 'ai'

export const getAgentStreamFromTemplate = (params: {
  agentId?: string
  apiKey: string
  clientSessionId: string
  costMode?: string
  extraTurboCodeMetadata?: Record<string, string>
  fingerprintId: string
  includeCacheControl?: boolean
  localAgentTemplates: Record<string, AgentTemplate>
  logger: Logger
  messages: Message[]
  runId: string
  signal: AbortSignal
  template: AgentTemplate
  tools: ToolSet
  toolChoice?: 'required'
  maxOutputTokens?: number
  userId: string | undefined
  userInputId: string
  cacheDebugCorrelation?: string
  onCacheDebugProviderRequestBuilt?: (params: {
    provider: string
    rawBody: unknown
    normalizedBody?: unknown
  }) => void
  onCacheDebugUsageReceived?: (usage: CacheDebugUsageData) => void
  onUsageReceived?: (usage: ModelUsageData) => void
  onUsageIncomplete?: () => void
  onFinishReason?: (finishReason: string) => void

  onCostCalculated?: (credits: number) => Promise<void>
  promptAiSdkStream: PromptAiSdkStreamFn
  sendAction: SendActionFn
  trackEvent: TrackEventFn
}): ReturnType<PromptAiSdkStreamFn> => {
  const {
    agentId,
    apiKey,
    clientSessionId,
    costMode,
    extraTurboCodeMetadata,
    fingerprintId,
    includeCacheControl,
    localAgentTemplates,
    logger,
    messages,
    runId,
    template,
    tools,
    userId,
    userInputId,
    cacheDebugCorrelation,
    onCacheDebugProviderRequestBuilt,
    onCacheDebugUsageReceived,
    onUsageReceived,
    onUsageIncomplete,
    onFinishReason,

    sendAction,
    onCostCalculated,
    promptAiSdkStream,
    trackEvent,
  } = params

  if (!template) {
    throw new Error('Agent template is null/undefined')
  }

  const { model } = template

  const aiSdkStreamParams: ParamsOf<PromptAiSdkStreamFn> = {
    agentId,
    apiKey,
    clientSessionId,
    costMode,
    extraTurboCodeMetadata,
    fingerprintId,
    includeCacheControl,
    logger,
    localAgentTemplates,
    // The agent's own cap is a ceiling a caller can lower, never raise.
    maxOutputTokens:
      params.maxOutputTokens !== undefined &&
      template.maxOutputTokens !== undefined
        ? Math.min(params.maxOutputTokens, template.maxOutputTokens)
        : (params.maxOutputTokens ?? template.maxOutputTokens),
    toolChoice: params.toolChoice,
    maxRetries: 3,
    messages,
    model,
    runId,
    signal: params.signal,
    spawnableAgents: template.spawnableAgents,
    tools,
    userId,
    userInputId,
    cacheDebugCorrelation,
    onCacheDebugProviderRequestBuilt,
    onCacheDebugUsageReceived,
    onUsageReceived,
    onUsageIncomplete,
    onFinishReason,

    onCostCalculated,
    sendAction,
    trackEvent,
  }

  if (!aiSdkStreamParams.providerOptions) {
    aiSdkStreamParams.providerOptions = {}
  }
  for (const provider of ['openrouter', 'turbocode'] as const) {
    if (!aiSdkStreamParams.providerOptions[provider]) {
      aiSdkStreamParams.providerOptions[provider] = {}
    }
    ;(
      aiSdkStreamParams.providerOptions[provider] as OpenRouterProviderOptions
    ).reasoning = template.reasoningOptions
  }

  // Pass agent's provider routing options to SDK
  aiSdkStreamParams.agentProviderOptions = template.providerOptions

  return promptAiSdkStream(aiSdkStreamParams)
}
