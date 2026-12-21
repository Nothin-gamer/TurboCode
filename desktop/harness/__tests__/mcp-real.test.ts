import { expect, test } from 'bun:test'
import { createServer } from 'node:http'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'

import { HarnessHost } from '../host'

const fixture = path.join(import.meta.dir, 'fixtures', 'mcp-stdio-server.ts')

const memorySecrets = () => {
  const values = new Map<string, string>()
  return {
    get: async (reference: string) => values.get(reference),
    set: async (reference: string, value: string) => {
      values.set(reference, value)
    },
    delete: async (reference: string) => {
      values.delete(reference)
    },
  }
}

const makeHost = async (options: { mcpCheckTimeoutMs?: number } = {}) => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'turbocode-mcp-real-'))
  const host = new HarnessHost({
    dataDir,
    emit: () => {},
    secretStore: memorySecrets(),
    ...(options.mcpCheckTimeoutMs ? { mcpCheckTimeoutMs: options.mcpCheckTimeoutMs } : {}),
  })
  return { host, dataDir }
}

const withEnv = async (updates: Record<string, string>, run: () => Promise<void>) => {
  const previous = new Map<string, string | undefined>()
  for (const [key, value] of Object.entries(updates)) {
    previous.set(key, process.env[key])
    process.env[key] = value
  }
  try {
    await run()
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
}

const startRemoteServer = async (options: {
  headerName?: string
  headerValue?: string
} = {}) => {
  const headerName = (options.headerName ?? 'x-test-key').toLowerCase()
  const headerValue = options.headerValue ?? 'net-secret'
  const httpServer = createServer(async (req, res) => {
    try {
      if (req.url !== '/mcp') {
        res.writeHead(404)
        res.end('not found')
        return
      }
      if (String(req.headers[headerName] ?? '') !== headerValue) {
        res.writeHead(401)
        res.end('missing or wrong header key')
        return
      }
      const mcp = new Server(
        { name: 'remote-check-server', version: '1.0.0' },
        { capabilities: { tools: {} } },
      )
      mcp.setRequestHandler(ListToolsRequestSchema, async () => ({
        tools: [
          {
            name: 'remote_echo',
            description: 'Echo text from the remote server',
            inputSchema: {
              type: 'object',
              properties: { text: { type: 'string' } },
            },
          },
          {
            name: 'remote_status',
            description: 'Report the remote server status',
            inputSchema: { type: 'object', properties: {} },
          },
        ],
      }))
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })
      res.on('close', () => {
        void transport.close()
        void mcp.close()
      })
      await mcp.connect(transport)
      await transport.handleRequest(req, res)
    } catch (error) {
      if (!res.headersSent) res.writeHead(500)
      res.end(error instanceof Error ? error.message : String(error))
    }
  })
  await new Promise<void>((resolve, reject) => {
    httpServer.once('error', reject)
    httpServer.listen(0, '127.0.0.1', () => resolve())
  })
  const address = httpServer.address()
  const port = typeof address === 'object' && address ? address.port : 0
  return {
    url: `http://127.0.0.1:${port}/mcp`,
    close: async () => {
      ;(httpServer as unknown as { closeAllConnections?: () => void }).closeAllConnections?.()
      await new Promise<void>((resolve) => httpServer.close(() => resolve()))
    },
  }
}

