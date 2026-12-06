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

export type McpServerView = {
  name: string
  type: 'stdio' | 'http' | 'sse'
  command?: string
  args?: string[]
  url?: string
}

export type McpServerInput = {
  name: string
  type: 'stdio' | 'http' | 'sse'
  command?: string
  args?: string[]
  url?: string
}

const mcpFile = (dataDir: string) => path.join(dataDir, 'mcp.json')

const NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 _.-]{0,63}$/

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
    })
    if (!parsed.success) throw new Error('That server definition is not valid.')
    return parsed.data
  }

  const url = input.url?.trim()
  if (!url) throw new Error('A remote server needs a URL.')
  if (!/^https?:\/\//i.test(url)) throw new Error('A remote server URL starts with http:// or https://.')
  const parsed = mcpConfigSchema.safeParse({ type: input.type, url })
  if (!parsed.success) throw new Error('That server definition is not valid.')
  return parsed.data
}

export const toView = (name: string, config: MCPConfig): McpServerView =>
  config.type === 'stdio'
    ? { name, type: 'stdio', command: config.command, args: config.args ?? [] }
    : { name, type: config.type, url: config.url }

export async function loadMcpServers(dataDir: string): Promise<Record<string, MCPConfig>> {
  let raw: string
  try {
    raw = await fs.readFile(mcpFile(dataDir), 'utf8')
  } catch {
    return {}
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    // A hand-edited file with a syntax error must not brick the app; keep the
    // file as it is and run without servers until it is fixed.
    return {}
  }

  const record =
    parsed && typeof parsed === 'object' && 'mcpServers' in parsed
      ? (parsed as { mcpServers?: unknown }).mcpServers
      : {}
  if (!record || typeof record !== 'object') return {}

  const servers: Record<string, MCPConfig> = {}
  for (const [name, value] of Object.entries(record as Record<string, unknown>)) {
    const result = mcpConfigSchema.safeParse(value)
    if (result.success) servers[name] = result.data
  }
  return servers
}

async function writeMcpServers(
  dataDir: string,
  servers: Record<string, MCPConfig>,
): Promise<void> {
  await fs.mkdir(dataDir, { recursive: true })
  await fs.writeFile(
    mcpFile(dataDir),
    `${JSON.stringify({ mcpServers: servers }, null, 2)}\n`,
    'utf8',
  )
}

export async function addMcpServer(
  dataDir: string,
  input: McpServerInput,
): Promise<Record<string, MCPConfig>> {
  const servers = await loadMcpServers(dataDir)
  servers[input.name.trim()] = toConfig(input)
  await writeMcpServers(dataDir, servers)
  return servers
}

export async function removeMcpServer(
  dataDir: string,
  name: string,
): Promise<Record<string, MCPConfig>> {
  const servers = await loadMcpServers(dataDir)
  delete servers[name]
  await writeMcpServers(dataDir, servers)
  return servers
}
