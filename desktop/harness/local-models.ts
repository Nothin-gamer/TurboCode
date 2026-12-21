/**
 * Quick, local-only scan for Ollama and LM Studio.
 *
 * Only fixed loopback URLs are contacted. Nothing here accepts a host name or
 * URL from the renderer, so the scan cannot become a probe of another machine.
 */

export type LocalModelServer = {
  kind: 'ollama' | 'lm-studio'
  name: string
  baseUrl: string
  reachable: boolean
  models: string[]
  detail?: string
}

type ProbeTarget = {
  kind: LocalModelServer['kind']
  name: string
  baseUrl: string
  modelsUrl: string
  fallbackUrl?: string
}

const TARGETS: readonly ProbeTarget[] = [
  {
    kind: 'ollama',
    name: 'Ollama',
    baseUrl: 'http://127.0.0.1:11434/v1',
    modelsUrl: 'http://127.0.0.1:11434/v1/models',
    fallbackUrl: 'http://127.0.0.1:11434/api/tags',
  },
  {
    kind: 'lm-studio',
    name: 'LM Studio',
    baseUrl: 'http://127.0.0.1:1234/v1',
    modelsUrl: 'http://127.0.0.1:1234/v1/models',
  },
]

const MAX_MODELS = 100
const DEFAULT_TIMEOUT_MS = 900

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

type ProbeResult = {
  ok: boolean
  status?: number
  body?: unknown
  detail?: string
}

const modelIdOf = (value: unknown): string | null => {
  if (typeof value === 'string') return value.trim() || null
  if (!value || typeof value !== 'object') return null
  const item = value as Record<string, unknown>
  for (const key of ['id', 'name', 'model']) {
    if (typeof item[key] === 'string' && item[key].trim()) return item[key].trim()
  }
  return null
}

const uniqueModels = (values: unknown[]): string[] => {
  const seen = new Set<string>()
  const models: string[] = []
  for (const value of values) {
    const id = modelIdOf(value)
    if (!id || seen.has(id)) continue
    seen.add(id)
    models.push(id)
    if (models.length >= MAX_MODELS) break
  }
  return models
}

export const parseOpenAiModelList = (body: unknown): string[] | null => {
  if (!body || typeof body !== 'object') return null
  const record = body as Record<string, unknown>
  if (Array.isArray(record.data)) return uniqueModels(record.data)
  if (Array.isArray(record.models)) return uniqueModels(record.models)
  return null
}

export const parseOllamaTagList = (body: unknown): string[] | null => {
  if (!body || typeof body !== 'object') return null
  const record = body as Record<string, unknown>
  if (!Array.isArray(record.models)) return null
  return uniqueModels(record.models)
}

async function fetchJson(
  fetchImpl: FetchLike,
  url: string,
  timeoutMs: number,
): Promise<ProbeResult> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), Math.max(1, timeoutMs))
  try {
    const response = await fetchImpl(url, {
      method: 'GET',
      headers: { accept: 'application/json' },
      signal: controller.signal,
      redirect: 'error',
    })
    if (!response.ok) {
      return { ok: false, status: response.status, detail: `HTTP ${response.status}` }
    }
    let body: unknown
    try {
      body = await response.json()
    } catch {
      return { ok: false, status: response.status, detail: 'The server returned unreadable data.' }
    }
    return { ok: true, status: response.status, body }
  } catch {
    return {
      ok: false,
      detail: controller.signal.aborted ? 'Timed out' : 'No response',
    }
  } finally {
    clearTimeout(timer)
  }
}

async function probeTarget(
  target: ProbeTarget,
  fetchImpl: FetchLike,
  timeoutMs: number,
): Promise<LocalModelServer> {
  const primary = await fetchJson(fetchImpl, target.modelsUrl, timeoutMs)
  if (primary.ok) {
    const models = parseOpenAiModelList(primary.body)
    if (models) {
      return {
        kind: target.kind,
        name: target.name,
        baseUrl: target.baseUrl,
        reachable: true,
        models,
      }
    }
  }

  if (target.fallbackUrl) {
    const fallback = await fetchJson(fetchImpl, target.fallbackUrl, timeoutMs)
    if (fallback.ok) {
      const models = parseOllamaTagList(fallback.body)
      if (models) {
        return {
          kind: target.kind,
          name: target.name,
          baseUrl: target.baseUrl,
          reachable: true,
          models,
        }
      }
    }
  }

  return {
    kind: target.kind,
    name: target.name,
    baseUrl: target.baseUrl,
    reachable: false,
    models: [],
    detail: primary.detail ?? 'The server returned an unexpected model list.',
  }
}

/** Probe both local servers at once; a missing server is a normal result. */
export async function scanLocalModels(options: {
  fetchImpl?: FetchLike
  timeoutMs?: number
} = {}): Promise<LocalModelServer[]> {
  const fetchImpl: FetchLike =
    options.fetchImpl ?? ((input, init) => globalThis.fetch(input, init))
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  return Promise.all(
    TARGETS.map((target) => probeTarget(target, fetchImpl, timeoutMs)),
  )
}
