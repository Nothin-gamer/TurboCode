/**
 * ChatGPT plan sign-in is account-gated and is not offered by the desktop app.
 * The shared provider code keeps its type checks and constants, but every
 * sign-in or token operation fails with a plain message.
 */
export const CHATGPT_BYOK_PROVIDER = 'chatgpt' as const
export const CHATGPT_CODEX_BASE_URL = 'https://chatgpt.invalid/backend-api/codex'
export const CHATGPT_CODEX_RESPONSES_URL = `${CHATGPT_CODEX_BASE_URL}/responses`
export const CHATGPT_ORIGINATOR = 'turbocode'
export const CHATGPT_CONTEXT_WINDOW = 272_000
export const CHATGPT_MAX_OUTPUT_TOKENS = 32_000
export const CHATGPT_SIGN_IN_AGAIN =
  'ChatGPT plan sign-in is not available in this app. Add a provider key instead.'

export type ChatGptModelChoice = {
  model: string
  name: string
  contextWindow?: number
}

export const CHATGPT_DEFAULT_MODELS: readonly ChatGptModelChoice[] = []

export type ChatGptTokens = {
  accessToken: string
  refreshToken: string
  expiresAt: number
  accountId?: string
}

export class ChatGptAuthError extends Error {
  override name = 'ChatGptAuthError'
}

export function chatGptAccountId(_token: unknown): string | undefined {
  return undefined
}

export async function refreshChatGptTokens(
  _tokens: ChatGptTokens,
  _fetchImpl?: unknown,
): Promise<ChatGptTokens> {
  throw new ChatGptAuthError(CHATGPT_SIGN_IN_AGAIN)
}

export function needsChatGptRefresh(_tokens: ChatGptTokens): boolean {
  return false
}

export function serializeChatGptTokens(_tokens: ChatGptTokens): string {
  throw new ChatGptAuthError(CHATGPT_SIGN_IN_AGAIN)
}

export function parseChatGptTokens(_value: string | undefined): ChatGptTokens {
  throw new ChatGptAuthError(CHATGPT_SIGN_IN_AGAIN)
}
