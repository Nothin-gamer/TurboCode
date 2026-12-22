import { expect, test } from 'bun:test'
import { mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { addMcpServer, loadMcpServers, removeMcpServer, toView } from '../mcp'

const dataDir = () => mkdtemp(path.join(tmpdir(), 'turbocode-mcp-'))

test('saves and removes a local server in the ecosystem file shape', async () => {
  const dir = await dataDir()
  const servers = await addMcpServer(dir, {
    name: 'notes',
    type: 'stdio',
    command: 'npx',
    args: ['-y', 'notes-server'],
  })

  expect(Object.keys(servers)).toEqual(['notes'])
  expect(await loadMcpServers(dir)).toEqual(servers)

  const raw = JSON.parse(await readFile(path.join(dir, 'mcp.json'), 'utf8'))
  expect(raw.mcpServers.notes).toEqual({
    type: 'stdio',
    command: 'npx',
    args: ['-y', 'notes-server'],
    env: {},
  })

  expect(await removeMcpServer(dir, 'notes')).toEqual({})
})

test('accepts a remote server and refuses a bad definition', async () => {
  const dir = await dataDir()
  await addMcpServer(dir, { name: 'docs', type: 'http', url: 'https://example.com/mcp' })

  const listed = await loadMcpServers(dir)
  expect(listed.docs).toMatchObject({ type: 'http', url: 'https://example.com/mcp' })

  await expect(addMcpServer(dir, { name: 'bad name/with slash', type: 'http', url: 'x' })).rejects.toThrow()
  await expect(addMcpServer(dir, { name: 'nourl', type: 'http' })).rejects.toThrow(/URL/)
  await expect(addMcpServer(dir, { name: 'shell', type: 'http', url: 'ftp://x' })).rejects.toThrow()
})

test('saves environment values and headers and shows them in the view', async () => {
  const dir = await dataDir()
  const servers = await addMcpServer(dir, {
    name: 'notes',
    type: 'stdio',
    command: 'bun',
    args: ['server.ts'],
    env: { NOTES_TOKEN: 'secret-value', MODE: 'fast' },
  })
  expect(servers.notes).toEqual({
    type: 'stdio',
    command: 'bun',
    args: ['server.ts'],
    env: { NOTES_TOKEN: 'secret-value', MODE: 'fast' },
  })
  expect(toView('notes', servers.notes!)).toMatchObject({
    name: 'notes',
    type: 'stdio',
    env: { NOTES_TOKEN: 'secret-value', MODE: 'fast' },
    status: 'unknown',
    tools: [],
  })

  const remote = await addMcpServer(dir, {
    name: 'docs',
    type: 'http',
    url: 'https://example.com/mcp',
    headers: { Authorization: 'Bearer x' },
  })
  expect(toView('docs', remote.docs!)).toMatchObject({
    type: 'http',
    url: 'https://example.com/mcp',
    headers: { Authorization: 'Bearer x' },
    status: 'unknown',
    tools: [],
  })

  await expect(
    addMcpServer(dir, {
      name: 'bad-env',
      type: 'stdio',
      command: 'run',
      env: { 'BAD NAME': 'x' },
    }),
  ).rejects.toThrow(/Environment names/)
  await expect(
    addMcpServer(dir, {
      name: 'bad-header',
      type: 'http',
      url: 'https://example.com/mcp',
      headers: { 'Bad Header': 'x' },
    }),
  ).rejects.toThrow(/Header names/)
})

test('a hand-broken file means no servers instead of a failed start', async () => {
  const dir = await dataDir()
  await writeFile(path.join(dir, 'mcp.json'), '{ not json', 'utf8')
  expect(await loadMcpServers(dir)).toEqual({})

  await writeFile(
    path.join(dir, 'mcp.json'),
    JSON.stringify({ mcpServers: { ok: { type: 'stdio', command: 'run' }, bad: { nope: true } } }),
    'utf8',
  )
  const loaded = await loadMcpServers(dir)
  expect(Object.keys(loaded)).toEqual(['ok'])
})

test('refuses to overwrite a damaged mcp.json and writes atomically', async () => {
  const dir = await dataDir()
  const file = path.join(dir, 'mcp.json')
  await writeFile(file, '{ not json', 'utf8')
  expect(await loadMcpServers(dir)).toEqual({})

  await expect(
    addMcpServer(dir, { name: 'notes', type: 'stdio', command: 'bun' }),
  ).rejects.toThrow(/damaged/)
  expect(await readFile(file, 'utf8')).toBe('{ not json')
  await expect(removeMcpServer(dir, 'notes')).rejects.toThrow(/damaged/)
  expect(await readFile(file, 'utf8')).toBe('{ not json')
  expect(await readdir(dir)).toEqual(['mcp.json'])

  // A file with one bad entry still loads for startup, but saving would drop
  // that entry, so a write refuses it as well.
  const partial = JSON.stringify({
    mcpServers: {
      ok: { type: 'stdio', command: 'run' },
      bad: { nope: true },
    },
  })
  await writeFile(file, partial, 'utf8')
  expect(Object.keys(await loadMcpServers(dir))).toEqual(['ok'])
  await expect(
    addMcpServer(dir, { name: 'notes', type: 'stdio', command: 'bun' }),
  ).rejects.toThrow(/damaged/)
  expect(await readFile(file, 'utf8')).toBe(partial)
  expect(await readdir(dir)).toEqual(['mcp.json'])

  // A valid save leaves only mcp.json behind; the temporary file is renamed.
  await writeFile(file, JSON.stringify({ mcpServers: {} }), 'utf8')
  await addMcpServer(dir, { name: 'notes', type: 'stdio', command: 'bun' })
  expect(await readdir(dir)).toEqual(['mcp.json'])
})
