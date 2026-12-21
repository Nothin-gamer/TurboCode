/**
 * The shared provider response mapper keeps its two hosted spend-limit names.
 * Desktop runs talk to the configured provider and do not use the hosted
 * turn-spend breaker.
 */
export const TURBOCODE_TURN_SPEND_LIMIT_ERROR_CODE = 'turn_spend_limit'
export const TURBOCODE_TURN_SPEND_LIMIT_MESSAGE =
  'This turn reached its model usage limit. Send a new message to continue.'
