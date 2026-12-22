import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'

import { mcpConfigSchema, type MCPConfig } from '../../common/src/types/mcp'

/**
 * MCP servers, saved next to the rest of this app's data.
 *
 * The file uses the same `{"mcpServers": {...}}` shape as the wider ecosystem's
 * `mcp.json`, so a server definition can be copied in or out unchanged. The
 * definitions are validated with the schema the runtime itself uses, which means
 * a saved server cannot break a run with a shape the runtime would reject.
 */

export type McpToolView = {
  name: string
  description?: string
}

export type McpServerStatus = 'unknown' | 'ready' | 'error'

/** What the last live check found for one saved server. */
export type McpServerCheck = {
  status: 'ready' | 'error'
  tools: McpToolView[]
  error?: string
  checkedAt: string
  durationMs: number
}

export type McpServerView = {
  name: string
  type: 'stdio' | 'http' | 'sse'
  command?: string
  args?: string[]
  url?: string
  env?: Record<string, string>
  headers?: Record<string, string>
  status: McpServerStatus
  tools: McpToolView[]
  error?: string
  checkedAt?: string
  durationMs?: number
}

export type McpServerInput = {
  name: string
  type: 'stdio' | 'http' | 'sse'
  command?: string
  args?: string[]
  url?: string
  env?: Record<string, string>
  headers?: Record<string, string>
}

const mcpFile = (dataDir: string) => path.join(dataDir, 'mcp.json')

const NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 _.-]{0,63}$/
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/
const HEADER_NAME = /^[A-Za-z0-9-]+$/

const normalizeValues = (
  input: unknown,
  kind: 'environment' | 'header',
): Record<string, string> => {
  if (input === undefined || input === null) return {}
  if (typeof input !== 'object' || Array.isArray(input)) {
    throw new Error(`That ${kind} list is not valid.`)
  }
  const values: Record<string, string> = {}
  for (const [rawKey, rawValue] of Object.entries(input as Record<string, unknown>)) {
    const key = rawKey.trim()
    if (kind === 'environment') {
      if (!ENV_NAME.test(key)) {
        throw new Error(
          'Environment names use letters, numbers and underscores, and do not start with a number.',
        )
      }
    } else if (!HEADER_NAME.test(key)) {
      throw new Error('Header names use letters, numbers and dashes.')
    }
    if (typeof rawValue !== 'string') {
      throw new Error(`The ${kind} value for ${key} must be text.`)
    }
    values[key] = rawValue
  }
  return values
}

const toConfig = (input: McpServerInput): MCPConfig => {
  const name = input.name.trim()
  if (!NAME_PATTERN.test(name)) {
    throw new Error('Use a short name with letters, numbers, spaces, dots, dashes or underscores.')
  }

  if (input.type === 'stdio') {
    const command = input.command?.trim()
    if (!command) throw new Error('A local server needs a command to run.')
    const parsed = mcpConfigSchema.safeParse({
      type: 'stdio',
      command,
      args: input.args ?? [],
      env: normalizeValues(input.env, 'environment'),
    })
    if (!parsed.success) throw new Error('That server definition is not valid.')
    return parsed.data
  }

  const url = input.url?.trim()
  if (!url) throw new Error('A remote server needs a URL.')
  if (!/^https?:\/\//i.test(url)) throw new Error('A remote server URL starts with http:// or https://.')
  const parsed = mcpConfigSchema.safeParse({
    type: input.type,
    url,
    headers: normalizeValues(input.headers, 'header'),
  })
  if (!parsed.success) throw new Error('That server definition is not valid.')
  return parsed.data
}

export const toView = (
  name: string,
  config: MCPConfig,
  check?: McpServerCheck,
): McpServerView => {
  const base =
    config.type === 'stdio'
      ? {
          name,
          type: 'stdio' as const,
          command: config.command,
          args: config.args ?? [],
          env: { ...config.env },
        }
      : {
          name,
          type: config.type,
          url: config.url,
          headers: { ...config.headers },
        }
  return {
    ...base,
    status: check?.status ?? 'unknown',
    tools: check ? check.tools.map((tool) => ({ ...tool })) : [],
    ...(check?.error ? { error: check.error } : {}),
    ...(check?.checkedAt ? { checkedAt: check.checkedAt } : {}),
    ...(typeof check?.durationMs === 'number' ? { durationMs: check.durationMs } : {}),
  }
}

const mcpDamagedMessage =
  'The saved MCP server file is damaged. Fix or move mcp.json in the app data folder, then try again.'

type ParsedMcpFile = {
  servers: Record<string, MCPConfig>
  damaged: boolean
}

const parseMcpFile = (raw: string): ParsedMcpFile => {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { servers: {}, damaged: true }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { servers: {}, damaged: true }
  }
  const record = (parsed as { mcpServers?: unknown }).mcpServers
  if (record === undefined && Object.keys(parsed).length === 0) {
    return { servers: {}, damaged: false }
  }
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    return { servers: {}, damaged: true }
  }

  const servers: Record<string, MCPConfig> = {}
  let damaged = false
  for (const [name, value] of Object.entries(record as Record<string, unknown>)) {
    const result = mcpConfigSchema.safeParse(value)
    if (result.success) servers[name] = result.data
    else damaged = true
  }
  return { servers, damaged }
}

export async function loadMcpServers(dataDir: string): Promise<Record<string, MCPConfig>> {
  let raw: string
  try {
    raw = await fs.readFile(mcpFile(dataDir), 'utf8')
  } catch {
    return {}
  }
  // A hand-edited file with a syntax error must not brick the app; keep the
  // file as it is and run without servers until it is fixed.
  return parseMcpFile(raw).servers
}

/** Reads the file for a write and refuses to rewrite a damaged or partial file. */
async function readMcpForWrite(dataDir: string): Promise<Record<string, MCPConfig>> {
  let raw: string
  try {
    raw = await fs.readFile(mcpFile(dataDir), 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {}
    throw new Error(mcpDamagedMessage)
  }
  const parsed = parseMcpFile(raw)
  if (parsed.damaged) throw new Error(mcpDamagedMessage)
  return parsed.servers
}

async function writeMcpServers(
  dataDir: string,
  servers: Record<string, MCPConfig>,
): Promise<void> {
  await fs.mkdir(dataDir, { recursive: true })
  const file = mcpFile(dataDir)
  const temporary = `${file}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`
  try {
    await fs.writeFile(
      temporary,
      `${JSON.stringify({ mcpServers: servers }, null, 2)}\n`,
      'utf8',
    )
    await fs.rename(temporary, file)
  } catch (error) {
    await fs.rm(temporary, { force: true }).catch(() => {})
    throw error
  }
}

export async function addMcpServer(
  dataDir: string,
  input: McpServerInput,
): Promise<Record<string, MCPConfig>> {
  const config = toConfig(input)
  const servers = await readMcpForWrite(dataDir)
  servers[input.name.trim()] = config
  await writeMcpServers(dataDir, servers)
  return servers
}

export async function removeMcpServer(
  dataDir: string,
  name: string,
): Promise<Record<string, MCPConfig>> {
  const servers = await readMcpForWrite(dataDir)
  delete servers[name]
  await writeMcpServers(dataDir, servers)
  return servers
}
