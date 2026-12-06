/**
 * Provider failures arrive as transport strings: `fetch failed`,
 * `401 Unauthorized`, `ECONNREFUSED 127.0.0.1:11434`. Those say what broke but
 * not what to do about it. This module keeps the original message and adds a
 * plain description of the likely cause, so the transcript can show both.
 */

export type DescribedError = {
  /** What the user can act on. */
  summary: string
  /** The provider's or the transport's own words. */
  detail: string
}

const has = (message: string, ...needles: string[]) =>
  needles.some((needle) => message.toLowerCase().includes(needle))

export function describeError(error: unknown): DescribedError {
  const detail =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : 'The turn could not run.'
  const message = detail.trim()
  const lower = message.toLowerCase()

  if (has(message, '401', 'unauthorized', 'invalid api key', 'incorrect api key')) {
    return {
      summary: 'The provider rejected the key. Check the key on that connection, then send again.',
      detail: message,
    }
  }

  if (has(message, '403', 'forbidden', 'insufficient permissions')) {
    return {
      summary: 'The key is valid but not allowed to use this model or endpoint.',
      detail: message,
    }
  }

  if (has(message, '429', 'rate limit', 'too many requests', 'quota')) {
    return {
      summary: 'The endpoint is rate limiting this key. Wait a moment, or switch connection.',
      detail: message,
    }
  }

  if (has(message, 'model not found', 'does not exist', 'unknown model', 'no such model', '404')) {
    return {
      summary: 'The endpoint does not know that model id. Edit the connection and use an id it lists.',
      detail: message,
    }
  }

  if (
    has(message, 'context length', 'context window', 'too many tokens', 'maximum context', 'token limit')
  ) {
    return {
      summary:
        'This conversation no longer fits the context window. Start a new chat, or raise the limit on that connection if the model supports more.',
      detail: message,
    }
  }

  if (has(message, 'econnrefused', 'connection refused', 'fetch failed', 'socket hang up')) {
    return {
      summary:
        'Nothing answered at that address. Check that the local server is running and the base URL includes the right port and path.',
      detail: message,
    }
  }

  if (has(message, 'enotfound', 'getaddrinfo', 'dns')) {
    return {
      summary: 'That host name could not be resolved. Check the base URL for a typo.',
      detail: message,
    }
  }

  if (has(message, 'etimedout', 'timeout', 'timed out')) {
    return {
      summary: 'The endpoint stopped answering. Check the connection, then send again.',
      detail: message,
    }
  }

  if (has(message, 'aborted', 'stopped by the user')) {
    return { summary: 'Stopped.', detail: message }
  }

  // Nothing matched: show the original text rather than a guess.
  return { summary: message || 'The turn could not run.', detail: message }
}

/** A one-line message for surfaces that have room for one line only. */
export function describeErrorLine(error: unknown): string {
  const { summary, detail } = describeError(error)
  if (!detail || detail === summary) return summary
  return `${summary}\n${detail}`
}
