/**
 * Shared SDK constants without the hosted app URL. Desktop runs never call a
 * TurboCode web endpoint, so the URL helper returns an empty value.
 */
export const IS_DEV = false
export const IS_TEST = false
export const IS_PROD = true
export const TURBOCODE_BINARY = 'turbocode'
export const WEBSITE_URL = ''

export function getWebsiteUrl(): string {
  return WEBSITE_URL
}
