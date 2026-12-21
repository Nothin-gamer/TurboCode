/**
 * Hosted account services are not part of the desktop app.
 *
 * Desktop always runs with the user's own provider, so every hosted identity,
 * registry, run-ledger and step call is unreachable. Keeping these stubs makes
 * an accidental call fail loudly instead of reaching a network endpoint.
 */
const unavailable = (): never => {
  throw new Error('Account services are not available in this app. Use your own provider.')
}

export async function getUserInfoFromApiKey(_params: unknown): Promise<never> {
  unavailable()
}

export async function fetchAgentFromDatabase(_params: unknown): Promise<never> {
  unavailable()
}

export async function startAgentRun(_params: unknown): Promise<never> {
  unavailable()
}

export async function finishAgentRun(_params: unknown): Promise<never> {
  unavailable()
}

export async function addAgentStep(_params: unknown): Promise<never> {
  unavailable()
}
