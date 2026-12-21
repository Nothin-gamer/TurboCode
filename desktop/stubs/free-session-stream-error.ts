/**
 * Hosted free-session gates do not exist for a desktop run with the user's own
 * provider, so a provider stream error is never classified as a session gate.
 */
export function isExpectedFreeSessionStreamError(_error: unknown): boolean {
  return false
}
