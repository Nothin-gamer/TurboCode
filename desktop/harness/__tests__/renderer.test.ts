import { expect, test } from 'bun:test'

import { createRenderer, ElementNode } from './dom'

type Connection = {
  id: string
  revision: number
  name: string
  provider: string
  model: string
  baseUrl?: string
  contextWindow?: number
  maxOutputTokens?: number
  effectiveContextWindow?: number
  compactionAt?: number
  updatedAt: string
}

type Thread = {
  id: string
  title: string
  cwd?: string
  createdAt: string
  updatedAt: string
  messageCount: number
  interrupted?: boolean
}

const now = '2026-12-21T10:00:00.000Z'

const pngBytes = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 8, 9,
])
const pngBase64 = Buffer.from(pngBytes).toString('base64')
const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])
const jpegBase64 = Buffer.from(jpegBytes).toString('base64')

const fakeFile = (
  name: string,
  type: string,
  bytes: Uint8Array = pngBytes,
) => ({
  name,
  type,
  size: bytes.length,
  arrayBuffer: async () => bytes.slice().buffer,
})

const fire = async (
  target: { dispatchEvent(event: Record<string, any>): unknown },
  event: Record<string, any>,
) => {
  const result = target.dispatchEvent(event)
  if (result && typeof (result as Promise<unknown>).then === 'function') {
    await result
  } else if (Array.isArray(result)) {
    await Promise.all(result)
  }
}

const connection = (overrides: Partial<Connection> = {}): Connection => {
  const contextWindow = overrides.contextWindow ?? 6000
  const maxOutput = overrides.maxOutputTokens ?? 1000
  const budget = Math.floor(
    (contextWindow - Math.min(maxOutput, Math.floor(contextWindow / 2))) * 0.9,
  )
  return {
    id: 'c1',
    revision: 1,
    name: 'Mock',
    provider: 'openai-compatible',
    model: 'mock',
    baseUrl: 'http://127.0.0.1:9/v1',
    effectiveContextWindow: contextWindow,
    compactionAt: Math.floor(budget * 0.8),
    updatedAt: now,
    ...overrides,
  }
}

