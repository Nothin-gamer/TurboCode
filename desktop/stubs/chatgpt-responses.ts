/**
 * The ChatGPT Responses endpoint belongs to the account sign-in path, which the
 * desktop app does not include. Any call fails with a plain message.
 */
const unavailable = (): never => {
  throw new Error('ChatGPT plan sign-in is not available in this app. Add a provider key instead.')
}

export function chatGptResponsesBody(_body: unknown): never {
  unavailable()
}

export function chatCompletionsStream(_body: unknown): never {
  unavailable()
}

export async function chatCompletionsJson(_body: unknown): Promise<never> {
  unavailable()
}
