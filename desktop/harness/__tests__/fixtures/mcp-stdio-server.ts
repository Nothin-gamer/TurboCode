import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'

// A real stdio MCP server used by the desktop MCP checks. Environment values
// control its behaviour: token requirement, startup delay, failure mode.
const mode = process.env.MCP_TEST_MODE ?? 'ok'
if (
  process.env.MCP_TEST_REQUIRE_TOKEN === '1' &&
  process.env.MCP_TEST_TOKEN !== 'local-secret'
) {
  process.stderr.write('missing or wrong MCP_TEST_TOKEN\n')
  process.exit(1)
}

const delay = Number(process.env.MCP_TEST_DELAY_MS ?? 0)
if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay))

if (mode === 'hang') {
  process.stdin.resume()
  setInterval(() => {}, 15_000)
} else {
  const server = new Server(
    { name: 'local-check-server', version: '1.0.0' },
    { capabilities: { tools: {} } },
  )

  server.setRequestHandler(ListToolsRequestSchema, async () => {
    if (mode === 'list-error') {
      throw new Error('The test server could not list tools')
    }
    return {
      tools: [
        {
          name: 'echo_token',
          description: 'Return the token from the environment',
          inputSchema: {
            type: 'object',
            properties: { text: { type: 'string' } },
          },
        },
        {
          name: 'add_numbers',
          description: 'Add two numbers',
          inputSchema: {
            type: 'object',
            properties: { a: { type: 'number' }, b: { type: 'number' } },
            required: ['a', 'b'],
          },
        },
      ],
    }
  })

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const args = (request.params.arguments ?? {}) as Record<string, unknown>
    if (request.params.name === 'echo_token') {
      return {
        content: [
          {
            type: 'text',
            text: `${process.env.MCP_TEST_TOKEN ?? ''}:${String(args.text ?? '')}`,
          },
        ],
      }
    }
    if (request.params.name === 'add_numbers') {
      return {
        content: [{ type: 'text', text: String(Number(args.a ?? 0) + Number(args.b ?? 0)) }],
      }
    }
    return { content: [{ type: 'text', text: 'unknown tool' }], isError: true }
  })

  await server.connect(new StdioServerTransport())
}
