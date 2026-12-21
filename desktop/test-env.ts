/**
 * Test-only placeholders for the shared runtime's public environment schema.
 *
 * The bundled desktop app replaces the schema module with fixed neutral values
 * (see `desktop/stubs/common-env.ts`). Tests import the source modules directly,
 * so they supply well-formed placeholders for the fields that schema requires.
 * No request is made to these values.
 */
const testDefaults: Record<string, string> = {
  NEXT_PUBLIC_CB_ENVIRONMENT: 'prod',
  NEXT_PUBLIC_TURBOCODE_APP_URL: 'http://127.0.0.1:9',
  NEXT_PUBLIC_SUPPORT_EMAIL: 'desktop@example.invalid',
  NEXT_PUBLIC_POSTHOG_API_KEY: 'disabled',
  NEXT_PUBLIC_POSTHOG_HOST_URL: 'http://127.0.0.1:9',
  NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: 'disabled',
  NEXT_PUBLIC_STRIPE_CUSTOMER_PORTAL: 'http://127.0.0.1:9',
  NEXT_PUBLIC_WEB_PORT: '3000',
}

for (const [key, value] of Object.entries(testDefaults)) {
  if (!process.env[key]) process.env[key] = value
}