test('checks a real local server with saved env values and lists its tools', async () => {
  const { host, dataDir } = await makeHost()
  try {
    const saved = await host.addMcpServer({
      name: 'local',
      type: 'stdio',
      command: process.execPath,
      args: [fixture],
      env: {
        MCP_TEST_TOKEN: '$MCP_SOURCE_TOKEN',
        MCP_TEST_REQUIRE_TOKEN: '1',
        MCP_TEST_DELAY_MS: '150',
      },
    })
    expect(saved[0]).toMatchObject({
      name: 'local',
      type: 'stdio',
      env: {
        MCP_TEST_TOKEN: '$MCP_SOURCE_TOKEN',
        MCP_TEST_REQUIRE_TOKEN: '1',
        MCP_TEST_DELAY_MS: '150',
      },
      status: 'unknown',
      tools: [],
    })

    const raw = JSON.parse(await readFile(path.join(dataDir, 'mcp.json'), 'utf8'))
    expect(raw.mcpServers.local.env.MCP_TEST_TOKEN).toBe('$MCP_SOURCE_TOKEN')

    await withEnv({ MCP_SOURCE_TOKEN: 'local-secret' }, async () => {
      const checked = await host.checkMcpServer({ name: 'local', timeoutMs: 8_000 })
      expect(checked).toHaveLength(1)
      expect(checked[0].status).toBe('ready')
      expect(checked[0].tools.map((tool) => tool.name)).toEqual([
        'echo_token',
        'add_numbers',
      ])
      expect(checked[0].tools[0].description).toBe('Return the token from the environment')
      expect(checked[0].checkedAt).toBeTruthy()
      expect(checked[0].durationMs).toBeGreaterThanOrEqual(0)
      expect(checked[0].error).toBeUndefined()

      const listed = await host.listMcpServers()
      expect(listed[0].status).toBe('ready')
      expect(listed[0].tools).toHaveLength(2)
    })

    const removed = await host.removeMcpServer('local')
    expect(removed).toEqual([])
  } finally {
    host.dispose()
  }
}, 20_000)

test('reports a bad local server, a tool-list error and a slow-start timeout', async () => {
  const { host } = await makeHost({ mcpCheckTimeoutMs: 8_000 })
  try {
    await host.addMcpServer({
      name: 'bad-env',
      type: 'stdio',
      command: process.execPath,
      args: [fixture],
      env: { MCP_TEST_REQUIRE_TOKEN: '1', MCP_TEST_TOKEN: 'wrong-secret' },
    })
    const failed = await host.checkMcpServer({ name: 'bad-env' })
    expect(failed[0].status).toBe('error')
    expect(failed[0].tools).toEqual([])
    expect(failed[0].error).toContain('missing or wrong MCP_TEST_TOKEN')

    await host.addMcpServer({
      name: 'list-error',
      type: 'stdio',
      command: process.execPath,
      args: [fixture],
      env: { MCP_TEST_MODE: 'list-error' },
    })
    const listError = await host.checkMcpServer({ name: 'list-error' })
    expect(listError.find((server) => server.name === 'list-error')?.status).toBe('error')
    expect(listError.find((server) => server.name === 'list-error')?.error).toMatch(
      /could not list tools/i,
    )

    await host.addMcpServer({
      name: 'hang',
      type: 'stdio',
      command: process.execPath,
      args: [fixture],
      env: { MCP_TEST_MODE: 'hang' },
    })
    const timedOut = await host.checkMcpServer({ name: 'hang', timeoutMs: 300 })
    const hang = timedOut.find((server) => server.name === 'hang')
    expect(hang?.status).toBe('error')
    expect(hang?.error).toMatch(/did not answer within/i)
  } finally {
    host.dispose()
  }
}, 20_000)

test('checks a real network server with header keys and refuses a wrong key', async () => {
  const remote = await startRemoteServer()
  const { host } = await makeHost()
  try {
    await withEnv({ MCP_NET_KEY: 'net-secret' }, async () => {
      await host.addMcpServer({
        name: 'remote',
        type: 'http',
        url: remote.url,
        headers: { 'x-test-key': '$MCP_NET_KEY' },
      })
      const checked = await host.checkMcpServer({ name: 'remote', timeoutMs: 8_000 })
      const view = checked.find((server) => server.name === 'remote')
      expect(view?.status).toBe('ready')
      expect(view?.tools.map((tool) => tool.name)).toEqual([
        'remote_echo',
        'remote_status',
      ])
      expect(view?.tools[0].description).toBe('Echo text from the remote server')
      expect(view?.headers).toEqual({ 'x-test-key': '$MCP_NET_KEY' })
    })

    await host.addMcpServer({
      name: 'wrong-key',
      type: 'http',
      url: remote.url,
      headers: { 'x-test-key': 'not-the-key' },
    })
    const denied = await host.checkMcpServer({ name: 'wrong-key', timeoutMs: 8_000 })
    const deniedView = denied.find((server) => server.name === 'wrong-key')
    expect(deniedView?.status).toBe('error')
    expect(deniedView?.tools).toEqual([])
    expect(deniedView?.error).toBeTruthy()
  } finally {
    host.dispose()
    await remote.close()
  }
}, 20_000)
