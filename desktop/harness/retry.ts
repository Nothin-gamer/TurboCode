import {
  containsTransientNetworkPhrase,
  extractApiErrorDetails,
  isAbortError,
  isTransientNetworkError,
} from '../../common/src/util/error'
import { getErrorStatusCode } from '../../sdk/src/error-utils'

/** Wait before each automatic retry. Two retries, both short. */
export const AUTO_RETRY_DELAYS_MS = [1000, 3000] as const

const RETRYABLE_STATUS_CODES = new Set([408, 429, 500, 502, 503, 504])

const FINAL_FAILURE =
  /\b(400|401|402|403|404|409|422)\b|abort|cancel|stopped by the user|unauthori[sz]ed|invalid api key|incorrect api key|rejected the key|forbidden|not allowed to use|model not found|does not exist|unknown model|no such model|context (?:length|window)|too many tokens|maximum context|token limit|payment|credits|subscription|bad request|invalid request/i

const RETRYABLE_FAILURE =
  /\b(408|429|500|502|503|504)\b|rate limit|too many requests|temporarily unavailable|service unavailable|bad gateway|gateway timeout|internal server error|overloaded|server error|connection (?:was )?(?:closed|reset|refused)|connection-level|econnreset|econnrefused|etimedout|fetch failed|network error|socket hang up|timed out|timeout|terminated/i

export type RetryFailure = {
  message: string
  statusCode?: number
  error?: unknown
}

/**
 * True for failures that a later identical request can reasonably fix: rate
 * limits, server errors and short network drops. Auth, model, context and
 * request errors are final.
 */
export function isRetryableProviderFailure(failure: RetryFailure): boolean {
  if (failure.error && isAbortError(failure.error)) return false

  const details = failure.error ? extractApiErrorDetails(failure.error) : undefined
  const statusCode =
    failure.statusCode ??
    details?.statusCode ??
    (failure.error ? getErrorStatusCode(failure.error) : undefined)
  if (statusCode !== undefined) return RETRYABLE_STATUS_CODES.has(statusCode)

  if (failure.error && isTransientNetworkError(failure.error)) return true

  const rawMessage =
    failure.message ||
    details?.message ||
    (failure.error instanceof Error
      ? failure.error.message
      : typeof failure.error === 'string'
        ? failure.error
        : '')
  const message = String(rawMessage ?? '').trim()
  if (!message) return false
  if (containsTransientNetworkPhrase(message)) return true
  if (FINAL_FAILURE.test(message)) return false
  return RETRYABLE_FAILURE.test(message)
}

/** Wait for the backoff, or end early when the user stops the turn. */
export function waitForRetry(ms: number, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false)
  if (ms <= 0) return Promise.resolve(true)
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve(true)
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      resolve(false)
    }
    signal.addEventListener('abort', onAbort, { once: true })
  })
}
