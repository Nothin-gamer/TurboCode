/**
 * No-op analytics for the desktop bundle.
 *
 * The desktop app sends no telemetry, so the product analytics client and its
 * dependency are not part of the bundle.
 */
type TrackEventFn = (params: {
  event: string
  userId: string
  properties?: Record<string, unknown>
  logger?: unknown
}) => void

export async function flushAnalytics(_logger?: unknown): Promise<void> {}

export function withDefaultProperties(
  trackEventFn: TrackEventFn,
  defaultProperties: Record<string, unknown>,
): TrackEventFn {
  return (params) => {
    trackEventFn({
      ...params,
      properties: { ...defaultProperties, ...params.properties },
    })
  }
}

export function trackEvent(_params: {
  event: string
  userId: string
  properties?: Record<string, unknown>
  logger?: unknown
}): void {}
