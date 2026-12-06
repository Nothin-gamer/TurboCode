/**
 * Public configuration the shared runtime validates when it loads.
 *
 * These values are required by a schema written for the hosted product, whose
 * settings this app does not use: no telemetry is sent and no payments are
 * taken on a direct run, and the runtime swaps both paths out when a run uses
 * the user's own provider. They only have to be present and well-formed.
 *
 * This module is imported first by the host so the values exist before the
 * runtime is evaluated, and it never overwrites anything already set.
 */

const defaults: Record<string, string> = {
  NEXT_PUBLIC_CB_ENVIRONMENT: 'prod',
  NEXT_PUBLIC_TURBOCODE_APP_URL: 'https://turbocode.com',
  NEXT_PUBLIC_SUPPORT_EMAIL: 'support@turbocode.com',
  NEXT_PUBLIC_POSTHOG_API_KEY: 'disabled',
  NEXT_PUBLIC_POSTHOG_HOST_URL: 'https://turbocode.com',
  NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: 'disabled',
  NEXT_PUBLIC_STRIPE_CUSTOMER_PORTAL: 'https://turbocode.com',
  NEXT_PUBLIC_WEB_PORT: '3000',
}

for (const [key, value] of Object.entries(defaults)) {
  if (!process.env[key]) process.env[key] = value
}
