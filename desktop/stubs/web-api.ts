/**
 * Hosted service tools are not available to a desktop run.
 *
 * The desktop app talks only to the provider the user configured. These tools
 * fail closed with the same typed error the runtime uses for a direct run, and
 * no hosted endpoint code is bundled.
 */
export class HostedServiceUnavailableError extends Error {
  override name = 'HostedServiceUnavailableError'
}

const unavailable = (): never => {
  throw new HostedServiceUnavailableError('Hosted service tools are unavailable in this app.')
}

export async function callWebSearchAPI(_params: unknown): Promise<never> {
  unavailable()
}

export async function callGenerateImageAPI(_params: unknown): Promise<never> {
  unavailable()
}

export async function callWebFetchAPI(_params: unknown): Promise<never> {
  unavailable()
}

export async function callDocsSearchAPI(_params: unknown): Promise<never> {
  unavailable()
}

export async function callGravityIndexAPI(_params: unknown): Promise<never> {
  unavailable()
}
