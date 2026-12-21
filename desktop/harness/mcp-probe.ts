import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'

import { MCP_LIST_TOOLS_MAX, listAllMcpTools } from '../../common/src/mcp/list-tools'
import { normalizeMcpServerUrl } from '../../common/src/mcp/server-url'
import type { MCPConfig } from '../../common/src/types/mcp'
import type { McpToolView } from './mcp'
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js'

/**
 * Live check for one saved MCP server.
 *
 * This opens its own short-lived client instead of the runtime's shared client
 * cache, so checking a server in settings cannot disturb a run that is already
 * using the same server. The connection is always closed, including after a
 * timeout or a failed tool list.
 */

export type McpProbeResult = {
  ok: boolean
  tools: McpToolView[]
  error?: string
  durationMs: number
}

export const MCP_CHECK_TIMEOUT_MS = 15_000
const MIN_TIMEOUT_MS = 100
const MAX_TIMEOUT_MS = 120_000
const STDERR_CAP = 4096

const substituteEnv = (value: string): string =>
  value.replace(/\$([A-Z_][A-Z0-9_]*)/g, (match, name: string) => process.env[name] ?? match)

const substituteRecord = (record: Record<string, string>): Record<string, string> => {
  const result: Record<string, string> = {}
  for (const [key, value] of Object.entries(record)) {
    result[key] = substituteEnv(value)
  }
  return result
}

const remoteUrl = (config: Extract<MCPConfig, { url: string }>): URL => {
  const url = new URL(normalizeMcpServerUrl(config.url))
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error(`An MCP server URL must use https or http, got ${url.protocol}`)
  }
  for (const [key, value] of Object.entries(config.params)) {
    url.searchParams.set(key, value)
  }
  return url
}

const clampTimeout = (value: unknown): number => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return MCP_CHECK_TIMEOUT_MS
  return Math.min(MAX_TIMEOUT_MS, Math.max(MIN_TIMEOUT_MS, Math.floor(value)))
}

const secondsLabel = (ms: number): string => {
  const seconds = Math.round(ms / 100) / 10
  return seconds === 1 ? '1 second' : `${seconds} seconds`
}

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

const trimMessage = (message: string): string =>
  message.length > 1200 ? `${message.slice(0, 1199)}…` : message

const describeFailure = (config: MCPConfig, error: unknown, stderr: string): string => {
  const raw = errorText(error)
  if (config.type === 'stdio') {
    const commandLine = [config.command, ...(config.args ?? [])].join(' ')
    const detail = stderr.trim()
    return trimMessage(
      detail ? `${raw} (${commandLine})\nServer stderr:\n${detail}` : `${raw} (${commandLine})`,
    )
  }
  return trimMessage(raw)
}

export async function probeMcpServer(
  config: MCPConfig,
  options: { timeoutMs?: number } = {},
): Promise<McpProbeResult> {
  const started = Date.now()
  const timeoutMs = clampTimeout(options.timeoutMs)
  const client = new Client({ name: 'turbocode', version: '1.0.0' })
  let stderr = ''
  let timedOut = false
  let timer: ReturnType<typeof setTimeout> | undefined

  const buildTransport = (): Transport => {
    if (config.type === 'stdio') {
      const transport = new StdioClientTransport({
        command: config.command,
        args: config.args,
        env: substituteRecord(config.env),
        stderr: 'pipe',
      })
      transport.stderr?.on('data', (chunk: Buffer) => {
        if (stderr.length < STDERR_CAP) stderr += chunk.toString('utf8')
      })
      return transport
    }
    const url = remoteUrl(config)
    const headers = substituteRecord(config.headers)
    if (config.type === 'http') {
      return new StreamableHTTPClientTransport(url, { requestInit: { headers } })
    }
    return new SSEClientTransport(url, { requestInit: { headers } })
  }

  const work = (async () => {
    try {
      await client.connect(buildTransport())
      return await listAllMcpTools((cursor) =>
        client.listTools(cursor ? { cursor } : undefined),
      )
    } finally {
      await client.close().catch(() => {})
    }
  })()
  // The timeout can win the race below; keep a late failure from going unhandled.
  void work.catch(() => {})

  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true
      reject(new Error('timeout'))
    }, timeoutMs)
    ;(timer as unknown as { unref?: () => void }).unref?.()
  })

  try {
    const tools = await Promise.race([work, timeout])
    return {
      ok: true,
      tools: tools.slice(0, MCP_LIST_TOOLS_MAX).map((tool) => ({
        name: tool.name,
        ...(typeof tool.description === 'string' && tool.description.trim()
          ? { description: tool.description.trim() }
          : {}),
      })),
      durationMs: Date.now() - started,
    }
  } catch (error) {
    const durationMs = Date.now() - started
    if (timedOut) {
      // Closing the client stops a slow local process or pending request.
      await client.close().catch(() => {})
      return {
        ok: false,
        tools: [],
        error: `The server did not answer within ${secondsLabel(timeoutMs)}.`,
        durationMs,
      }
    }
    return {
      ok: false,
      tools: [],
      error: describeFailure(config, error, stderr),
      durationMs,
    }
  } finally {
    if (timer) clearTimeout(timer)
  }
}