const makeBridge = (
  options: {
    connections?: Connection[]
    threads?: Thread[]
    loaded?: Record<string, any>
    checkpoints?: Record<string, any[]>
    validation?: any
    runTurn?: (
      input: any,
      emit: (event: any) => void,
    ) => Promise<any>
    retryLastTurn?: (
      input: any,
      emit: (event: any) => void,
    ) => Promise<any>
    scanLocalModels?: () => Promise<any[]>
    searchThreads?: (input: any) => Promise<any[]>
    exportThread?: (input: any) => Promise<any>
    copyThread?: (input: any) => Promise<any>
    answerAskUser?: (input: any) => Promise<any>
    branchThread?: (input: any) => Promise<any>
    listFiles?: (input: any) => Promise<any[]>
    mcpServers?: any[]
    checkMcpServer?: (input: any) => Promise<any[]>
    setupImport?: any[]
    applySetupImport?: (input: any) => Promise<any>
    chooseDirectory?: string
    listThreads?: () => Promise<any[]>
  } = {},
) => {
  const connections = [...(options.connections ?? [])]
  const threads = [...(options.threads ?? [])]
  const checkpoints = options.checkpoints ?? {}
  const mcpServers = (options.mcpServers ?? []).map((server) => ({
    env: server.type === 'stdio' ? (server.env ?? {}) : undefined,
    headers: server.type === 'stdio' ? undefined : (server.headers ?? {}),
    status: 'unknown',
    tools: [],
    ...server,
  }))
  const listeners = new Set<(event: any) => void>()
  const calls: Record<string, any[]> = {}
  const record = (name: string, value?: any) => {
    ;(calls[name] ??= []).push(value)
  }

  const emit = (event: any) => {
    for (const listener of [...listeners]) listener(event)
  }

  const bridge: Record<string, any> = {
    platform: 'win32',
    calls,
    emit,
    onEvent(listener: (event: any) => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    async listConnections() {
      record('listConnections')
      return connections.map((item) => ({ ...item }))
    },
    async addConnection(input: any) {
      record('addConnection', input)
      const created = connection({
        ...input,
        id: `c${connections.length + 1}`,
        revision: 1,
        updatedAt: now,
      })
      connections.push(created)
      return { ...created }
    },
    async removeConnection(input: any) {
      record('removeConnection', input)
      const index = connections.findIndex((item) => item.id === input.id)
      if (index >= 0) connections.splice(index, 1)
    },
    async updateConnection(input: any) {
      record('updateConnection', input)
      const target = connections.find((item) => item.id === input.id)
      if (!target) throw new Error('No such provider')
      Object.assign(target, input.patch, {
        revision: target.revision + 1,
        updatedAt: now,
      })
      return { ...target }
    },
    async reasoningEfforts() {
      record('reasoningEfforts')
      return ['low', 'medium', 'high']
    },
    async validateConnection(input: any) {
      record('validateConnection', input)
      return (
        options.validation ?? {
          ok: true,
          modelListed: false,
          message: 'Reachable (preview) · the model id is not listed',
          availableModels: ['qwen2.5-coder:32b', 'llama3.1:8b'],
        }
      )
    },
    async scanLocalModels() {
      record('scanLocalModels')
      if (options.scanLocalModels) return options.scanLocalModels()
      return [
        {
          kind: 'ollama',
          name: 'Ollama',
          baseUrl: 'http://127.0.0.1:11434/v1',
          reachable: true,
          models: ['qwen2.5-coder:32b'],
        },
        {
          kind: 'lm-studio',
          name: 'LM Studio',
          baseUrl: 'http://127.0.0.1:1234/v1',
          reachable: false,
          models: [],
          detail: 'No response',
        },
      ]
    },
    async listMcpServers() {
      record('listMcpServers')
      return mcpServers.map((server) => ({ ...server }))
    },
    async addMcpServer(input: any) {
      record('addMcpServer', input)
      mcpServers.push({
        name: input.name,
        type: input.type,
        command: input.command,
        args: input.args ?? [],
        env: input.type === 'stdio' ? (input.env ?? {}) : undefined,
        url: input.url,
        headers: input.type === 'stdio' ? undefined : (input.headers ?? {}),
        status: 'unknown',
        tools: [],
      })
      return mcpServers.map((server) => ({ ...server }))
    },
    async removeMcpServer(input: any) {
      record('removeMcpServer', input)
      const index = mcpServers.findIndex((entry) => entry.name === input?.name)
      if (index >= 0) mcpServers.splice(index, 1)
      return mcpServers.map((server) => ({ ...server }))
    },
    async scanSetupImport() {
      record('scanSetupImport')
      return { items: (options.setupImport ?? []).map((item) => ({ ...item })) }
    },
    async applySetupImport(input: any) {
      record('applySetupImport', input)
      if (options.applySetupImport) return options.applySetupImport(input)
      return {
        results: (input.ids ?? []).map((id: string) => ({ id, status: 'imported' })),
      }
    },
    async checkMcpServer(input: any) {
      record('checkMcpServer', input)
      if (options.checkMcpServer) return options.checkMcpServer(input)
      const updated = mcpServers.map((server) =>
        server.name === input.name
          ? {
              ...server,
              status: 'ready',
              tools: [{ name: 'preview_tool' }],
              checkedAt: now,
              durationMs: 5,
            }
          : server,
      )
      mcpServers.splice(0, mcpServers.length, ...updated)
      return updated.map((server) => ({ ...server }))
    },
    async listFiles(input: any) {
      record('listFiles', input)
      if (options.listFiles) return options.listFiles(input)
      return []
    },
    async readFile(input: any) {
      record('readFile', input)
      return { path: input.path, text: 'preview\n', truncated: false }
    },
    async openFileExternal(input: any) {
      record('openFileExternal', input)
    },
    async watchFiles(input: any) {
      record('watchFiles', input)
    },
    async listThreads() {
      record('listThreads')
      if (options.listThreads) return options.listThreads()
      return threads.map((item) => ({ ...item }))
    },
    async searchThreads(input: any) {
      record('searchThreads', input)
      if (options.searchThreads) return options.searchThreads(input)
      return []
    },
    async loadThread(input: any) {
      record('loadThread', input)
      return (
        options.loaded?.[input.threadId] ?? {
          runState: null,
          interrupted: false,
        }
      )
    },
    async renameThread(input: any) {
      record('renameThread', input)
      const target = threads.find((item) => item.id === input.threadId)
      if (target) target.title = input.title
    },
    async removeThread(input: any) {
      record('removeThread', input)
      const index = threads.findIndex((item) => item.id === input.threadId)
      if (index >= 0) threads.splice(index, 1)
    },
    async exportThread(input: any) {
      record('exportThread', input)
      if (options.exportThread) return options.exportThread(input)
      return { saved: true, path: 'C:/exports/chat.md', format: 'markdown' }
    },
    async copyThread(input: any) {
      record('copyThread', input)
      if (options.copyThread) return options.copyThread(input)
      return { copied: true, length: 120 }
    },
    async answerAskUser(input: any) {
      record('answerAskUser', input)
      if (options.answerAskUser) return options.answerAskUser(input)
    },
    async branchThread(input: any) {
      record('branchThread', input)
      if (options.branchThread) return options.branchThread(input)
      return { threadId: 't_branch', title: 'Branch' }
    },
    async listCheckpoints(input: any) {
      record('listCheckpoints', input)
      return (checkpoints[input.threadId] ?? []).map((item) => ({
        ...item,
        files: item.files.map((file: any) => ({ ...file })),
      }))
    },
    async revertCheckpointFile(input: any) {
      record('revertCheckpointFile', input)
      let threadId: string | undefined
      for (const [id, list] of Object.entries(checkpoints)) {
        const checkpoint = list.find((item: any) => item.id === input.checkpointId)
        if (!checkpoint) continue
        threadId = id
        checkpoint.files = checkpoint.files.filter(
          (file: any) => file.path !== input.path,
        )
        if (!checkpoint.files.length) {
          checkpoints[id] = list.filter(
            (item: any) => item.id !== input.checkpointId,
          )
        }
        break
      }
      return (threadId ? checkpoints[threadId] ?? [] : []).map((item) => ({
        ...item,
      }))
    },
    async revertCheckpoint(input: any) {
      record('revertCheckpoint', input)
      let threadId: string | undefined
      for (const [id, list] of Object.entries(checkpoints)) {
        if (!list.some((item: any) => item.id === input.checkpointId)) continue
        threadId = id
        checkpoints[id] = list.filter(
          (item: any) => item.id !== input.checkpointId,
        )
        break
      }
      return (threadId ? checkpoints[threadId] ?? [] : []).map((item) => ({
        ...item,
      }))
    },
    async runTurn(input: any) {
      record('runTurn', input)
      if (options.runTurn) return options.runTurn(input, emit)
      emit({ type: 'turn-start', threadId: 't_new', agentId: 'base3' })
      emit({ type: 'text-delta', text: 'Finished.' })
      emit({
        type: 'turn-end',
        threadId: 't_new',
        output: { type: 'lastMessage', value: [] },
      })
      return {
        threadId: 't_new',
        output: { type: 'lastMessage', value: [] },
        contextTokens: 1000,
      }
    },
    async retryLastTurn(input: any) {
      record('retryLastTurn', input)
      if (options.retryLastTurn) return options.retryLastTurn(input, emit)
      emit({ type: 'turn-start', threadId: input.threadId, agentId: 'base3' })
      emit({ type: 'text-delta', text: 'Retried.' })
      const output = { type: 'lastMessage', value: [] }
      emit({ type: 'turn-end', threadId: input.threadId, output })
      return { threadId: input.threadId, output, contextTokens: 1000 }
    },
    async abort(threadId: any) {
      record('abort', threadId)
    },
    async runCommand() {
      return { started: true }
    },
    async killCommand() {},
    async chooseDirectory() {
      record('chooseDirectory')
      return options.chooseDirectory ?? 'C:/workspace'
    },
    async minimizeWindow() {
      record('minimizeWindow')
    },
    async toggleMaximizeWindow() {
      record('toggleMaximizeWindow')
      return false
    },
    async closeWindow() {
      record('closeWindow')
    },
    async copyText(input: any) {
      record('copyText', input)
    },
  }
  return bridge
}

const norm = (node: { textContent?: unknown } | null | undefined): string =>
  String(node?.textContent ?? '')
    .replace(/\s+/g, ' ')
    .trim()

const findButton = (root: ElementNode, label: string): ElementNode => {
  const button = root
    .querySelectorAll('button')
    .find((item) => norm(item) === label)
  if (!button) throw new Error(`Button not found: ${label}`)
  return button
}

test('settings adds, edits and tests a provider', async () => {
  const bridge = makeBridge()
  const renderer = createRenderer({ bridge })
  await renderer.flush()
  const doc = renderer.document

  const settings = doc.getElementById('settings')!
  expect(settings.open).toBe(true)
  expect(norm(doc.getElementById('connection-list'))).toContain(
    'No providers yet',
  )

  doc.getElementById('field-name')!.value = 'Local'
  doc.getElementById('field-model')!.value = 'qwen'
  doc.getElementById('field-base-url')!.value = 'http://127.0.0.1:11434/v1'
  doc.getElementById('field-key')!.value = 'secret-key'
  doc.getElementById('field-context')!.value = '8192'
  await doc.getElementById('connection-form')!.requestSubmit()
  await renderer.flush()

  expect(settings.open).toBe(false)
  expect(bridge.calls.addConnection?.[0]).toMatchObject({
    name: 'Local',
    provider: 'openai-compatible',
    model: 'qwen',
    baseUrl: 'http://127.0.0.1:11434/v1',
    apiKey: 'secret-key',
    contextWindow: 8192,
  })
  expect(norm(doc.getElementById('connection-list'))).toContain('Local')
  expect(norm(doc.getElementById('connection-list'))).toContain(
    'openai-compatible · qwen',
  )
  expect(doc.getElementById('connection-select')!.value).toBe('c1')

  const list = doc.getElementById('connection-list')!
  await findButton(list, 'Edit').click()
  await renderer.flush()
  expect(doc.getElementById('field-name')!.value).toBe('Local')
  expect(doc.getElementById('field-key')!.value).toBe('')
  expect(doc.getElementById('connection-submit')!.textContent).toBe(
    'Save changes',
  )
  expect(doc.getElementById('cancel-edit')!.hidden).toBe(false)
  expect(doc.getElementById('field-provider')!.disabled).toBe(true)

  doc.getElementById('field-name')!.value = 'Local edited'
  await doc.getElementById('connection-form')!.requestSubmit()
  await renderer.flush()
  expect(bridge.calls.updateConnection?.[0]).toMatchObject({
    id: 'c1',
    revision: 1,
  })
  const patch = bridge.calls.updateConnection?.[0].patch
  expect(patch.name).toBe('Local edited')
  expect(patch.apiKey).toBeUndefined()
  expect(norm(doc.getElementById('connection-list'))).toContain('Local edited')

  const testButton = findButton(doc.getElementById('connection-list')!, 'Test')
  await testButton.click()
  expect(bridge.calls.validateConnection?.[0]).toEqual({
    id: 'c1',
    revision: 2,
  })
  expect(testButton.textContent).toBe('Reachable')
  expect(norm(doc.getElementById('connection-list'))).toContain(
    'Reachable (preview)',
  )
  const chip = doc.getElementById('connection-list')!.querySelector('.chip-small')
  expect(chip).not.toBeNull()
  await chip!.click()
  await renderer.flush()
  expect(bridge.calls.updateConnection?.[1]?.patch?.model).toBe(
    'qwen2.5-coder:32b',
  )

  const action = doc.getElementById('action-dialog')!
  await doc.getElementById('open-settings')!.click()
  expect(settings.open).toBe(true)
  const removeButton = findButton(doc.getElementById('connection-list')!, 'Remove')
  await removeButton.click()
  expect(action.open).toBe(true)
  expect(settings.open).toBe(true)
  expect(norm(doc.getElementById('action-title'))).toBe('Remove provider')
  expect(norm(doc.getElementById('action-message'))).toContain('Local edited')
  expect(doc.getElementById('action-input-field')!.hidden).toBe(true)
  expect(norm(doc.getElementById('action-confirm'))).toBe('Remove')
  expect(bridge.calls.removeConnection).toBeUndefined()

  await doc.getElementById('action-confirm')!.click()
  await renderer.flush()
  expect(bridge.calls.removeConnection?.[0]).toEqual({ id: 'c1', revision: 3 })
  expect(action.open).toBe(false)
  expect(settings.open).toBe(true)
  expect(norm(doc.getElementById('connection-list'))).toContain('No providers yet')
})

test('keeps a provider and shows the error when removal fails', async () => {
  const bridge = makeBridge({
    connections: [connection({ id: 'c1', name: 'Local' })],
  })
  const renderer = createRenderer({ bridge })
  await renderer.flush()
  const doc = renderer.document
  const settings = doc.getElementById('settings')!
  const action = doc.getElementById('action-dialog')!
  const list = doc.getElementById('connection-list')!
  expect(settings.open).toBe(false)
  await doc.getElementById('open-settings')!.click()
  expect(settings.open).toBe(true)

  let attempts = 0
  bridge.removeConnection = async () => {
    attempts += 1
    throw new Error('Could not remove the OS credential; unlock the store and retry')
  }

  await findButton(list, 'Remove').click()
  expect(action.open).toBe(true)
  expect(attempts).toBe(0)

  await doc.getElementById('action-confirm')!.click()
  await renderer.flush()
  expect(attempts).toBe(1)
  expect(action.open).toBe(true)
  expect(settings.open).toBe(true)
  expect(doc.getElementById('action-error')!.hidden).toBe(false)
  expect(norm(doc.getElementById('action-error'))).toContain(
    'Could not remove the OS credential',
  )
  expect(doc.getElementById('action-confirm')!.disabled).toBe(false)
  expect(norm(doc.getElementById('action-confirm'))).toBe('Remove')
  expect(norm(list)).toContain('Local')

  await doc.getElementById('action-cancel')!.click()
  expect(action.open).toBe(false)
  expect(settings.open).toBe(true)
  expect(norm(list)).toContain('Local')
})

test('adds a local provider without an API key', async () => {
  const bridge = makeBridge()
  const renderer = createRenderer({ bridge })
  await renderer.flush()
  const doc = renderer.document
  const settings = doc.getElementById('settings')!
  expect(settings.open).toBe(true)
  const keyField = doc.getElementById('field-key')!
  expect(keyField.placeholder).toBe('Leave blank for local servers')

  doc.getElementById('field-name')!.value = 'Local Ollama'
  doc.getElementById('field-model')!.value = 'qwen2.5-coder:32b'
  doc.getElementById('field-base-url')!.value = 'http://127.0.0.1:11434/v1'
  keyField.value = '   '
  await doc.getElementById('connection-form')!.requestSubmit()
  await renderer.flush()

  expect(bridge.calls.addConnection?.[0]).toMatchObject({
    name: 'Local Ollama',
    provider: 'openai-compatible',
    model: 'qwen2.5-coder:32b',
    baseUrl: 'http://127.0.0.1:11434/v1',
    apiKey: 'local',
  })
  expect(settings.open).toBe(false)
  expect(norm(doc.getElementById('connection-list'))).toContain('Local Ollama')

  await doc.getElementById('open-settings')!.click()
  expect(keyField.placeholder).toBe('Leave blank for local servers')
  doc.getElementById('field-provider')!.value = 'openrouter'
  await fire(doc.getElementById('field-provider')!, { type: 'change' })
  expect(keyField.placeholder).toBe('sk-…')
  doc.getElementById('field-provider')!.value = 'openai-compatible'
  await fire(doc.getElementById('field-provider')!, { type: 'change' })
  expect(keyField.placeholder).toBe('Leave blank for local servers')
})

test('remembers the selected provider and tells same-model providers apart', async () => {
  const bridge = makeBridge({
    connections: [
      connection({ id: 'c1', name: 'Ollama', model: 'qwen' }),
      connection({ id: 'c2', name: 'LM Studio', model: 'qwen' }),
    ],
  })
  const renderer = createRenderer({
    bridge,
    localStorage: { 'turbocode.cwd': 'C:/workspace' },
  })
  await renderer.flush()
  const doc = renderer.document
  const select = doc.getElementById('connection-select')!
  expect(select.querySelectorAll('option').map((option) => norm(option))).toEqual([
    'Ollama · qwen',
    'LM Studio · qwen',
  ])
  expect(select.value).toBe('c1')
  expect(renderer.storage.getItem('turbocode.connection')).toBe('c1')

  select.value = 'c2'
  await fire(select, { type: 'change' })
  expect(renderer.storage.getItem('turbocode.connection')).toBe('c2')

  const restarted = createRenderer({
    bridge,
    localStorage: {
      'turbocode.cwd': 'C:/workspace',
      'turbocode.connection': renderer.storage.getItem('turbocode.connection')!,
    },
  })
  await restarted.flush()
  expect(restarted.document.getElementById('connection-select')!.value).toBe('c2')

  const stale = createRenderer({
    bridge,
    localStorage: {
      'turbocode.cwd': 'C:/workspace',
      'turbocode.connection': 'removed-provider',
    },
  })
  await stale.flush()
  expect(stale.document.getElementById('connection-select')!.value).toBe('c1')
  expect(stale.storage.getItem('turbocode.connection')).toBe('c1')
})

test('renders tool cards and diffs and keeps the diff after a result', async () => {
  const seen: Record<string, any> = {}
  let doc!: ReturnType<typeof createRenderer>['document']
  const bridge = makeBridge({
    connections: [connection()],
    runTurn: async (input, emit) => {
      emit({ type: 'turn-start', threadId: 't_new', agentId: 'base3' })
      emit({
        type: 'event',
        event: {
          type: 'tool_call',
          toolCallId: 'call-1',
          toolName: 'write_file',
          input: {
            path: 'src/app.ts',
            instructions: 'Create the file.',
            content: 'export const value = 2\n',
          },
        },
      })
      emit({
        type: 'event',
        event: {
          type: 'tool_result',
          toolCallId: 'call-1',
          toolName: 'write_file',
          output: [
            {
              type: 'json',
              value: { file: 'src/app.ts', message: 'Created file successfully.' },
            },
          ],
        },
      })
      emit({
        type: 'event',
        event: {
          type: 'tool_call',
          toolCallId: 'call-2',
          toolName: 'str_replace',
          input: {
            path: 'src/app.ts',
            replacements: [
              {
                oldString: 'const a = 1\nconst b = 2\nconst c = 3',
                newString: 'const a = 1\nconst B = 2\nconst c = 3',
              },
            ],
          },
        },
      })
      emit({
        type: 'event',
        event: {
          type: 'tool_result',
          toolCallId: 'call-2',
          toolName: 'str_replace',
          output: [
            {
              type: 'json',
              value: {
                file: 'src/app.ts',
                message: 'String replace applied successfully.',
              },
            },
          ],
        },
      })
      emit({
        type: 'event',
        event: {
          type: 'tool_call',
          toolCallId: 'call-3',
          toolName: 'read_files',
          input: { paths: ['src/app.ts'] },
        },
      })
      emit({
        type: 'event',
        event: {
          type: 'tool_result',
          toolCallId: 'call-3',
          toolName: 'read_files',
          output: [{ type: 'json', value: { files: 1 } }],
        },
      })
      emit({
        type: 'usage',
        usage: {
          inputTokens: 3700,
          outputTokens: 200,
          totalTokens: 3900,
          isRoot: true,
        },
      })
      seen.meterAtUsage = {
        left: doc.getElementById('context-left')!.textContent,
        fill: doc.getElementById('context-fill')!.className,
        detail: doc.getElementById('context-detail')!.textContent,
      }
      emit({ type: 'compaction-start', trigger: 'context_limit' })
      seen.pending = norm(doc.getElementById('transcript'))
      emit({
        type: 'compaction',
        data: { trigger: 'context_limit', thresholdTokens: 3600, preTokens: 3700 },
      })
      seen.pendingAfterReceipt = doc
        .getElementById('transcript')!
        .querySelectorAll('.system-note')
        .map((node) => norm(node))
      emit({ type: 'compaction-end' })
      emit({ type: 'text-delta', text: 'Changed the file.' })
      emit({
        type: 'turn-end',
        threadId: 't_new',
        output: { type: 'lastMessage', value: [] },
      })
      return {
        threadId: 't_new',
        output: { type: 'lastMessage', value: [] },
        contextTokens: 1500,
      }
    },
  })
  const renderer = createRenderer({
    bridge,
    localStorage: { 'turbocode.cwd': 'C:/workspace' },
  })
  doc = renderer.document
  await renderer.flush()

  doc.getElementById('prompt')!.value = 'Update the file'
  await doc.getElementById('composer')!.requestSubmit()
  await renderer.flush(40)

  const transcript = doc.getElementById('transcript')!
  expect(norm(transcript.querySelector('.turn.user .bubble'))).toBe(
    'Update the file',
  )
  expect(bridge.calls.runTurn?.[0]).toMatchObject({
    prompt: 'Update the file',
    cwd: 'C:/workspace',
    connectionId: 'c1',
  })

  const cards = transcript.querySelectorAll('.tool')
  expect(cards).toHaveLength(3)
  const cardFor = (name: string) => {
    const found = cards.find(
      (card) => norm(card.querySelector('.tool-name')) === name,
    )
    if (!found) throw new Error(`Missing tool card: ${name}`)
    return found
  }

  const writeCard = cardFor('write_file')
  expect(norm(writeCard.querySelector('.tool-target'))).toBe('src/app.ts')
  expect(writeCard.classList.contains('edit')).toBe(true)
  expect(writeCard.classList.contains('ok')).toBe(true)
  expect(norm(writeCard.querySelector('.diff-counts'))).toBe('+1 −0')
  expect(
    writeCard.querySelectorAll('.diff-row.add').some((row) =>
      norm(row).includes('export const value = 2'),
    ),
  ).toBe(true)
  const writeResult = writeCard.querySelector('.tool-result')!
  expect(writeResult.hidden).toBe(false)
  expect(norm(writeResult)).toContain('Created file successfully.')
  expect(writeCard.querySelectorAll('.diff-row').length).toBeGreaterThan(0)

  const replaceCard = cardFor('str_replace')
  expect(replaceCard.classList.contains('ok')).toBe(true)
  expect(norm(replaceCard.querySelector('.diff-counts'))).toBe('+1 −1')
  expect(
    replaceCard.querySelectorAll('.diff-row.remove').some((row) =>
      norm(row).includes('const b = 2'),
    ),
  ).toBe(true)
  expect(
    replaceCard.querySelectorAll('.diff-row.add').some((row) =>
      norm(row).includes('const B = 2'),
    ),
  ).toBe(true)
  const replaceResult = replaceCard.querySelector('.tool-result')!
  expect(replaceResult.hidden).toBe(false)
  expect(norm(replaceResult)).toContain('String replace applied successfully.')
  expect(replaceCard.querySelectorAll('.diff-row').length).toBeGreaterThan(0)

  const readCard = cardFor('read_files')
  expect(readCard.classList.contains('ok')).toBe(true)
  expect(norm(readCard.querySelector('.tool-body'))).toContain('"files": 1')
  expect(readCard.classList.contains('open')).toBe(false)
  await readCard.querySelector('.tool-head')!.click()
  expect(readCard.classList.contains('open')).toBe(true)

  expect(norm(transcript)).toContain('Changed the file.')
  expect(transcript.querySelector('.agent-text')).not.toBeNull()

  const contextCard = transcript.querySelector('.context-card')!
  expect(norm(contextCard.querySelector('.context-card-title'))).toBe(
    'Older history shortened',
  )
  expect(norm(contextCard.querySelector('.context-card-detail'))).toContain(
    'reached the context limit',
  )
  expect(norm(contextCard.querySelector('.context-card-detail'))).toContain(
    'About 3.7k tokens were in use before.',
  )
  expect(seen.pending).toContain(
    'Shortening older history to stay inside the context window',
  )
  expect(seen.pendingAfterReceipt).toHaveLength(0)
  expect(seen.meterAtUsage).toEqual({
    left: '2.1k left',
    fill: 'context-fill warn',
    detail: '3.9k of 6k used (65%)',
  })
  expect(doc.getElementById('context-left')!.textContent).toBe('4.5k left')
  expect(doc.getElementById('context-detail')!.textContent).toBe(
    '1.5k of 6k used (25%)',
  )
  expect(doc.getElementById('context-fill')!.className).toBe('context-fill')
})

test('renderDiff compares changed lines with context and counts', () => {
  const renderer = createRenderer({ bridge: makeBridge() })
  const window = renderer.window
  expect(window.renderDiff('same\nlines', 'same\nlines')).toBeNull()
  expect(window.renderDiff('same\nlines\n', 'same\nlines')).toBeNull()

  const diff = window.renderDiff(
    'one\ntwo\nthree\nfour\nfive',
    'one\ntwo\nTHREE\nfour\nfive',
  )
  expect(diff.added).toBe(1)
  expect(diff.removed).toBe(1)
  const rows = diff.fragment.children.map((row: ElementNode) => ({
    kind: row.className,
    number: norm(row.querySelector('.diff-number')),
    sign: norm(row.querySelector('.diff-sign')),
    text: norm(row.querySelector('.diff-text')),
  }))
  expect(rows).toEqual([
    { kind: 'diff-row context', number: '1', sign: '', text: 'one' },
    { kind: 'diff-row context', number: '2', sign: '', text: 'two' },
    { kind: 'diff-row remove', number: '3', sign: '−', text: 'three' },
    { kind: 'diff-row add', number: '3', sign: '+', text: 'THREE' },
    { kind: 'diff-row context', number: '4', sign: '', text: 'four' },
    { kind: 'diff-row context', number: '5', sign: '', text: 'five' },
  ])
  const created = window.renderDiff('', 'new line\n')
  expect(created).not.toBeNull()
  expect(created.added).toBe(1)
  expect(created.removed).toBe(0)
  const fragment = window.renderDiff(
    Array.from({ length: 240 }, (_, i) => `line ${i}`).join('\n'),
    Array.from({ length: 240 }, (_, i) => `changed ${i}`).join('\n'),
  )
  expect(fragment.added).toBe(240)
  expect(fragment.removed).toBe(240)
  const more = fragment.fragment.children.find(
    (child: unknown) =>
      child instanceof ElementNode && child.className.includes('diff-more'),
  )
  expect(norm(more)).toContain('20 more changed lines not shown')
})

test('history lists saved conversations, reopens one, and shows an interrupted turn', async () => {
  const threads: Thread[] = [
    {
      id: 't1',
      title: 'First task',
      createdAt: now,
      updatedAt: now,
      messageCount: 3,
      interrupted: false,
    },
    {
      id: 't2',
      title: 'Stuck task',
      createdAt: now,
      updatedAt: now,
      messageCount: 3,
      interrupted: true,
    },
  ]
  const bridge = makeBridge({
    connections: [connection()],
    threads,
    loaded: {
      t1: {
        interrupted: false,
        contextTokens: 1000,
        runState: {
          traceSessionId: 'trace-1',
          output: { type: 'lastMessage', value: [] },
          sessionState: {
            mainAgentState: {
              messageHistory: [
                {
                  role: 'user',
                  content: [
                    { type: 'text', text: 'Hello there' },
                    { type: 'image', image: pngBase64, mediaType: 'image/png' },
                  ],
                },
                {
                  role: 'assistant',
                  content: [{ type: 'text', text: 'Hi back' }],
                },
                {
                  role: 'assistant',
                  content: [
                    {
                      type: 'tool-call',
                      toolName: 'read_files',
                      input: { paths: ['a.ts'] },
                    },
                  ],
                },
              ],
            },
          },
        },
      },
      t2: {
        interrupted: true,
        contextTokens: 2000,
        runState: {
          traceSessionId: 'trace-2',
          output: {
            type: 'error',
            message:
              'The session ended before this response completed. Partial progress has been preserved.',
          },
          sessionState: {
            mainAgentState: {
              messageHistory: [
                {
                  role: 'user',
                  content: [{ type: 'text', text: 'Fix checkout' }],
                },
                {
                  role: 'assistant',
                  content: [{ type: 'text', text: 'Found the guard.' }],
                },
                {
                  role: 'user',
                  content: [
                    {
                      type: 'text',
                      text: '<system>The session ended before this response completed. Partial progress has been preserved.</system>',
                    },
                  ],
                },
              ],
            },
          },
        },
      },
    },
  })
  const renderer = createRenderer({
    bridge,
    localStorage: { 'turbocode.cwd': 'C:/workspace' },
  })
  await renderer.flush()
  const doc = renderer.document
  const list = doc.getElementById('thread-list')!
  let items = list.querySelectorAll('li')
  expect(items).toHaveLength(2)
  const first = items.find((item) => norm(item).includes('First task'))!
  const second = items.find((item) => norm(item).includes('Stuck task'))!
  expect(norm(first.querySelector('.thread-flag'))).toBe('')
  expect(norm(second.querySelector('.thread-flag'))).toBe('Interrupted')

  await first.querySelector('.thread-title')!.click()
  await renderer.flush()
  items = list.querySelectorAll('li')
  expect(
    items.find((item) => norm(item).includes('First task'))!.className,
  ).toContain('active')
  let transcript = doc.getElementById('transcript')!
  const firstBubble = transcript.querySelector('.turn.user .bubble')!
  expect(norm(firstBubble)).toBe('Hello there')
  expect(firstBubble.querySelector('.bubble-text')!.textContent).toBe('Hello there')
  const savedImage = firstBubble.querySelector('.bubble-image')!
  expect(savedImage.src).toBe(`data:image/png;base64,${pngBase64}`)
  expect(savedImage.alt).toBe('Attached image 1')
  expect(norm(transcript)).toContain('Hi back')
  expect(norm(transcript.querySelector('.tool-name'))).toBe('read_files')
  expect(doc.getElementById('context-left')!.textContent).toBe('5k left')
  expect(doc.getElementById('context-detail')!.textContent).toBe(
    '1k of 6k used (17%)',
  )

  await second.querySelector('.thread-title')!.click()
  await renderer.flush()
  transcript = doc.getElementById('transcript')!
  expect(norm(transcript.querySelector('.turn.user .bubble'))).toBe('Fix checkout')
  expect(norm(transcript)).toContain('Found the guard.')
  const interrupted = transcript.querySelector('.interrupted-card')!
  expect(norm(interrupted.querySelector('.interrupted-title'))).toBe(
    'Turn interrupted',
  )
  expect(norm(transcript)).not.toContain('<system>')
  const continueButton = transcript.querySelector('.continue-button')!
  await continueButton.click()
  expect(doc.getElementById('prompt')!.value).toBe(
    'Continue from where you left off.',
  )
  expect(doc.activeElement).toBe(doc.getElementById('prompt'))
  expect(doc.getElementById('context-left')!.textContent).toBe('4k left')

  const action = doc.getElementById('action-dialog')!
  expect(renderer.window.prompt).toBeUndefined()
  expect(renderer.window.confirm).toBeUndefined()

  const rename = second.querySelectorAll('.thread-actions button')[0]!
  await rename.click()
  expect(action.open).toBe(true)
  expect(norm(doc.getElementById('action-title'))).toBe('Rename conversation')
  expect(doc.getElementById('action-input-field')!.hidden).toBe(false)
  expect(doc.getElementById('action-input')!.value).toBe('Stuck task')
  expect(norm(doc.getElementById('action-confirm'))).toBe('Rename')

  doc.getElementById('action-input')!.value = '   '
  await doc.getElementById('action-confirm')!.click()
  await renderer.flush()
  expect(bridge.calls.renameThread).toBeUndefined()
  expect(action.open).toBe(true)
  expect(doc.getElementById('action-error')!.hidden).toBe(false)
  expect(norm(doc.getElementById('action-error'))).toBe(
    'Enter a title for this conversation.',
  )

  doc.getElementById('action-input')!.value = 'Renamed'
  await doc.getElementById('action-confirm')!.click()
  await renderer.flush()
  expect(bridge.calls.renameThread?.[0]).toEqual({
    threadId: 't2',
    title: 'Renamed',
  })
  expect(action.open).toBe(false)
  expect(norm(list)).toContain('Renamed')

  const deleteButton = list.querySelectorAll('li')[1]!.querySelectorAll(
    '.thread-actions button',
  )[1]!
  await deleteButton.click()
  await renderer.flush()
  expect(bridge.calls.removeThread).toBeUndefined()
  expect(action.open).toBe(true)
  expect(norm(doc.getElementById('action-title'))).toBe('Delete conversation')
  expect(norm(doc.getElementById('action-message'))).toContain('Renamed')
  expect(norm(doc.getElementById('action-confirm'))).toBe('Delete')

  await doc.getElementById('action-cancel')!.click()
  expect(action.open).toBe(false)
  expect(bridge.calls.removeThread).toBeUndefined()

  await deleteButton.click()
  await renderer.flush()
  await doc.getElementById('action-confirm')!.click()
  await renderer.flush()
  expect(bridge.calls.removeThread?.[0]).toEqual({ threadId: 't2' })
  expect(action.open).toBe(false)
})

test('replays saved tool results, failures and ask_user answers when reopening a conversation', async () => {
  const bridge = makeBridge({
    connections: [connection()],
    threads: [
      {
        id: 't_results',
        title: 'Saved results',
        createdAt: now,
        updatedAt: now,
        messageCount: 9,
      },
    ],
    loaded: {
      t_results: {
        interrupted: false,
        runState: {
          output: { type: 'lastMessage', value: [] },
          sessionState: {
            mainAgentState: {
              messageHistory: [
                {
                  role: 'user',
                  content: [{ type: 'text', text: 'Run and edit' }],
                },
                {
                  role: 'assistant',
                  content: [
                    {
                      type: 'tool-call',
                      toolCallId: 'tc-run',
                      toolName: 'run_terminal_command',
                      input: { command: 'echo hi' },
                    },
                    {
                      type: 'tool-call',
                      toolCallId: 'tc-write',
                      toolName: 'write_file',
                      input: {
                        path: 'src/app.ts',
                        instructions: 'Create the file.',
                        content: 'export const value = 1\n',
                      },
                    },
                    {
                      type: 'tool-call',
                      toolCallId: 'tc-fail',
                      toolName: 'str_replace',
                      input: {
                        path: 'src/app.ts',
                        replacements: [
                          { oldString: 'missing', newString: 'other' },
                        ],
                      },
                    },
                    {
                      type: 'tool-call',
                      toolCallId: 'tc-ask',
                      toolName: 'ask_user',
                      input: {
                        questions: [
                          {
                            header: 'Auth',
                            question: 'Which auth method?',
                            options: [{ label: 'JWT' }, { label: 'Session' }],
                          },
                        ],
                      },
                    },
                    {
                      type: 'tool-call',
                      toolCallId: 'tc-skip',
                      toolName: 'ask_user',
                      input: {
                        questions: [
                          {
                            question: 'Continue?',
                            options: [{ label: 'Yes' }, { label: 'No' }],
                          },
                        ],
                      },
                    },
                  ],
                },
                {
                  role: 'tool',
                  toolCallId: 'tc-run',
                  toolName: 'run_terminal_command',
                  content: [
                    {
                      type: 'json',
                      value: {
                        command: 'echo hi',
                        stdout: 'hi there\n',
                        stderr: '',
                        exitCode: 0,
                      },
                    },
                  ],
                },
                {
                  role: 'tool',
                  toolCallId: 'tc-write',
                  toolName: 'write_file',
                  content: [
                    {
                      type: 'json',
                      value: {
                        file: 'src/app.ts',
                        message: 'Created file successfully.',
                      },
                    },
                  ],
                },
                {
                  role: 'tool',
                  toolCallId: 'tc-fail',
                  toolName: 'str_replace',
                  content: [
                    {
                      type: 'json',
                      value: {
                        file: 'src/app.ts',
                        errorMessage: 'The old string was not found in src/app.ts',
                      },
                    },
                  ],
                },
                {
                  role: 'tool',
                  toolCallId: 'tc-ask',
                  toolName: 'ask_user',
                  content: [
                    {
                      type: 'json',
                      value: {
                        answers: [
                          { questionIndex: 0, selectedOption: 'Session' },
                        ],
                      },
                    },
                  ],
                },
                {
                  role: 'tool',
                  toolCallId: 'tc-skip',
                  toolName: 'ask_user',
                  content: [{ type: 'json', value: { skipped: true } }],
                },
                {
                  role: 'assistant',
                  content: [{ type: 'text', text: 'Finished.' }],
                },
              ],
            },
          },
        },
      },
    },
  })
  const renderer = createRenderer({
    bridge,
    localStorage: { 'turbocode.cwd': 'C:/workspace' },
  })
  await renderer.flush()
  const doc = renderer.document
  await doc.getElementById('thread-list')!.querySelector('.thread-title')!.click()
  await renderer.flush()
  const transcript = doc.getElementById('transcript')!
  const cards = transcript.querySelectorAll('.tool')
  expect(cards).toHaveLength(3)
  const cardFor = (name: string) =>
    cards.find((card) => norm(card.querySelector('.tool-name')) === name)!

  const runCard = cardFor('run_terminal_command')
  expect(runCard.classList.contains('ok')).toBe(true)
  expect(runCard.classList.contains('failed')).toBe(false)
  expect(norm(runCard.querySelector('.tool-body'))).toContain('hi there')

  const writeCard = cardFor('write_file')
  expect(writeCard.classList.contains('ok')).toBe(true)
  expect(writeCard.querySelector('.tool-result')!.hidden).toBe(false)
  expect(norm(writeCard.querySelector('.tool-result'))).toContain(
    'Created file successfully.',
  )
  expect(writeCard.querySelectorAll('.diff-row').length).toBeGreaterThan(0)

  const failCard = cardFor('str_replace')
  expect(failCard.classList.contains('failed')).toBe(true)
  expect(failCard.classList.contains('ok')).toBe(false)
  expect(norm(failCard.querySelector('.tool-result'))).toContain(
    'The old string was not found in src/app.ts',
  )
  expect(failCard.querySelector('.tool-result')!.hidden).toBe(false)
  expect(failCard.querySelector('.tool-state')!.title).toBe('Failed')

  const askCards = transcript.querySelectorAll('.ask-user-card')
  expect(askCards).toHaveLength(2)
  expect(norm(askCards[0])).toContain('Answers sent')
  expect(norm(askCards[0].querySelector('.ask-summary'))).toContain('Q1: Session')
  expect(norm(askCards[1])).toContain('Question skipped')
  expect(norm(askCards[1].querySelector('.ask-summary'))).toContain('Skipped')
  expect(norm(transcript)).toContain('Finished.')
})

test('restores a conversation folder on open and blocks changing the folder during a turn', async () => {
  let releaseTurn: (() => void) | null = null
  const bridge = makeBridge({
    connections: [connection()],
    threads: [
      {
        id: 't_folder',
        title: 'Old project work',
        cwd: 'C:/old-project',
        createdAt: now,
        updatedAt: now,
        messageCount: 1,
      },
    ],
    loaded: {
      t_folder: {
        interrupted: false,
        cwd: 'C:/old-project',
        runState: {
          output: { type: 'lastMessage', value: [] },
          sessionState: {
            mainAgentState: {
              messageHistory: [
                { role: 'user', content: [{ type: 'text', text: 'Earlier work' }] },
              ],
            },
          },
        },
      },
    },
    chooseDirectory: 'C:/other-project',
    runTurn: async (input, emit) => {
      emit({ type: 'turn-start', threadId: 't_folder', agentId: 'base3' })
      emit({ type: 'text-delta', text: 'Working.' })
      await new Promise<void>((resolve) => {
        releaseTurn = resolve
      })
      emit({
        type: 'turn-end',
        threadId: 't_folder',
        output: { type: 'lastMessage', value: [] },
      })
      return {
        threadId: 't_folder',
        output: { type: 'lastMessage', value: [] },
      }
    },
  })
  const renderer = createRenderer({
    bridge,
    localStorage: { 'turbocode.cwd': 'C:/workspace' },
  })
  await renderer.flush()
  const doc = renderer.document
  await doc.getElementById('thread-list')!.querySelector('.thread-title')!.click()
  await renderer.flush()
  expect(doc.getElementById('project-name')!.textContent).toBe('old-project')
  expect(doc.getElementById('project-chip')!.title).toBe('C:/old-project')
  expect(renderer.storage.getItem('turbocode.cwd')).toBe('C:/old-project')

  const prompt = doc.getElementById('prompt')!
  prompt.value = 'Continue here'
  await doc.getElementById('composer')!.requestSubmit()
  await renderer.flush(40)
  expect(bridge.calls.runTurn?.[0]?.cwd).toBe('C:/old-project')

  await doc.getElementById('project-chip')!.click()
  await renderer.flush()
  expect(bridge.calls.chooseDirectory).toBeUndefined()
  expect(norm(doc.getElementById('transcript'))).toContain(
    'Stop the turn before changing the folder.',
  )

  releaseTurn?.()
  await renderer.flush(40)
})

test('boots the interface when conversation history fails to load', async () => {
  const bridge = makeBridge({
    connections: [connection()],
    listThreads: async () => {
      throw new Error('History storage is unreadable')
    },
  })
  const renderer = createRenderer({
    bridge,
    localStorage: { 'turbocode.cwd': 'C:/workspace' },
  })
  await renderer.flush()
  const doc = renderer.document
  expect(doc.getElementById('prompt')).not.toBeNull()
  expect(doc.getElementById('status')!.textContent).toBe('Ready')
  expect(norm(doc.getElementById('transcript'))).toContain('What should we build?')
  expect(doc.getElementById('settings')!.open).toBe(false)
})

test('pastes an image into the composer, previews it and sends an image-only turn', async () => {
  const bridge = makeBridge({ connections: [connection()] })
  const renderer = createRenderer({
    bridge,
    localStorage: { 'turbocode.cwd': 'C:/workspace' },
  })
  await renderer.flush()
  const doc = renderer.document
  const promptBox = doc.getElementById('prompt')!
  const previews = doc.getElementById('image-previews')!
  expect(previews.hidden).toBe(true)

  const textPaste = {
    type: 'paste',
    prevented: false,
    preventDefault() {
      this.prevented = true
    },
    clipboardData: {
      items: [{ kind: 'string', type: 'text/plain' }],
      files: [],
    },
  }
  await fire(promptBox, textPaste)
  expect(textPaste.prevented).toBe(false)
  expect(previews.hidden).toBe(true)

  const png = fakeFile('screen.png', 'image/png')
  await fire(promptBox, {
    type: 'paste',
    prevented: false,
    preventDefault() {
      this.prevented = true
    },
    clipboardData: {
      items: [
        { kind: 'file', type: 'image/png', getAsFile: () => png },
      ],
      files: [],
    },
  })
  await renderer.flush()
  expect(previews.hidden).toBe(false)
  expect(previews.querySelectorAll('.image-preview')).toHaveLength(1)
  const thumb = previews.querySelector('.image-thumb')!
  expect(thumb.src).toBe(`data:image/png;base64,${pngBase64}`)
  expect(thumb.alt).toBe('screen.png')
  expect(previews.querySelector('.image-remove')!.title).toBe(
    'Remove screen.png',
  )

  await previews.querySelector('.image-remove')!.click()
  expect(previews.hidden).toBe(true)
  expect(previews.querySelectorAll('.image-preview')).toHaveLength(0)

  await fire(promptBox, {
    type: 'paste',
    prevented: false,
    preventDefault() {
      this.prevented = true
    },
    clipboardData: {
      items: [
        { kind: 'file', type: 'image/png', getAsFile: () => png },
      ],
      files: [],
    },
  })
  await renderer.flush()
  expect(previews.querySelectorAll('.image-preview')).toHaveLength(1)

  await doc.getElementById('composer')!.requestSubmit()
  await renderer.flush(40)
  expect(bridge.calls.runTurn?.[0]).toMatchObject({
    prompt: 'See attached image(s)',
    cwd: 'C:/workspace',
    connectionId: 'c1',
    images: [{ data: pngBase64, mediaType: 'image/png', name: 'screen.png' }],
  })
  expect(previews.hidden).toBe(true)
  expect(promptBox.value).toBe('')
  const transcript = doc.getElementById('transcript')!
  const bubble = transcript.querySelector('.turn.user .bubble')!
  expect(bubble.querySelector('.bubble-text')!.textContent).toBe(
    'See attached image(s)',
  )
  const sentImage = bubble.querySelector('.bubble-image')!
  expect(sentImage.src).toBe(`data:image/png;base64,${pngBase64}`)
  expect(sentImage.alt).toBe('screen.png')
  expect(norm(transcript)).toContain('Finished.')
})

test('attaches image files from the composer button through the preview and limit path', async () => {
  const bridge = makeBridge({ connections: [connection()] })
  const renderer = createRenderer({
    bridge,
    localStorage: { 'turbocode.cwd': 'C:/workspace' },
  })
  await renderer.flush()
  const doc = renderer.document
  const bar = doc.querySelector('.composer-bar')!
  const attach = doc.getElementById('attach-image')!
  const picker = doc.getElementById('image-picker')!
  const previews = doc.getElementById('image-previews')!
  expect(attach).not.toBeNull()
  expect(attach.type).toBe('button')
  expect(attach.title).toBe('Attach images')
  expect(attach.getAttribute('aria-label')).toBe('Attach images')
  expect(picker.tagName).toBe('INPUT')
  expect(picker.type).toBe('file')
  expect(picker.getAttribute('accept')).toBe(
    'image/png,image/jpeg,image/gif,image/webp',
  )
  expect(picker.hasAttribute('multiple')).toBe(true)
  const ids = bar.querySelectorAll('button').map((button) => button.id)
  expect(ids.indexOf('attach-image')).toBe(ids.indexOf('send') - 1)

  let opened = 0
  ;(picker as any).click = async () => {
    opened += 1
  }
  await attach.click()
  expect(opened).toBe(1)

  const textFile = fakeFile('notes.txt', 'text/plain')
  picker.value = 'notes.txt'
  picker.files = [textFile]
  await fire(picker, { type: 'change' })
  await renderer.flush()
  expect(picker.value).toBe('')
  expect(norm(doc.getElementById('transcript'))).toContain(
    'Only PNG, JPEG, GIF and WebP images can be attached.',
  )
  expect(previews.hidden).toBe(true)

  const png = fakeFile('picked.png', 'image/png')
  picker.value = 'picked.png'
  picker.files = [png]
  await fire(picker, { type: 'change' })
  await renderer.flush()
  expect(picker.value).toBe('')
  expect(previews.hidden).toBe(false)
  expect(previews.querySelectorAll('.image-preview')).toHaveLength(1)
  expect(previews.querySelector('.image-thumb')!.src).toBe(
    `data:image/png;base64,${pngBase64}`,
  )
  expect(previews.querySelector('.image-thumb')!.alt).toBe('picked.png')
  expect(previews.querySelector('.image-remove')!.title).toBe('Remove picked.png')

  picker.value = 'picked.png'
  picker.files = [png]
  await fire(picker, { type: 'change' })
  await renderer.flush()
  expect(previews.querySelectorAll('.image-preview')).toHaveLength(2)

  const extras = Array.from({ length: 9 }, (_, index) =>
    fakeFile(`extra-${index}.png`, 'image/png'),
  )
  picker.value = 'extras'
  picker.files = extras
  await fire(picker, { type: 'change' })
  await renderer.flush()
  expect(previews.querySelectorAll('.image-preview')).toHaveLength(10)
  expect(norm(doc.getElementById('transcript'))).toContain(
    'A message can include at most 10 images.',
  )

  await doc.getElementById('composer')!.requestSubmit()
  await renderer.flush(40)
  expect(bridge.calls.runTurn?.[0]).toMatchObject({
    prompt: 'See attached image(s)',
    cwd: 'C:/workspace',
    connectionId: 'c1',
  })
  expect(bridge.calls.runTurn?.[0]?.images).toHaveLength(10)
  expect(bridge.calls.runTurn?.[0]?.images[0]).toEqual({
    data: pngBase64,
    mediaType: 'image/png',
    name: 'picked.png',
  })
  expect(previews.hidden).toBe(true)
})

test('drops images onto the window with an overlay and keeps them on a failed send', async () => {
  const bridge = makeBridge({ connections: [connection()] })
  const renderer = createRenderer({
    bridge,
    localStorage: { 'turbocode.cwd': 'C:/workspace' },
  })
  await renderer.flush()
  const doc = renderer.document
  const overlay = doc.getElementById('drop-overlay')!
  const previews = doc.getElementById('image-previews')!
  expect(overlay.hidden).toBe(true)

  const textFile = fakeFile('notes.txt', 'text/plain')
  await fire(doc, {
    type: 'drop',
    prevented: false,
    preventDefault() {
      this.prevented = true
    },
    dataTransfer: { types: ['Files'], files: [textFile] },
  })
  await renderer.flush()
  expect(norm(doc.getElementById('transcript'))).toContain(
    'Only PNG, JPEG, GIF and WebP images can be attached.',
  )
  expect(previews.hidden).toBe(true)

  const dragEnter = {
    type: 'dragenter',
    prevented: false,
    preventDefault() {
      this.prevented = true
    },
    dataTransfer: { types: ['Files'], files: [] as any[] },
  }
  await fire(doc, dragEnter)
  expect(overlay.hidden).toBe(false)
  expect(dragEnter.prevented).toBe(true)

  const dragOver = {
    type: 'dragover',
    prevented: false,
    preventDefault() {
      this.prevented = true
    },
    dataTransfer: { types: ['Files'], files: [], dropEffect: '' },
  }
  await fire(doc, dragOver)
  expect(dragOver.prevented).toBe(true)
  expect(dragOver.dataTransfer.dropEffect).toBe('copy')

  await fire(doc, {
    type: 'dragleave',
    dataTransfer: { types: ['Files'], files: [] },
  })
  expect(overlay.hidden).toBe(true)

  await fire(doc, {
    type: 'dragenter',
    prevented: false,
    preventDefault() {
      this.prevented = true
    },
    dataTransfer: { types: ['Files'], files: [] },
  })
  const jpeg = fakeFile('error.jpg', 'image/jpeg', jpegBytes)
  const drop = {
    type: 'drop',
    prevented: false,
    preventDefault() {
      this.prevented = true
    },
    dataTransfer: { types: ['Files'], files: [jpeg, textFile] },
  }
  await fire(doc, drop)
  await renderer.flush()
  expect(drop.prevented).toBe(true)
  expect(overlay.hidden).toBe(true)
  expect(previews.hidden).toBe(false)
  expect(previews.querySelectorAll('.image-preview')).toHaveLength(1)
  expect(previews.querySelector('.image-thumb')!.src).toBe(
    `data:image/jpeg;base64,${jpegBase64}`,
  )

  bridge.runTurn = async () => {
    throw new Error('Endpoint unreachable.')
  }
  const promptBox = doc.getElementById('prompt')!
  promptBox.value = 'What is this error?'
  await doc.getElementById('composer')!.requestSubmit()
  await renderer.flush(40)
  expect(norm(doc.getElementById('transcript'))).toContain(
    'Endpoint unreachable.',
  )
  expect(previews.hidden).toBe(false)
  expect(previews.querySelectorAll('.image-preview')).toHaveLength(1)
  expect(promptBox.value).toBe('What is this error?')
})

test('checkpoints list shows changed files and undo calls the bridge', async () => {
  const bridge = makeBridge({
    connections: [connection()],
    threads: [
      {
        id: 't1',
        title: 'Checkpoint thread',
        createdAt: now,
        updatedAt: now,
        messageCount: 2,
      },
    ],
    loaded: {
      t1: {
        interrupted: false,
        runState: {
          output: { type: 'lastMessage', value: [] },
          sessionState: { mainAgentState: { messageHistory: [] } },
        },
      },
    },
    checkpoints: {
      t1: [
        {
          id: 'cp1',
          threadId: 't1',
          createdAt: now,
          prompt: 'Edit app.ts',
          files: [
            { path: 'src/app.ts', change: 'modified' },
            { path: 'src/new.ts', change: 'created' },
          ],
        },
      ],
    },
  })
  const renderer = createRenderer({ bridge })
  await renderer.flush()
  const doc = renderer.document
  await doc
    .getElementById('thread-list')!
    .querySelector('.thread-title')!
    .click()
  await renderer.flush()

  const section = doc.getElementById('checkpoints-section')!
  expect(section.hidden).toBe(false)
  const items = doc.getElementById('checkpoint-list')!.querySelectorAll('.checkpoint')
  expect(items).toHaveLength(1)
  expect(norm(items[0])).toContain('Edit app.ts')
  expect(norm(items[0])).toContain('src/app.ts')
  expect(norm(items[0])).toContain('src/new.ts')
  expect(
    items[0].querySelectorAll('.checkpoint-change').map((node) => norm(node)),
  ).toEqual(['edited', 'new'])

  const fileUndo = items[0]!
    .querySelectorAll('.checkpoint-file')[0]!
    .querySelector('.checkpoint-action')!
  await fileUndo.click()
  await renderer.flush()
  expect(bridge.calls.revertCheckpointFile?.[0]).toEqual({
    checkpointId: 'cp1',
    path: 'src/app.ts',
  })
  expect(norm(doc.getElementById('checkpoint-list'))).toContain('src/new.ts')
  expect(norm(doc.getElementById('checkpoint-list'))).not.toContain('src/app.ts')

  const turnUndo = doc
    .getElementById('checkpoint-list')!
    .querySelector('.checkpoint-head .checkpoint-action')!
  await turnUndo.click()
  await renderer.flush()
  expect(bridge.calls.revertCheckpoint?.[0]).toEqual({ checkpointId: 'cp1' })
  expect(doc.getElementById('checkpoints-section')!.hidden).toBe(true)
})

test('shows an automatic retry status and clears it when output arrives', async () => {
  const seen: Record<string, string> = {}
  let doc!: ReturnType<typeof createRenderer>['document']
  const bridge = makeBridge({
    connections: [connection()],
    runTurn: async (_input, emit) => {
      emit({ type: 'turn-start', threadId: 't_auto', agentId: 'base3' })
      emit({
        type: 'retry',
        threadId: 't_auto',
        attempt: 2,
        maxAttempts: 3,
        message: 'BYOK provider rate limit reached (HTTP 429).',
      })
      seen.status = doc.getElementById('status')!.textContent
      seen.title = doc.getElementById('status')!.title
      emit({ type: 'text-delta', text: 'Back online.' })
      seen.after = doc.getElementById('status')!.textContent
      emit({
        type: 'turn-end',
        threadId: 't_auto',
        output: { type: 'lastMessage', value: [] },
      })
      return {
        threadId: 't_auto',
        output: { type: 'lastMessage', value: [] },
        contextTokens: 100,
      }
    },
  })
  const renderer = createRenderer({
    bridge,
    localStorage: { 'turbocode.cwd': 'C:/workspace' },
  })
  doc = renderer.document
  await renderer.flush()
  doc.getElementById('prompt')!.value = 'Try again'
  await doc.getElementById('composer')!.requestSubmit()
  await renderer.flush(40)
  expect(seen.status).toBe('Retrying (2/3)…')
  expect(seen.title).toContain('rate limit')
  expect(seen.after).toBe('Working…')
  expect(doc.getElementById('status')!.textContent).toBe('Ready')
  expect(doc.getElementById('status')!.title).toBe('')
  expect(norm(doc.getElementById('transcript'))).not.toContain('rate limit')
})

test('a failed turn offers Retry last turn without repeating the prompt', async () => {
  const bridge = makeBridge({
    connections: [connection()],
    runTurn: async (_input, emit) => {
      emit({ type: 'turn-start', threadId: 't_retry', agentId: 'base3' })
      emit({
        type: 'turn-error',
        threadId: 't_retry',
        message: 'Rate limited (HTTP 429).',
        canRetry: true,
      })
      const output = { type: 'error', message: 'Rate limited (HTTP 429).' }
      emit({ type: 'turn-end', threadId: 't_retry', output })
      return { threadId: 't_retry', output }
    },
  })
  const renderer = createRenderer({
    bridge,
    localStorage: { 'turbocode.cwd': 'C:/workspace' },
  })
  await renderer.flush()
  const doc = renderer.document
  doc.getElementById('prompt')!.value = 'Fix the bug'
  await doc.getElementById('composer')!.requestSubmit()
  await renderer.flush(40)

  const transcript = doc.getElementById('transcript')!
  expect(transcript.querySelectorAll('.turn.user')).toHaveLength(1)
  const retryButton = transcript.querySelector('.retry-turn-button')!
  expect(retryButton).not.toBeNull()
  expect(norm(retryButton)).toBe('Retry last turn')
  expect(norm(transcript)).toContain('Rate limited (HTTP 429).')

  await retryButton.click()
  await renderer.flush(40)
  expect(bridge.calls.retryLastTurn?.[0]).toEqual({ threadId: 't_retry' })
  expect(transcript.querySelectorAll('.turn.user')).toHaveLength(1)
  expect(transcript.querySelector('.retry-turn-button')).toBeNull()
  expect(norm(transcript)).toContain('Retried.')
  expect(doc.getElementById('status')!.textContent).toBe('Ready')
})

test('a new turn clears an older retry action', async () => {
  let attempts = 0
  const bridge = makeBridge({
    connections: [connection()],
    runTurn: async (_input, emit) => {
      attempts += 1
      emit({ type: 'turn-start', threadId: 't_new', agentId: 'base3' })
      if (attempts === 1) {
        emit({
          type: 'turn-error',
          threadId: 't_new',
          message: 'Temporarily unavailable (HTTP 503).',
          canRetry: true,
        })
        const output = { type: 'error', message: 'Temporarily unavailable (HTTP 503).' }
        emit({ type: 'turn-end', threadId: 't_new', output })
        return { threadId: 't_new', output }
      }
      emit({ type: 'text-delta', text: 'Second answer.' })
      const output = { type: 'lastMessage', value: [] }
      emit({ type: 'turn-end', threadId: 't_new', output })
      return { threadId: 't_new', output }
    },
  })
  const renderer = createRenderer({
    bridge,
    localStorage: { 'turbocode.cwd': 'C:/workspace' },
  })
  await renderer.flush()
  const doc = renderer.document
  const promptBox = doc.getElementById('prompt')!
  promptBox.value = 'First try'
  await doc.getElementById('composer')!.requestSubmit()
  await renderer.flush(40)
  const transcript = doc.getElementById('transcript')!
  expect(transcript.querySelector('.retry-turn-button')).not.toBeNull()

  promptBox.value = 'Second try'
  await doc.getElementById('composer')!.requestSubmit()
  await renderer.flush(40)
  expect(transcript.querySelector('.retry-turn-button')).toBeNull()
  expect(bridge.calls.retryLastTurn?.length ?? 0).toBe(0)
  expect(norm(transcript)).toContain('Second answer.')
})

test('scans local models and fills the form from a model chip', async () => {
  const bridge = makeBridge({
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
  })
  const renderer = createRenderer({ bridge })
  await renderer.flush()
  const doc = renderer.document
  const box = doc.getElementById('local-scan-result')!
  expect(box.hidden).toBe(true)
  const scanButton = doc.getElementById('scan-local-models')!
  expect(scanButton.textContent).toBe('Scan local models')

  await scanButton.click()
  await renderer.flush()
  expect(bridge.calls.scanLocalModels).toHaveLength(1)
  expect(box.hidden).toBe(false)
  expect(norm(box)).toContain('Ollama')
  expect(norm(box)).toContain('qwen2.5-coder:32b')
  expect(norm(box)).toContain('LM Studio')
  expect(norm(box)).toContain('No server answered')

  await findButton(box, 'qwen2.5-coder:32b').click()
  await renderer.flush()
  expect(doc.getElementById('field-provider')!.value).toBe('openai-compatible')
  expect(doc.getElementById('field-name')!.value).toBe('Ollama')
  expect(doc.getElementById('field-model')!.value).toBe('qwen2.5-coder:32b')
  expect(doc.getElementById('field-base-url')!.value).toBe(
    'http://127.0.0.1:11434/v1',
  )
  expect(doc.getElementById('field-key')!.value).toBe('local')
})

test('searches conversations, opens a result and clears the search', async () => {
  const loaded = {
    t1: {
      interrupted: false,
      runState: {
        output: { type: 'lastMessage', value: [] },
        sessionState: {
          mainAgentState: {
            messageHistory: [
              { role: 'user', content: [{ type: 'text', text: 'Check the totals' }] },
              { role: 'assistant', content: [{ type: 'text', text: 'The total is never rounded.' }] },
            ],
          },
        },
      },
    },
  }
  const bridge = makeBridge({
    connections: [connection()],
    threads: [
      {
        id: 't1',
        title: 'Checkout bug',
        createdAt: now,
        updatedAt: now,
        messageCount: 2,
      },
    ],
    loaded,
    searchThreads: async (input) =>
      input.query === 'rounded'
        ? [
            {
              threadId: 't1',
              title: 'Checkout bug',
              updatedAt: now,
              messageCount: 2,
              matchedMessages: 1,
              messageIndex: 1,
              role: 'assistant',
              snippet: 'The total is never rounded.',
              titleMatch: false,
            },
          ]
        : [],
  })
  const renderer = createRenderer({
    bridge,
    localStorage: { 'turbocode.cwd': 'C:/workspace' },
  })
  await renderer.flush()
  const doc = renderer.document
  const input = doc.getElementById('thread-search')!
  const results = doc.getElementById('thread-search-results')!
  const history = doc.getElementById('thread-list')!
  expect(results.hidden).toBe(true)
  expect(history.hidden).toBe(false)

  input.value = 'rounded'
  await fire(input, { type: 'input' })
  await renderer.flush(240)
  expect(bridge.calls.searchThreads?.[0]).toEqual({ query: 'rounded' })
  expect(results.hidden).toBe(false)
  expect(history.hidden).toBe(true)
  expect(norm(results)).toContain('Checkout bug')
  expect(norm(results)).toContain('The total is never rounded.')
  expect(norm(results)).toContain('1 message')
  expect(doc.getElementById('clear-thread-search')!.hidden).toBe(false)

  const result = results.querySelector('.search-result')!
  await result.click()
  await renderer.flush()
  expect(bridge.calls.loadThread?.[0]).toEqual({ threadId: 't1' })
  expect(results.hidden).toBe(true)
  expect(history.hidden).toBe(false)
  expect(input.value).toBe('')
  expect(norm(doc.getElementById('transcript'))).toContain('The total is never rounded.')

  input.value = 'missing'
  await fire(input, { type: 'input' })
  await renderer.flush(240)
  expect(norm(results)).toContain('No conversations match "missing".')
  await doc.getElementById('clear-thread-search')!.click()
  await renderer.flush()
  expect(input.value).toBe('')
  expect(results.hidden).toBe(true)
  expect(history.hidden).toBe(false)
})

test('exports a conversation from the history actions', async () => {
  const bridge = makeBridge({
    connections: [connection()],
    threads: [
      {
        id: 't1',
        title: 'Checkout bug',
        createdAt: now,
        updatedAt: now,
        messageCount: 2,
      },
    ],
    exportThread: async () => ({
      saved: true,
      path: 'C:/exports/checkout.md',
      format: 'markdown',
    }),
  })
  const renderer = createRenderer({
    bridge,
    localStorage: { 'turbocode.cwd': 'C:/workspace' },
  })
  await renderer.flush()
  const doc = renderer.document
  const exportButton = doc
    .getElementById('thread-list')!
    .querySelectorAll('button')
    .find((button) => button.title === 'Export conversation')!
  expect(exportButton).toBeDefined()
  await exportButton.click()
  await renderer.flush()
  expect(bridge.calls.exportThread?.[0]).toEqual({ threadId: 't1' })
  expect(doc.getElementById('status')!.textContent).toBe(
    'Exported to C:/exports/checkout.md',
  )
})

test('branches from an older prompt or finished reply', async () => {
  const messages = [
    { role: 'user', content: [{ type: 'text', text: 'First prompt' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'First answer' }] },
    { role: 'user', content: [{ type: 'text', text: 'Second prompt' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'Second answer' }] },
  ]
  const loaded = {
    t1: {
      interrupted: false,
      runState: {
        output: { type: 'lastMessage', value: [] },
        sessionState: { mainAgentState: { messageHistory: messages } },
      },
    },
    t_branch_prompt: {
      interrupted: false,
      runState: {
        output: { type: 'lastMessage', value: [] },
        sessionState: {
          mainAgentState: {
            messageHistory: messages.slice(0, 2),
          },
        },
      },
    },
    t_branch_reply: {
      interrupted: false,
      runState: {
        output: { type: 'lastMessage', value: [] },
        sessionState: {
          mainAgentState: {
            messageHistory: messages.slice(0, 1),
          },
        },
      },
    },
  }
  const thread = (id: string, title: string) => ({
    id,
    title,
    createdAt: now,
    updatedAt: now,
    messageCount: 2,
  })
  const bridge = makeBridge({
    connections: [connection()],
    threads: [
      thread('t1', 'Source conversation'),
      thread('t_branch_prompt', 'Branch: Source conversation'),
      thread('t_branch_reply', 'Branch: Source conversation'),
    ],
    loaded,
    branchThread: async (input) =>
      input.includeMessage
        ? { threadId: 't_branch_reply', title: 'Branch: Source conversation' }
        : { threadId: 't_branch_prompt', title: 'Branch: Source conversation' },
  })
  const renderer = createRenderer({
    bridge,
    localStorage: { 'turbocode.cwd': 'C:/workspace' },
  })
  await renderer.flush()
  const doc = renderer.document
  const list = doc.getElementById('thread-list')!
  const sourceTitle = list
    .querySelectorAll('.thread-title')
    .find((node) => norm(node) === 'Source conversation')!
  await sourceTitle.click()
  await renderer.flush()

  let buttons = doc.getElementById('transcript')!.querySelectorAll('.branch-button')
  expect(buttons).toHaveLength(4)
  const promptBranch = buttons.find(
    (button) => button.title === 'Branch from this prompt',
  )!
  await promptBranch.click()
  await renderer.flush()
  expect(bridge.calls.branchThread?.[0]).toEqual({
    threadId: 't1',
    messageIndex: 0,
    includeMessage: false,
  })
  expect(doc.getElementById('prompt')!.value).toBe('First prompt')
  expect(doc.getElementById('status')!.textContent).toContain('Branched')

  const sourceAgain = doc
    .getElementById('thread-list')!
    .querySelectorAll('.thread-title')
    .find((node) => norm(node) === 'Source conversation')!
  await sourceAgain.click()
  await renderer.flush()
  doc.getElementById('prompt')!.value = ''
  buttons = doc.getElementById('transcript')!.querySelectorAll('.branch-button')
  const replyBranch = buttons.find(
    (button) => button.title === 'Branch from this reply',
  )!
  await replyBranch!.click()
  await renderer.flush()
  expect(bridge.calls.branchThread?.[1]).toEqual({
    threadId: 't1',
    messageIndex: 1,
    includeMessage: true,
  })
  expect(doc.getElementById('prompt')!.value).toBe('')
  expect(doc.getElementById('status')!.textContent).toContain('Branched')
})

test('refreshes the file tree for external changes and opens a file in the system editor', async () => {
  let files = [
    { path: 'src', type: 'dir', depth: 0 },
    { path: 'src/app.ts', type: 'file', depth: 1 },
  ]
  const bridge = makeBridge({
    connections: [connection()],
    listFiles: async () => files.map((entry) => ({ ...entry })),
  })
  const renderer = createRenderer({
    bridge,
    localStorage: { 'turbocode.cwd': 'C:/workspace' },
  })
  await renderer.flush()
  const doc = renderer.document

  await doc.getElementById('toggle-files')!.click()
  await renderer.flush()
  expect(doc.getElementById('explorer')!.hidden).toBe(false)
  expect(bridge.calls.watchFiles?.[0]).toEqual({ cwd: 'C:/workspace' })
  expect(doc.getElementById('file-list')!.querySelectorAll('.file-row')).toHaveLength(2)

  files = [...files, { path: 'src/new.ts', type: 'file', depth: 1 }]
  bridge.emit({ type: 'files-changed', cwd: 'c:\\WORKSPACE\\' })
  await renderer.flush()
  expect(doc.getElementById('file-list')!.querySelectorAll('.file-row')).toHaveLength(3)
  expect(norm(doc.getElementById('file-list'))).toContain('new.ts')

  const row = doc
    .getElementById('file-list')!
    .querySelectorAll('.file-row')
    .find((node) => norm(node) === 'app.ts')!
  await row.click()
  await renderer.flush()
  expect(bridge.calls.readFile?.[0]).toEqual({ cwd: 'C:/workspace', path: 'src/app.ts' })
  expect(doc.getElementById('viewer')!.open).toBe(true)
  expect(doc.getElementById('open-external')!.textContent).toBe('Open in system editor')

  await doc.getElementById('open-external')!.click()
  await renderer.flush()
  expect(bridge.calls.openFileExternal?.[0]).toEqual({
    cwd: 'C:/workspace',
    path: 'src/app.ts',
  })
  expect(doc.getElementById('status')!.textContent).toContain('Opened src/app.ts')

  await doc.getElementById('close-files')!.click()
  await renderer.flush()
  expect(bridge.calls.watchFiles?.at(-1)).toEqual({ cwd: null })
})

test('saves MCP env values and headers, checks servers only on request, and shows status and tools', async () => {
  const base = [
    {
      name: 'notes',
      type: 'stdio',
      command: 'bun',
      args: ['notes-server.ts'],
      env: { NOTES_TOKEN: 'saved-token' },
      status: 'unknown',
      tools: [],
    },
    {
      name: 'broken',
      type: 'http',
      url: 'https://example.com/mcp',
      headers: { Authorization: 'Bearer old' },
      status: 'error',
      error: 'Connection refused',
      tools: [],
    },
  ]
  const bridge = makeBridge({
    connections: [connection()],
    mcpServers: base,
    checkMcpServer: async (input) => [
      {
        ...base[0],
        status: 'ready',
        tools: [
          { name: 'search_notes', description: 'Search saved notes' },
          { name: 'add_note', description: 'Save a note' },
        ],
        checkedAt: now,
        durationMs: 32,
      },
      {
        ...base[1],
        ...(input.name === 'broken' ? { error: 'Still unreachable' } : {}),
      },
    ],
  })
  const renderer = createRenderer({
    bridge,
    localStorage: { 'turbocode.cwd': 'C:/workspace' },
  })
  await renderer.flush(40)
  const doc = renderer.document

  // Launch lists saved servers without probing any of them.
  expect(bridge.calls.listMcpServers).toHaveLength(1)
  expect(bridge.calls.checkMcpServer).toBeUndefined()

  const list = doc.getElementById('mcp-list')!
  const shown = norm(list)
  expect(shown).toContain('Not checked')
  expect(shown).toContain('Env: NOTES_TOKEN')
  expect(shown).toContain('Headers: Authorization')
  expect(shown).toContain('Failed: Connection refused')
  expect(shown).not.toContain('saved-token')
  expect(shown).not.toContain('Bearer old')

  const notesRow = list
    .querySelectorAll('li')
    .find((item) => norm(item).includes('notes'))!
  await findButton(notesRow, 'Check').click()
  await renderer.flush(40)
  expect(bridge.calls.checkMcpServer).toHaveLength(1)
  expect(bridge.calls.checkMcpServer?.[0]).toEqual({ name: 'notes' })
  const checked = norm(list)
  expect(checked).toContain('Ready · 2 tools · 32 ms')
  expect(checked).toContain('search_notes')
  expect(checked).toContain('Search saved notes')

  const brokenRow = list
    .querySelectorAll('li')
    .find((item) => norm(item).includes('broken'))!
  await findButton(brokenRow, 'Check').click()
  await renderer.flush(40)
  expect(bridge.calls.checkMcpServer).toHaveLength(2)
  expect(bridge.calls.checkMcpServer?.[1]).toEqual({ name: 'broken' })
  expect(norm(list)).toContain('Still unreachable')

  doc.getElementById('mcp-name')!.value = 'local'
  doc.getElementById('mcp-type')!.value = 'stdio'
  doc.getElementById('mcp-command')!.value = 'bun local-server.ts'
  doc.getElementById('mcp-env')!.value = 'API_TOKEN=abc=def\nMODE=fast'
  await doc.getElementById('mcp-form')!.requestSubmit()
  await renderer.flush(40)
  expect(bridge.calls.addMcpServer?.at(-1)).toEqual({
    name: 'local',
    type: 'stdio',
    command: 'bun',
    args: ['local-server.ts'],
    env: { API_TOKEN: 'abc=def', MODE: 'fast' },
  })
  expect(doc.getElementById('mcp-env')!.value).toBe('')
  expect(doc.getElementById('mcp-env-field')!.hidden).toBe(false)

  doc.getElementById('mcp-name')!.value = 'remote'
  doc.getElementById('mcp-type')!.value = 'http'
  await fire(doc.getElementById('mcp-type')!, { type: 'change' })
  expect(doc.getElementById('mcp-command-field')!.hidden).toBe(true)
  expect(doc.getElementById('mcp-env-field')!.hidden).toBe(true)
  expect(doc.getElementById('mcp-headers-field')!.hidden).toBe(false)
  doc.getElementById('mcp-url')!.value = 'https://example.com/mcp'
  doc.getElementById('mcp-headers')!.value = 'Authorization: Bearer token\nX-Test=1'
  await doc.getElementById('mcp-form')!.requestSubmit()
  await renderer.flush(40)
  expect(bridge.calls.addMcpServer?.at(-1)).toEqual({
    name: 'remote',
    type: 'http',
    url: 'https://example.com/mcp',
    headers: { Authorization: 'Bearer token', 'X-Test': '1' },
  })

  doc.getElementById('mcp-type')!.value = 'stdio'
  await fire(doc.getElementById('mcp-type')!, { type: 'change' })
  doc.getElementById('mcp-env')!.value = 'not a pair'
  doc.getElementById('mcp-name')!.value = 'typo'
  doc.getElementById('mcp-command')!.value = 'bun server.ts'
  const before = bridge.calls.addMcpServer?.length ?? 0
  await doc.getElementById('mcp-form')!.requestSubmit()
  await renderer.flush(40)
  expect(bridge.calls.addMcpServer?.length ?? 0).toBe(before)
  expect(doc.getElementById('mcp-error')!.hidden).toBe(false)
  expect(doc.getElementById('mcp-error')!.textContent).toContain('Each line needs NAME=value')

  const action = doc.getElementById('action-dialog')!
  const mcpList = doc.getElementById('mcp-list')!
  const rowFor = (name: string) =>
    mcpList
      .querySelectorAll('li')
      .find((item) => norm(item).includes(name))!

  await findButton(rowFor('notes'), 'Remove').click()
  expect(action.open).toBe(true)
  expect(norm(doc.getElementById('action-title'))).toBe('Remove MCP server')
  expect(norm(doc.getElementById('action-message'))).toContain('notes')
  expect(norm(doc.getElementById('action-confirm'))).toBe('Remove')
  expect(bridge.calls.removeMcpServer).toBeUndefined()

  await doc.getElementById('action-cancel')!.click()
  expect(action.open).toBe(false)
  expect(bridge.calls.removeMcpServer).toBeUndefined()

  await findButton(rowFor('notes'), 'Remove').click()
  await doc.getElementById('action-confirm')!.click()
  await renderer.flush()
  expect(bridge.calls.removeMcpServer?.[0]).toEqual({ name: 'notes' })
  expect(action.open).toBe(false)
  expect(norm(mcpList)).not.toContain('notes-server.ts')

  bridge.removeMcpServer = async () => {
    throw new Error('Could not save MCP servers.')
  }
  await findButton(rowFor('broken'), 'Remove').click()
  await doc.getElementById('action-confirm')!.click()
  await renderer.flush()
  expect(action.open).toBe(true)
  expect(norm(doc.getElementById('action-error'))).toBe('Could not save MCP servers.')
  expect(norm(mcpList)).toContain('broken')
  await doc.getElementById('action-cancel')!.click()
  expect(action.open).toBe(false)
})

test('shows a retrying status for a dropped stream and clears it on the next chunk', async () => {
  const seen: Record<string, string> = {}
  let doc!: ReturnType<typeof createRenderer>['document']
  const bridge = makeBridge({
    connections: [connection()],
    runTurn: async (_input, emit) => {
      emit({ type: 'turn-start', threadId: 't_drop', agentId: 'base3' })
      emit({
        type: 'event',
        event: {
          type: 'error',
          source: 'openai-compatible',
          message: 'Stream ended before the reply finished. Reconnecting.',
        },
      })
      seen.status = doc.getElementById('status')!.textContent
      seen.title = doc.getElementById('status')!.title
      seen.retrying = doc.getElementById('status')!.classList.contains('retrying')
      emit({ type: 'text-delta', text: 'Continued.' })
      seen.after = doc.getElementById('status')!.textContent
      emit({
        type: 'turn-end',
        threadId: 't_drop',
        output: { type: 'lastMessage', value: [] },
      })
      return {
        threadId: 't_drop',
        output: { type: 'lastMessage', value: [] },
        contextTokens: 100,
      }
    },
  })
  const renderer = createRenderer({
    bridge,
    localStorage: { 'turbocode.cwd': 'C:/workspace' },
  })
  doc = renderer.document
  await renderer.flush()
  doc.getElementById('prompt')!.value = 'Keep going'
  await doc.getElementById('composer')!.requestSubmit()
  await renderer.flush(40)
  expect(seen.status).toBe('Retrying…')
  expect(seen.title).toContain('Stream ended')
  expect(seen.retrying).toBe(true)
  expect(seen.after).toBe('Working…')
  expect(doc.getElementById('status')!.classList.contains('retrying')).toBe(false)
})

test('renders write_todos as an updating checklist instead of raw JSON tool cards', async () => {
  const seen: Record<string, string> = {}
  let doc!: ReturnType<typeof createRenderer>['document']
  const bridge = makeBridge({
    connections: [connection()],
    runTurn: async (_input, emit) => {
      emit({ type: 'turn-start', threadId: 't_todo', agentId: 'base3' })
      const call = (toolCallId: string, todos: any[]) => {
        emit({
          type: 'event',
          event: {
            type: 'tool_call',
            toolCallId,
            toolName: 'write_todos',
            input: { todos },
          },
        })
        emit({
          type: 'event',
          event: {
            type: 'tool_result',
            toolCallId,
            toolName: 'write_todos',
            output: [{ type: 'json', value: { message: 'Todos written' } }],
          },
        })
      }
      call('todo-1', [
        { task: 'Read the files', completed: false },
        { task: 'Edit the files', completed: false },
      ])
      seen.first = norm(doc.getElementById('transcript')!.querySelector('.todo-progress'))
      call('todo-2', [
        { task: 'Read the files', completed: true },
        { task: 'Edit the files', completed: false },
      ])
      seen.second = norm(doc.getElementById('transcript')!.querySelector('.todo-progress'))
      seen.panels = String(doc.getElementById('transcript')!.querySelectorAll('.todo-panel').length)
      emit({
        type: 'turn-end',
        threadId: 't_todo',
        output: { type: 'lastMessage', value: [] },
      })
      return {
        threadId: 't_todo',
        output: { type: 'lastMessage', value: [] },
        contextTokens: 100,
      }
    },
  })
  const renderer = createRenderer({
    bridge,
    localStorage: { 'turbocode.cwd': 'C:/workspace' },
  })
  doc = renderer.document
  await renderer.flush()
  doc.getElementById('prompt')!.value = 'Do the work'
  await doc.getElementById('composer')!.requestSubmit()
  await renderer.flush(40)
  const transcript = doc.getElementById('transcript')!
  expect(seen.first).toBe('0 of 2 done')
  expect(seen.second).toBe('1 of 2 done')
  expect(seen.panels).toBe('1')
  expect(transcript.querySelectorAll('.todo-panel')).toHaveLength(1)
  expect(transcript.querySelectorAll('.todo-item')).toHaveLength(2)
  expect(transcript.querySelectorAll('.todo-item.done')).toHaveLength(1)
  expect(norm(transcript.querySelector('.todo-item.done'))).toContain('Read the files')
  expect(transcript.querySelectorAll('.tool')).toHaveLength(0)
  expect(norm(transcript)).not.toContain('Todos written')
})

test('renders clickable follow-up chips that send and keep the composer draft', async () => {
  const calls: string[] = []
  const bridge = makeBridge({
    connections: [connection()],
    runTurn: async (input, emit) => {
      calls.push(input.prompt)
      emit({ type: 'turn-start', threadId: 't_follow', agentId: 'base3' })
      if (calls.length === 1) {
        emit({
          type: 'event',
          event: {
            type: 'tool_call',
            toolCallId: 'follow-1',
            toolName: 'suggest_followups',
            input: {
              followups: [
                { prompt: 'Write the tests', label: 'Add tests' },
                { prompt: 'Update the docs' },
              ],
            },
          },
        })
        emit({
          type: 'event',
          event: {
            type: 'tool_result',
            toolCallId: 'follow-1',
            toolName: 'suggest_followups',
            output: [{ type: 'json', value: { message: 'Followups suggested!' } }],
          },
        })
      } else {
        emit({ type: 'text-delta', text: 'Tests written.' })
      }
      emit({
        type: 'turn-end',
        threadId: 't_follow',
        output: { type: 'lastMessage', value: [] },
      })
      return {
        threadId: 't_follow',
        output: { type: 'lastMessage', value: [] },
        contextTokens: 100,
      }
    },
  })
  const renderer = createRenderer({
    bridge,
    localStorage: { 'turbocode.cwd': 'C:/workspace' },
  })
  await renderer.flush()
  const doc = renderer.document
  const promptBox = doc.getElementById('prompt')!
  promptBox.value = 'Start the task'
  await doc.getElementById('composer')!.requestSubmit()
  await renderer.flush(40)
  const transcript = doc.getElementById('transcript')!
  const chips = transcript.querySelectorAll('.followup-chip')
  expect(chips).toHaveLength(2)
  expect(norm(chips[0])).toBe('Add tests')
  expect(norm(chips[1])).toBe('Update the docs')
  expect(transcript.querySelectorAll('.tool')).toHaveLength(0)
  promptBox.value = 'Keep this draft'
  await chips[0]!.click()
  await renderer.flush(40)
  expect(calls[1]).toBe('Write the tests')
  expect(promptBox.value).toBe('Keep this draft')
  expect(chips[0]!.classList.contains('used')).toBe(true)
})

test('ask_user shows an interactive form, validates, submits answers and lets the turn resume', async () => {
  let doc!: ReturnType<typeof createRenderer>['document']
  let emitTurn: ((event: any) => void) | null = null
  let releaseTurn: (() => void) | null = null
  const bridge = makeBridge({
    connections: [connection()],
    runTurn: async (_input, emit) => {
      emitTurn = emit
      emit({ type: 'turn-start', threadId: 't_ask', agentId: 'base3' })
      emit({
        type: 'event',
        event: {
          type: 'tool_call',
          toolCallId: 'ask-1',
          toolName: 'ask_user',
          input: { questions: [] },
        },
      })
      emit({
        type: 'ask-user',
        requestId: 'req-1',
        threadId: 't_ask',
        toolCallId: 'ask-1',
        questions: [
          {
            header: 'Auth',
            question: 'Which auth method?',
            options: [
              { label: 'JWT', description: 'Stateless tokens' },
              { label: 'Session', description: 'Server-side cookies' },
            ],
          },
          {
            question: 'Which features?',
            multiSelect: true,
            options: [{ label: 'Caching' }, { label: 'Logging' }],
          },
        ],
      })
      await new Promise<void>((resolve) => {
        releaseTurn = resolve
      })
      emit({
        type: 'event',
        event: {
          type: 'tool_result',
          toolCallId: 'ask-1',
          toolName: 'ask_user',
          output: [{ type: 'json', value: { answers: [] } }],
        },
      })
      emit({ type: 'text-delta', text: 'Using the answers.' })
      emit({
        type: 'turn-end',
        threadId: 't_ask',
        output: { type: 'lastMessage', value: [] },
      })
      return {
        threadId: 't_ask',
        output: { type: 'lastMessage', value: [] },
        contextTokens: 100,
      }
    },
    answerAskUser: async (input) => {
      emitTurn?.({ type: 'ask-user-closed', requestId: input.requestId })
    },
  })
  const renderer = createRenderer({
    bridge,
    localStorage: { 'turbocode.cwd': 'C:/workspace' },
  })
  doc = renderer.document
  await renderer.flush()
  doc.getElementById('prompt')!.value = 'Ask me first'
  await doc.getElementById('composer')!.requestSubmit()
  await renderer.flush(40)
  const transcript = doc.getElementById('transcript')!
  const card = transcript.querySelector('.ask-user-card')!
  expect(card).not.toBeNull()
  expect(norm(card)).toContain('Which auth method?')
  expect(card.querySelectorAll('.ask-question')).toHaveLength(2)
  expect(transcript.querySelectorAll('.tool')).toHaveLength(0)
  expect(bridge.calls.answerAskUser).toBeUndefined()

  await card.querySelector('.ask-submit')!.click()
  await renderer.flush()
  expect(bridge.calls.answerAskUser).toBeUndefined()
  expect(card.querySelector('.ask-error')!.hidden).toBe(false)

  const options = card.querySelectorAll('.ask-option')
  const otherInputs = card.querySelectorAll('.ask-other')
  otherInputs[0]!.value = 'Typed first'
  await options[1]!.click()
  expect(otherInputs[0]!.value).toBe('')
  await options[2]!.click()
  await options[3]!.click()
  await card.querySelector('.ask-submit')!.click()
  await renderer.flush(20)
  expect(bridge.calls.answerAskUser?.[0]).toEqual({
    requestId: 'req-1',
    answers: [
      { questionIndex: 0, selectedOption: 'Session' },
      { questionIndex: 1, selectedOptions: ['Caching', 'Logging'] },
    ],
  })
  expect(card.classList.contains('settled')).toBe(true)
  expect(norm(card)).toContain('Answers sent')
  expect(norm(card)).toContain('Q1: Session')

  releaseTurn?.()
  await renderer.flush(40)
  expect(norm(transcript)).toContain('Using the answers.')
})

test('wires custom titlebar window controls', async () => {
  const bridge = makeBridge({ connections: [connection()] })
  const renderer = createRenderer({ bridge })
  await renderer.flush()
  const doc = renderer.document

  await doc.getElementById('window-minimize')!.click()
  await doc.getElementById('window-maximize')!.click()
  await doc.getElementById('window-close')!.click()
  await renderer.flush()
  expect(bridge.calls.minimizeWindow).toHaveLength(1)
  expect(bridge.calls.toggleMaximizeWindow).toHaveLength(1)
  expect(bridge.calls.closeWindow).toHaveLength(1)
  expect(doc.getElementById('window-maximize')!.title).toBe('Maximize')
})

test('copies code blocks and activates clickable rows from the keyboard', async () => {
  const bridge = makeBridge({
    connections: [connection()],
    threads: [
      {
        id: 't_focus',
        title: 'Code sample',
        createdAt: now,
        updatedAt: now,
        messageCount: 2,
      },
    ],
    runTurn: async (_input, emit) => {
      emit({ type: 'turn-start', threadId: 't_focus', agentId: 'base3' })
      emit({
        type: 'event',
        event: {
          type: 'tool_call',
          toolCallId: 'read-1',
          toolName: 'read_files',
          input: { paths: ['src/app.ts'] },
        },
      })
      emit({
        type: 'text-delta',
        text: 'Example:\n```ts\nconst value = 1\nexport { value }\n```\n',
      })
      emit({ type: 'turn-end', threadId: 't_focus', output: { type: 'lastMessage', value: [] } })
      return {
        threadId: 't_focus',
        output: { type: 'lastMessage', value: [] },
      }
    },
  })
  const renderer = createRenderer({
    bridge,
    localStorage: { 'turbocode.cwd': 'C:/workspace' },
  })
  await renderer.flush()
  const doc = renderer.document
  const title = doc.querySelector('.thread-title')!
  expect(title.getAttribute('tabindex')).toBe('0')
  expect(title.getAttribute('role')).toBe('button')

  doc.getElementById('prompt')!.value = 'Show a code sample'
  await doc.getElementById('composer')!.requestSubmit()
  await renderer.flush(40)

  const tool = doc.querySelector('.tool')!
  const head = tool.querySelector('.tool-head')!
  expect(head.getAttribute('tabindex')).toBe('0')
  expect(head.getAttribute('role')).toBe('button')
  await fire(head, { type: 'keydown', key: 'Enter', preventDefault() {} })
  expect(tool.classList.contains('open')).toBe(true)

  const block = doc.querySelector('.md-code-block')!
  expect(block.querySelector('.md-code-body')!.textContent).toBe(
    'const value = 1\nexport { value }',
  )
  const copy = block.querySelector('.md-copy')!
  expect(copy.title).toBe('Copy code')
  await copy.click()
  expect(bridge.calls.copyText?.[0]).toEqual({
    text: 'const value = 1\nexport { value }',
  })
  expect(copy.textContent).toBe('Copied')
})

test('history and search results show time and message counts', async () => {
  const bridge = makeBridge({
    connections: [connection()],
    threads: [
      {
        id: 't_meta',
        title: 'Checkout bug',
        createdAt: now,
        updatedAt: now,
        messageCount: 4,
      },
    ],
    searchThreads: async () => [
      {
        threadId: 't_meta',
        title: 'Checkout bug',
        updatedAt: now,
        messageCount: 4,
        matchedMessages: 1,
        messageIndex: 0,
        role: 'user',
        snippet: 'Check the totals',
        titleMatch: false,
      },
    ],
  })
  const renderer = createRenderer({
    bridge,
    localStorage: { 'turbocode.cwd': 'C:/workspace' },
  })
  await renderer.flush()
  const doc = renderer.document
  const listMeta = doc.getElementById('thread-list')!.querySelector('.thread-meta')!
  expect(norm(listMeta)).toContain('4 messages')
  expect(norm(listMeta)).toMatch(/\d{1,2}:\d{2}/)

  const input = doc.getElementById('thread-search')!
  input.value = 'totals'
  await fire(input, { type: 'input' })
  await renderer.flush(240)
  const resultMeta = doc
    .getElementById('thread-search-results')!
    .querySelector('.search-result-meta')!
  expect(norm(resultMeta)).toContain('4 messages')
  expect(norm(resultMeta)).toContain('1 message')
  expect(norm(resultMeta)).toMatch(/\d{1,2}:\d{2}/)
})

test('copies a conversation as Markdown from the history actions and title bar', async () => {
  const bridge = makeBridge({
    connections: [connection()],
    threads: [
      {
        id: 't1',
        title: 'Checkout bug',
        createdAt: now,
        updatedAt: now,
        messageCount: 2,
      },
    ],
    copyThread: async () => ({ copied: true, length: 42 }),
    loaded: {
      t1: {
        interrupted: false,
        runState: {
          output: { type: 'lastMessage', value: [] },
          sessionState: {
            mainAgentState: {
              messageHistory: [
                { role: 'user', content: [{ type: 'text', text: 'Hello' }] },
                { role: 'assistant', content: [{ type: 'text', text: 'World' }] },
              ],
            },
          },
        },
      },
    },
  })
  const renderer = createRenderer({
    bridge,
    localStorage: { 'turbocode.cwd': 'C:/workspace' },
  })
  await renderer.flush()
  const doc = renderer.document
  const copyButton = doc
    .getElementById('thread-list')!
    .querySelectorAll('button')
    .find((button) => button.title === 'Copy conversation as Markdown')!
  expect(copyButton).toBeDefined()
  await copyButton.click()
  await renderer.flush()
  expect(bridge.calls.copyThread?.[0]).toEqual({ threadId: 't1' })
  expect(doc.getElementById('status')!.textContent).toBe('Copied conversation as Markdown')

  await doc.getElementById('thread-list')!.querySelector('.thread-title')!.click()
  await renderer.flush()
  await doc.getElementById('copy-thread')!.click()
  await renderer.flush()
  expect(bridge.calls.copyThread?.[1]).toEqual({ threadId: 't1' })
})

test('queues messages while a turn runs, edits and removes them, then sends the next one', async () => {
  let releaseFirst: (() => void) | null = null
  const runs: string[] = []
  const bridge = makeBridge({
    connections: [connection()],
    runTurn: async (input, emit) => {
      runs.push(input.prompt)
      emit({ type: 'turn-start', threadId: 't_queue', agentId: 'base3' })
      if (runs.length === 1) {
        emit({ type: 'text-delta', text: 'Working on the first.' })
        await new Promise<void>((resolve) => {
          releaseFirst = resolve
        })
      } else {
        emit({ type: 'text-delta', text: 'Finished the queued one.' })
      }
      emit({
        type: 'turn-end',
        threadId: 't_queue',
        output: { type: 'lastMessage', value: [] },
      })
      return {
        threadId: 't_queue',
        output: { type: 'lastMessage', value: [] },
        contextTokens: 100,
      }
    },
  })
  const renderer = createRenderer({
    bridge,
    localStorage: { 'turbocode.cwd': 'C:/workspace' },
  })
  await renderer.flush()
  const doc = renderer.document
  const promptBox = doc.getElementById('prompt')!
  promptBox.value = 'First prompt'
  await doc.getElementById('composer')!.requestSubmit()
  await renderer.flush(20)
  expect(runs).toEqual(['First prompt'])

  const queue = doc.getElementById('queue-panel')!
  for (const text of ['take out', 'keep one', 'remove me']) {
    promptBox.value = text
    await doc.getElementById('composer')!.requestSubmit()
    await renderer.flush()
  }
  expect(queue.hidden).toBe(false)
  expect(queue.querySelectorAll('.queue-item')).toHaveLength(3)
  expect(promptBox.value).toBe('')
  expect(norm(queue)).toContain('take out')
  expect(norm(queue)).not.toContain('Finished')

  const rowFor = (text: string) =>
    queue.querySelectorAll('.queue-item').find((row) => norm(row).includes(text))!
  await rowFor('remove me').querySelector('.queue-remove')!.click()
  await renderer.flush()
  expect(queue.querySelectorAll('.queue-item')).toHaveLength(2)
  await rowFor('take out').querySelector('.queue-edit')!.click()
  await renderer.flush()
  expect(queue.querySelectorAll('.queue-item')).toHaveLength(1)
  expect(promptBox.value).toBe('take out')
  expect(norm(queue)).toContain('keep one')

  releaseFirst?.()
  await renderer.flush(60)
  expect(runs).toEqual(['First prompt', 'keep one'])
  expect(queue.hidden).toBe(true)
  expect(promptBox.value).toBe('take out')
  expect(norm(doc.getElementById('transcript'))).toContain('Finished the queued one.')
})

test('blocks conversation switching during a turn and stops the running thread', async () => {
  let release: (() => void) | null = null
  const bridge = makeBridge({
    connections: [connection()],
    threads: [
      {
        id: 't_other',
        title: 'Other thread',
        createdAt: now,
        updatedAt: now,
        messageCount: 1,
      },
    ],
    loaded: {
      t_other: { interrupted: false, runState: null },
    },
    runTurn: async (_input, emit) => {
      emit({ type: 'turn-start', threadId: 't_live', agentId: 'base3' })
      emit({
        type: 'ask-user',
        requestId: 'req-live',
        threadId: 't_live',
        questions: [
          {
            question: 'Continue?',
            options: [{ label: 'Yes' }],
          },
        ],
      })
      emit({ type: 'text-delta', text: 'Still working.' })
      await new Promise<void>((resolve) => {
        release = resolve
      })
      emit({
        type: 'turn-end',
        threadId: 't_live',
        output: { type: 'lastMessage', value: [] },
      })
      return {
        threadId: 't_live',
        output: { type: 'lastMessage', value: [] },
      }
    },
  })
  const renderer = createRenderer({
    bridge,
    localStorage: { 'turbocode.cwd': 'C:/workspace' },
  })
  await renderer.flush()
  const doc = renderer.document
  const transcript = doc.getElementById('transcript')!
  doc.getElementById('prompt')!.value = 'Start a long turn'
  await doc.getElementById('composer')!.requestSubmit()
  await renderer.flush(40)
  expect(norm(transcript)).toContain('Still working.')
  expect(transcript.querySelector('.ask-user-card')).not.toBeNull()

  await doc.getElementById('new-thread')!.click()
  await renderer.flush()
  const other = doc
    .getElementById('thread-list')!
    .querySelectorAll('li')
    .find((item) => norm(item).includes('Other thread'))!
  await other.querySelector('.thread-title')!.click()
  await renderer.flush()
  expect(norm(transcript)).toContain('Still working.')
  expect(transcript.querySelector('.ask-user-card')).not.toBeNull()
  expect(norm(transcript)).toContain(
    'Stop the turn before starting a new conversation.',
  )
  expect(norm(transcript)).toContain(
    'Stop the turn before opening another conversation.',
  )
  expect(bridge.calls.loadThread).toBeUndefined()
  expect(bridge.calls.runTurn).toHaveLength(1)

  await doc.getElementById('stop')!.click()
  await renderer.flush()
  expect(bridge.calls.abort).toEqual(['t_live'])

  release?.()
  await renderer.flush(40)
  expect(norm(transcript)).toContain('Still working.')
})

test('groups subagent output into collapsible blocks per agent', async () => {
  const bridge = makeBridge({
    connections: [connection()],
    runTurn: async (_input, emit) => {
      emit({ type: 'turn-start', threadId: 't_agents', agentId: 'base3' })
      emit({
        type: 'event',
        event: {
          type: 'subagent_start',
          agentId: 'agent-a',
          agentType: 'explorer',
          displayName: 'Code explorer',
          onlyChild: false,
        },
      })
      emit({
        type: 'subagent-text-delta',
        agentId: 'agent-a',
        agentType: 'explorer',
        text: 'Looking ',
      })
      emit({
        type: 'subagent-text-delta',
        agentId: 'agent-a',
        agentType: 'explorer',
        text: 'around.',
      })
      emit({
        type: 'subagent-text-delta',
        agentId: 'agent-b',
        agentType: 'reviewer',
        text: 'Reviewing the diff.',
      })
      emit({
        type: 'event',
        event: {
          type: 'subagent_finish',
          agentId: 'agent-a',
          agentType: 'explorer',
          displayName: 'Code explorer',
          onlyChild: false,
          status: 'completed',
        },
      })
      emit({
        type: 'event',
        event: {
          type: 'subagent_finish',
          agentId: 'agent-b',
          agentType: 'reviewer',
          displayName: 'Reviewer',
          onlyChild: false,
          status: 'failed',
        },
      })
      emit({
        type: 'turn-end',
        threadId: 't_agents',
        output: { type: 'lastMessage', value: [] },
      })
      return {
        threadId: 't_agents',
        output: { type: 'lastMessage', value: [] },
        contextTokens: 100,
      }
    },
  })
  const renderer = createRenderer({
    bridge,
    localStorage: { 'turbocode.cwd': 'C:/workspace' },
  })
  await renderer.flush()
  const doc = renderer.document
  doc.getElementById('prompt')!.value = 'Use agents'
  await doc.getElementById('composer')!.requestSubmit()
  await renderer.flush(40)
  const blocks = doc.getElementById('transcript')!.querySelectorAll('.subagent')
  expect(blocks).toHaveLength(2)
  expect(blocks[0]!.tagName).toBe('DETAILS')
  expect(blocks[0]!.open).toBe(true)
  expect(norm(blocks[0]!.querySelector('summary'))).toContain('Code explorer')
  expect(norm(blocks[0]!.querySelector('summary'))).toContain('completed')
  expect(norm(blocks[0]!.querySelector('.subagent-body'))).toBe('Looking around.')
  expect(norm(blocks[1]!.querySelector('summary'))).toContain('reviewer')
  expect(norm(blocks[1]!.querySelector('summary'))).toContain('failed')
  expect(blocks[1]!.classList.contains('failed')).toBe(true)
  expect(norm(blocks[1]!.querySelector('.subagent-body'))).toBe('Reviewing the diff.')
})

test('recalls earlier prompts with the Up and Down keys and saves the history', async () => {
  const bridge = makeBridge({ connections: [connection()] })
  const renderer = createRenderer({
    bridge,
    localStorage: { 'turbocode.cwd': 'C:/workspace' },
  })
  await renderer.flush()
  const doc = renderer.document
  const box = doc.getElementById('prompt')!
  for (const text of ['First prompt', 'Second prompt']) {
    box.value = text
    await doc.getElementById('composer')!.requestSubmit()
    await renderer.flush(40)
  }
  expect(JSON.parse(renderer.storage.getItem('turbocode.promptHistory') || '[]')).toEqual([
    'First prompt',
    'Second prompt',
  ])
  box.value = 'my draft'
  const press = async (key: string) => {
    await fire(box, {
      type: 'keydown',
      key,
      shiftKey: false,
      ctrlKey: false,
      metaKey: false,
      prevented: false,
      preventDefault() {
        this.prevented = true
      },
    })
  }
  await press('ArrowUp')
  expect(box.value).toBe('Second prompt')
  await press('ArrowUp')
  expect(box.value).toBe('First prompt')
  await press('ArrowDown')
  expect(box.value).toBe('Second prompt')
  await press('ArrowDown')
  expect(box.value).toBe('my draft')
})

test('turns a large pasted text into an attachment and sends it with the prompt', async () => {
  const longText = 'ERROR line in the build log\n'.repeat(80)
  const bridge = makeBridge({ connections: [connection()] })
  const renderer = createRenderer({
    bridge,
    localStorage: { 'turbocode.cwd': 'C:/workspace' },
  })
  await renderer.flush()
  const doc = renderer.document
  const box = doc.getElementById('prompt')!
  const previews = doc.getElementById('text-previews')!
  expect(previews.hidden).toBe(true)
  box.value = 'Check this log'
  const paste = {
    type: 'paste',
    prevented: false,
    preventDefault() {
      this.prevented = true
    },
    clipboardData: {
      items: [],
      files: [],
      getData: (type: string) => (type === 'text/plain' ? longText : ''),
    },
  }
  await fire(box, paste)
  await renderer.flush()
  expect(paste.prevented).toBe(true)
  expect(box.value).toBe('Check this log')
  expect(previews.hidden).toBe(false)
  expect(previews.querySelectorAll('.text-preview')).toHaveLength(1)
  expect(norm(previews)).toContain('Pasted text')
  expect(norm(previews)).toContain('chars')

  await doc.getElementById('composer')!.requestSubmit()
  await renderer.flush(40)
  const sent = bridge.calls.runTurn?.[0]
  expect(sent.prompt).toContain('Check this log')
  expect(sent.prompt).toContain(longText)
  expect(sent.prompt).toContain('<attached-text')
  expect(box.value).toBe('')
  expect(previews.hidden).toBe(true)
  const bubble = doc.getElementById('transcript')!.querySelector('.turn.user .bubble')!
  expect(norm(bubble)).toContain('Check this log')
  const chips = bubble.querySelectorAll('.bubble-attachment')
  expect(chips).toHaveLength(1)
  expect(norm(chips[0])).toContain('Pasted text')
})

test('opens a slash menu, filters commands and runs /help', async () => {
  const bridge = makeBridge({ connections: [connection()] })
  const renderer = createRenderer({
    bridge,
    localStorage: { 'turbocode.cwd': 'C:/workspace' },
  })
  await renderer.flush()
  const doc = renderer.document
  const box = doc.getElementById('prompt')!
  const menu = doc.getElementById('slash-menu')!
  box.value = '/'
  await fire(box, { type: 'input' })
  expect(menu.hidden).toBe(false)
  expect(norm(menu)).toContain('/help')
  expect(norm(menu)).toContain('/new')
  expect(menu.querySelectorAll('.composer-menu-item').length).toBeGreaterThan(3)

  box.value = '/he'
  await fire(box, { type: 'input' })
  expect(menu.querySelectorAll('.composer-menu-item')).toHaveLength(1)
  expect(norm(menu)).toContain('/help')
  await fire(box, {
    type: 'keydown',
    key: 'Enter',
    shiftKey: false,
    preventDefault() {},
  })
  await renderer.flush()
  expect(menu.hidden).toBe(true)
  expect(box.value).toBe('')
  expect(bridge.calls.runTurn).toBeUndefined()
  const transcript = doc.getElementById('transcript')!
  expect(norm(transcript.querySelector('.help-card'))).toContain('Commands and shortcuts')
  expect(norm(transcript.querySelector('.help-card'))).toContain('/copy')
  expect(norm(transcript.querySelector('.help-card'))).toContain('Ctrl+N')
})

test('inserts an @ project file suggestion into the composer', async () => {
  const bridge = makeBridge({
    connections: [connection()],
    listFiles: async () => [
      { path: 'src', type: 'dir', depth: 0 },
      { path: 'src/app.ts', type: 'file', depth: 1 },
      { path: 'src/server.ts', type: 'file', depth: 1 },
      { path: 'package.json', type: 'file', depth: 0 },
    ],
  })
  const renderer = createRenderer({
    bridge,
    localStorage: { 'turbocode.cwd': 'C:/workspace' },
  })
  await renderer.flush()
  const doc = renderer.document
  const box = doc.getElementById('prompt')!
  const menu = doc.getElementById('file-menu')!
  box.value = 'Look at @app'
  await fire(box, { type: 'input' })
  await renderer.flush()
  expect(bridge.calls.listFiles?.[0]).toEqual({ cwd: 'C:/workspace' })
  expect(menu.hidden).toBe(false)
  const items = menu.querySelectorAll('.composer-menu-item')
  expect(items).toHaveLength(1)
  expect(norm(items[0])).toBe('src/app.ts')
  await fire(box, {
    type: 'keydown',
    key: 'Enter',
    shiftKey: false,
    preventDefault() {},
  })
  await renderer.flush()
  expect(box.value).toBe('Look at @src/app.ts ')
  expect(menu.hidden).toBe(true)
})

test('scans local setup, selects items and applies the import from settings', async () => {
  const bridge = makeBridge({
    connections: [connection()],
    mcpServers: [],
    setupImport: [
      {
        id: 'item-1',
        source: 'claude',
        kind: 'instructions',
        displayName: 'CLAUDE.md',
        status: 'available',
      },
      {
        id: 'item-2',
        source: 'antigravity',
        kind: 'mcp',
        displayName: 'notes',
        status: 'available',
      },
      {
        id: 'item-3',
        source: 'cursor',
        kind: 'skill',
        displayName: 'tidy',
        status: 'available',
      },
    ],
  })
  const renderer = createRenderer({
    bridge,
    localStorage: { 'turbocode.cwd': 'C:/workspace' },
  })
  await renderer.flush()
  const doc = renderer.document
  await doc.getElementById('scan-setup-import')!.click()
  await renderer.flush(20)
  expect(bridge.calls.scanSetupImport).toHaveLength(1)
  const box = doc.getElementById('setup-import-result')!
  expect(box.hidden).toBe(false)
  const items = doc.getElementById('setup-import-list')!.querySelectorAll('.setup-import-item')
  expect(items.length).toBeGreaterThanOrEqual(3)
  expect(norm(doc.getElementById('setup-import-list'))).toContain('CLAUDE.md')
  expect(norm(doc.getElementById('setup-import-list'))).toContain('notes')
  expect(norm(doc.getElementById('setup-import-list'))).toContain('tidy')

  const rowFor = (text: string) =>
    items.find((item) => norm(item).includes(text))!
  await rowFor('CLAUDE.md').click()
  await rowFor('notes').click()
  await doc.getElementById('apply-setup-import')!.click()
  await renderer.flush(40)
  expect(bridge.calls.applySetupImport?.[0]).toEqual({
    ids: ['item-1', 'item-2'],
    cwd: 'C:/workspace',
  })
  expect(norm(box)).toContain('Imported')
  expect(norm(rowFor('tidy'))).toContain('not available')
})



