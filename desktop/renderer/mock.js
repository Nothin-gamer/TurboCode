'use strict'

/**
 * A stand-in for the IPC bridge, used only when this page is opened outside
 * Electron. Inside the app `window.turbocode` always exists, so this file does
 * nothing. It exists so the interface can be reviewed in a browser without a
 * provider key or a folder on disk.
 */
;(() => {
  if (window.turbocode || location.protocol === 'file:') return

  const listeners = new Set()
  const emit = (event) => listeners.forEach((listener) => listener(event))
  const connections = []
  const threads = []
  const mcpServers = []
  const checkpoints = []
  let sequence = 0

  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

  const reply = [
    'Here is the plan.\n\n',
    '1. Read `src/server.ts` to find the handler.\n',
    '2. Add the missing guard.\n\n',
    '```ts\nif (!session) return new Response("Unauthorized", { status: 401 })\n```\n\n',
    'Then the failing test should pass.\n',
  ]

  window.turbocodeMock = {
    platform: 'browser',

    minimizeWindow: async () => {},
    toggleMaximizeWindow: async () => false,
    closeWindow: async () => {},
    copyText: async ({ text }) => {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(String(text ?? ''))
      }
    },

    listConnections: async () => connections.map(({ apiKey, ...rest }) => rest),

    addConnection: async (input) => {
      const windowTokens = input.contextWindow ?? 32768
      const maxOutput =
        input.maxOutputTokens ?? Math.min(4096, Math.floor(windowTokens / 4))
      const maxContext = Math.floor(
        (windowTokens - Math.min(maxOutput, Math.floor(windowTokens / 2))) * 0.9,
      )
      const connection = {
        ...input,
        id: `local-${++sequence}`,
        revision: 1,
        effectiveContextWindow: windowTokens,
        compactionAt: Math.floor(maxContext * 0.8),
        updatedAt: new Date().toISOString(),
      }
      connections.push(connection)
      return connection
    },

    removeConnection: async ({ id }) => {
      const index = connections.findIndex((entry) => entry.id === id)
      if (index >= 0) connections.splice(index, 1)
    },

    updateConnection: async ({ id, patch }) => {
      const connection = connections.find((entry) => entry.id === id)
      if (!connection) throw new Error('No such provider')
      Object.assign(connection, patch, {
        revision: connection.revision + 1,
        updatedAt: new Date().toISOString(),
      })
      return { ...connection }
    },

    reasoningEfforts: async () => ['low', 'medium', 'high'],

    validateConnection: async () => ({
      ok: true,
      modelListed: false,
      message: 'Reachable (preview) · the model id is not listed by this endpoint',
      availableModels: ['qwen2.5-coder:32b', 'llama3.1:8b'],
    }),

    scanLocalModels: async () => [
      {
        kind: 'ollama',
        name: 'Ollama',
        baseUrl: 'http://127.0.0.1:11434/v1',
        reachable: true,
        models: ['qwen2.5-coder:32b', 'llama3.1:8b'],
      },
      {
        kind: 'lm-studio',
        name: 'LM Studio',
        baseUrl: 'http://127.0.0.1:1234/v1',
        reachable: false,
        models: [],
        detail: 'No response',
      },
    ],

    scanSetupImport: async () => ({
      items: [
        {
          id: 'preview-claude-instructions',
          source: 'claude',
          kind: 'instructions',
          displayName: 'CLAUDE.md',
          status: 'available',
        },
        {
          id: 'preview-codex-mcp',
          source: 'codex',
          kind: 'mcp',
          displayName: 'notes',
          status: 'available',
        },
        {
          id: 'preview-cursor-skill',
          source: 'cursor',
          kind: 'skill',
          displayName: 'tidy',
          status: 'available',
        },
      ],
    }),

    applySetupImport: async ({ ids }) => ({
      results: (ids ?? []).map((id) => ({ id, status: 'imported' })),
    }),

    listMcpServers: async () => mcpServers,

    addMcpServer: async (input) => {
      mcpServers.push({
        name: input.name,
        type: input.type,
        command: input.command,
        args: input.args ?? [],
        env: input.env ?? {},
        url: input.url,
        headers: input.headers ?? {},
        status: 'unknown',
        tools: [],
      })
      return mcpServers.map((server) => ({ ...server }))
    },

    removeMcpServer: async ({ name }) => {
      const index = mcpServers.findIndex((entry) => entry.name === name)
      if (index >= 0) mcpServers.splice(index, 1)
      return mcpServers.map((server) => ({ ...server }))
    },

    checkMcpServer: async ({ name }) => {
      return mcpServers.map((server) =>
        server.name === name
          ? {
              ...server,
              status: 'ready',
              tools: [
                { name: 'search_notes', description: 'Find notes that match a phrase' },
                { name: 'add_note', description: 'Save a new note' },
              ],
              checkedAt: new Date().toISOString(),
              durationMs: 24,
            }
          : { ...server },
      )
    },

    listFiles: async () => [
      { path: 'src', type: 'dir', depth: 0 },
      { path: 'src/server.ts', type: 'file', depth: 1 },
      { path: 'src/db.ts', type: 'file', depth: 1 },
      { path: 'package.json', type: 'file', depth: 0 },
      { path: 'tsconfig.json', type: 'file', depth: 0 },
    ],

    readFile: async ({ path }) => ({
      path,
      text: `// preview of ${path}\n`,
      truncated: false,
    }),

    openFileExternal: async () => {},

    watchFiles: async () => {},

    listThreads: async () => threads,

    searchThreads: async ({ query }) => {
      const needle = String(query ?? '').trim().toLowerCase()
      if (!needle) return []
      return threads
        .filter((thread) => String(thread.title).toLowerCase().includes(needle))
        .map((thread) => ({
          threadId: thread.id,
          title: thread.title,
          updatedAt: thread.updatedAt,
          messageCount: thread.messageCount,
          matchedMessages: 0,
          messageIndex: null,
          snippet: 'Preview conversation',
          titleMatch: true,
        }))
    },

    loadThread: async () => ({ runState: null, interrupted: false }),

    renameThread: async ({ threadId, title }) => {
      const thread = threads.find((entry) => entry.id === threadId)
      if (thread) thread.title = title
    },

    removeThread: async ({ threadId }) => {
      const index = threads.findIndex((entry) => entry.id === threadId)
      if (index >= 0) threads.splice(index, 1)
      for (let i = checkpoints.length - 1; i >= 0; i -= 1) {
        if (checkpoints[i].threadId === threadId) checkpoints.splice(i, 1)
      }
    },

    exportThread: async ({ threadId }) => {
      const thread = threads.find((entry) => entry.id === threadId)
      const name = String(thread?.title ?? 'conversation').replace(/[^a-zA-Z0-9._-]+/g, '-')
      return { saved: true, path: `C:/Users/preview/Documents/${name || 'conversation'}.md`, format: 'markdown' }
    },

    copyThread: async () => ({ copied: true, length: 120 }),

    branchThread: async ({ threadId }) => {
      const source = threads.find((entry) => entry.id === threadId)
      const id = `thread-${++sequence}`
      const title = `Branch: ${source?.title ?? 'Conversation'}`
      threads.unshift({
        id,
        title,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        messageCount: 0,
        interrupted: false,
      })
      return { threadId: id, title }
    },

    abort: async () => {},

    answerAskUser: async () => {},

    retryLastTurn: async ({ threadId }) =>
      window.turbocodeMock.runTurn({ threadId, prompt: 'Retry preview' }),

    listCheckpoints: async ({ threadId }) =>
      checkpoints.filter((entry) => entry.threadId === threadId),

    revertCheckpointFile: async ({ checkpointId, path: file }) => {
      const checkpoint = checkpoints.find((entry) => entry.id === checkpointId)
      if (!checkpoint) return []
      checkpoint.files = checkpoint.files.filter((entry) => entry.path !== file)
      if (!checkpoint.files.length) {
        checkpoints.splice(checkpoints.indexOf(checkpoint), 1)
      }
      return checkpoints.filter((entry) => entry.threadId === checkpoint.threadId)
    },

    revertCheckpoint: async ({ checkpointId }) => {
      const index = checkpoints.findIndex((entry) => entry.id === checkpointId)
      if (index < 0) return []
      const [removed] = checkpoints.splice(index, 1)
      return checkpoints.filter((entry) => entry.threadId === removed.threadId)
    },

    runCommand: async ({ id, command }) => {
      setTimeout(async () => {
        const lines = ['preview output line 1', 'preview output line 2']
        for (const line of lines) {
          emit({ type: 'terminal-output', id, chunk: `${line}\n` })
          await wait(120)
        }
        emit({ type: 'terminal-exit', id, exitCode: 0 })
      }, 60)
      return { started: true }
    },

    killCommand: async () => {},

    chooseDirectory: async () => 'C:/projects/preview-app',

    onEvent: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },

    runTurn: async ({ threadId, prompt }) => {
      const id = threadId ?? `thread-${++sequence}`
      if (!threads.some((entry) => entry.id === id)) {
        threads.unshift({
          id,
          title: prompt.slice(0, 48),
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          messageCount: 1,
          interrupted: false,
        })
      }

      setTimeout(async () => {
        emit({ type: 'turn-start', threadId: id, agentId: 'base3' })
        for (const piece of reply) {
          emit({ type: 'text-delta', text: piece })
          await wait(90)
        }
        emit({
          type: 'event',
          event: {
            type: 'tool_call',
            toolCallId: 'call-1',
            toolName: 'read_files',
            input: { paths: ['src/server.ts'] },
          },
        })
        await wait(220)
        emit({
          type: 'event',
          event: {
            type: 'tool_result',
            toolCallId: 'call-1',
            output: [{ type: 'json', value: { files: 1, lines: 84 } }],
          },
        })
        emit({
          type: 'event',
          event: {
            type: 'tool_call',
            toolCallId: 'call-2',
            toolName: 'edit_file',
            input: {
              path: 'src/server.ts',
              old_string: 'const user = await loadUser(request)\n\nreturn json(user)',
              new_string:
                'const user = await loadUser(request)\nif (!user) return new Response("Unauthorized", { status: 401 })\n\nreturn json(user)',
            },
          },
        })
        const checkpoint = {
          id: `cp-${++sequence}`,
          threadId: id,
          createdAt: new Date().toISOString(),
          prompt,
          files: [{ path: 'src/server.ts', change: 'modified' }],
        }
        checkpoints.push(checkpoint)
        emit({ type: 'checkpoint', checkpoint })
        emit({
          type: 'usage',
          usage: { inputTokens: 3120, outputTokens: 1711, totalTokens: 4831 },
        })
        emit({ type: 'turn-end', threadId: id, output: { type: 'lastMessage', value: '' } })
      }, 40)

      return {
        threadId: id,
        output: { type: 'lastMessage', value: '' },
        contextTokens: 4831,
      }
    },
  }
})()
