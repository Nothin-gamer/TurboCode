import {
  MAX_IMAGE_BASE64_SIZE,
  MAX_TOTAL_IMAGE_SIZE,
  isProviderSupportedImageMediaType,
} from '../../common/src/constants/images'
import type { MessageContent } from '../../sdk/src/index'

import type { RunImage } from './protocol'

/** The most images one prompt can carry. */
export const MAX_RUN_IMAGES = 10

const decodedBytes = (base64: string): number => {
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding)
}

const stripDataUrl = (value: string): string =>
  value.replace(/^data:[^;,]+;base64,/i, '')

/**
 * Checks images that came from the renderer before they reach the runtime.
 *
 * The shared runtime accepts image parts as base64 with one of the four media
 * types every vision provider decodes. Keeping the same limits here means a
 * bad attachment fails with a clear sentence instead of a provider error that
 * repeats on every later turn.
 */
export const normalizeRunImages = (raw: unknown): RunImage[] => {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw)) throw new Error('Attached images must be a list.')
  if (raw.length > MAX_RUN_IMAGES) {
    throw new Error(`A message can include at most ${MAX_RUN_IMAGES} images.`)
  }

  const images: RunImage[] = []
  let totalBytes = 0
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') {
      throw new Error('An attached image is not valid.')
    }
    const record = entry as Record<string, unknown>
    const mediaType =
      typeof record.mediaType === 'string'
        ? record.mediaType.trim().toLowerCase()
        : ''
    if (!isProviderSupportedImageMediaType(mediaType)) {
      throw new Error('Only PNG, JPEG, GIF and WebP images can be attached.')
    }
    const data =
      typeof record.data === 'string' ? stripDataUrl(record.data.trim()) : ''
    if (!data) throw new Error('An attached image is empty.')
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data)) {
      throw new Error('An attached image is not valid base64 data.')
    }
    if (data.length > MAX_IMAGE_BASE64_SIZE) {
      throw new Error(
        `Each image must be ${Math.round(MAX_IMAGE_BASE64_SIZE / 1024)} KB or smaller.`,
      )
    }
    totalBytes += decodedBytes(data)
    if (totalBytes > MAX_TOTAL_IMAGE_SIZE) {
      throw new Error(
        `Attached images can total at most ${Math.round(MAX_TOTAL_IMAGE_SIZE / (1024 * 1024))} MB.`,
      )
    }
    const name =
      typeof record.name === 'string' && record.name.trim()
        ? record.name.trim().slice(0, 120)
        : undefined
    images.push({ data, mediaType, ...(name ? { name } : {}) })
  }
  return images
}

/** The runtime's user message content parts for attached images. */
export const imageContentParts = (images: RunImage[]): MessageContent[] =>
  images.map((image) => ({
    type: 'image' as const,
    image: image.data,
    mediaType: image.mediaType,
  }))
