import { watch, type FSWatcher } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'

import { compactionThreshold } from '../../common/src/constants/compaction-policy'
import { byokReasoningEfforts } from '../../common/src/constants/reasoning-effort'
import type { MCPConfig } from '../../common/src/types/mcp'
import {
  applyAgentSetup,
  scanAgentSetup,
  type SetupImportItem,
  type SetupImportMcp,
  type SetupImportOptions,
  type SetupImportOutcome,
  type SetupImportResult,
} from '../../common/src/setup-import'
import type { ToolResultOutput } from '../../common/src/types/messages/content-part'
import type { AgentDefinition } from '../../common/src/templates/initial-agents-dir/types/agent-definition'
import { TurboCodeClient } from '../../sdk/src/client'
import {
  byokModelLimits,
  withByokReasoningEffort,
  type ByokConnection,
  type ByokConnectionPatch,
  type ByokConnectionStore,
  type ByokSecretStore,
} from '../../sdk/src/byok'
import type { RunState } from '../../sdk/src/run-state'

import { loadAgentDefinitions, resolveAgentId } from './agents'
import { describeErrorLine } from './errors'
import {
  AUTO_RETRY_DELAYS_MS,
  isRetryableProviderFailure,
  waitForRetry,
} from './retry'
import {
  scanLocalModels as probeLocalModels,
  type LocalModelServer,
} from './local-models'
import { imageContentParts, normalizeRunImages } from './images'
import {
  addMcpServer as writeMcpServer,
  loadMcpServers,
  removeMcpServer as eraseMcpServer,
  toView as toMcpView,
  type McpServerCheck,
  type McpServerInput,
  type McpServerView,
} from './mcp'
import { MCP_CHECK_TIMEOUT_MS, probeMcpServer } from './mcp-probe'
import { createConnectionStore } from './connections'
import {
  CheckpointStore,
  TurnCheckpoint,
  checkpointTargets,
} from './checkpoints'
import type {
  AddConnectionInput,
  AskUserAnswer,
  AskUserAnswerInput,
  CheckpointView,
  ConnectionView,
  FileEntry,
  HarnessEvent,
  LoadedThread,
  RunTurnInput,
  RunTurnResult,
  ThreadView,
  TurnOutput,
  UpdateConnectionInput,
  ValidateConnectionResult,
  WorkspaceFile,
} from './protocol'
import { isInterruptedRunState } from './recovery'
import { createVaultSecretStore } from './secure-store'
import {
  buildBranchState,
  buildThreadExport,
  matchThread,
  type ExportFormat,
  type ThreadSearchResult,
} from './session-tools'
import { ThreadStore } from './sessions'
import { TerminalRunner } from './terminal'
import {
  listWorkspaceFiles,
  readWorkspaceFile,
  resolveWorkspaceFile,
} from './workspace'

/**
 * The desktop host for the TurboCode agent harness.
 *
 * Everything runs in this process, against the user's own provider endpoint.
 * There is no server, no account and no key of ours: a run either reaches the
 * endpoint the user configured or it does not run at all.
 */

const normalizeAskAnswers = (answers: AskUserAnswer[] | undefined): AskUserAnswer[] => {
  if (!Array.isArray(answers)) return []
  const clean: AskUserAnswer[] = []
  for (const answer of answers) {
    if (!answer || typeof answer !== 'object') continue
    const index = Number(answer.questionIndex)
    if (!Number.isInteger(index) || index < 0) continue
    const entry: AskUserAnswer = { questionIndex: index }
    if (typeof answer.selectedOption === 'string' && answer.selectedOption) {
      entry.selectedOption = answer.selectedOption.slice(0, 500)
    }
    if (Array.isArray(answer.selectedOptions)) {
      const selected = answer.selectedOptions
        .filter((option): option is string => typeof option === 'string' && option.length > 0)
        .map((option) => option.slice(0, 500))
      if (selected.length) entry.selectedOptions = selected
    }
    if (typeof answer.otherText === 'string' && answer.otherText.trim()) {
      entry.otherText = answer.otherText.slice(0, 20_000)
    }
    clean.push(entry)
  }
  return clean
}

const sameFolder = (left: string, right: string): boolean => {
  const a = path.resolve(String(left ?? '').trim() || '.')
  const b = path.resolve(String(right ?? '').trim() || '.')
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b
}

const titleFrom = (prompt: string) => {
  const firstLine = prompt.trim().split('\n')[0]?.trim() ?? ''
  if (!firstLine) return 'New conversation'
  return firstLine.length > 70 ? `${firstLine.slice(0, 70)}…` : firstLine
}

// Local OpenAI-compatible servers usually accept any bearer value, so a blank
// key becomes the same `local` placeholder that scanned local models use.
const storedApiKey = (
  provider: AddConnectionInput['provider'],
  apiKey: string | undefined,
): string | undefined => {
  const trimmed = typeof apiKey === 'string' ? apiKey.trim() : ''
  if (trimmed) return trimmed
  return provider === 'openai-compatible' ? 'local' : apiKey
}

const toConnectionView = (connection: ByokConnection): ConnectionView => {
  let effectiveContextWindow: number | undefined
  let compactionAt: number | undefined
  try {
    const limits = byokModelLimits(connection)
    effectiveContextWindow = limits.contextWindow
    compactionAt = compactionThreshold(limits.maxContextLength)
  } catch {
    // A hand-edited entry with invalid limits just has no context readout.
  }
  return {
    id: connection.id,
    revision: connection.revision,
    name: connection.name,
    provider: connection.provider,
    model: connection.model,
    baseUrl: connection.baseUrl,
    contextWindow: connection.contextWindow,
    maxOutputTokens: connection.maxOutputTokens,
    effectiveContextWindow,
    compactionAt,
    updatedAt: connection.updatedAt,
  }
}

const contextTokensFrom = (state: RunState | null): number | undefined => {
  const value = state?.sessionState?.mainAgentState?.contextTokenCount
  return typeof value === 'number' && Number.isFinite(value)
    ? value
    : undefined
}

export class HarnessHost {
  private readonly dataDir: string
  private readonly connections: ByokConnectionStore
  private readonly threads: ThreadStore
  private readonly checkpoints: CheckpointStore
  private readonly emit: (event: HarnessEvent) => void
  private readonly agentDefinitions: AgentDefinition[]
  private readonly agentId: string
  private readonly running = new Map<string, AbortController>()
  private readonly controllers = new Set<AbortController>()
  private readonly askRequests = new Map<
    string,
    { threadId: string; resolve: (payload: AskUserAnswerInput) => void }
  >()
  private askSequence = 0
  private readonly retryDelaysMs: readonly number[]
  private readonly waitForRetry: (ms: number, signal: AbortSignal) => Promise<boolean>
  private readonly createClient: (
    options: ConstructorParameters<typeof TurboCodeClient>[0],
  ) => Pick<TurboCodeClient, 'run'>
  private readonly lastFailed = new Map<
    string,
    { input: RunTurnInput; previousRun: RunState | null }
  >()
  private workspaceWatcher: FSWatcher | null = null
  private watchedCwd: string | null = null
  private filesChangedTimer: ReturnType<typeof setTimeout> | null = null
  private readonly terminal: TerminalRunner
  private readonly mcpCheckTimeoutMs: number
  private mcpServers: Record<string, MCPConfig> = {}
  private readonly mcpChecks = new Map<string, McpServerCheck>()
  private readonly mcpReady: Promise<void>
  private readonly setupImportRoots: SetupImportOptions

  constructor(options: {
    dataDir: string
    emit: (event: HarnessEvent) => void
    /** Overridden by harness checks that run outside a window. */
    secretStore?: ByokSecretStore
    /** Overridden by checks that need a small test agent. */
    agentDefinitions?: AgentDefinition[]
    agentId?: string
    /** Overridden by checks so retry backoff runs without waiting. */
    retry?: {
      delaysMs?: readonly number[]
      wait?: (ms: number, signal: AbortSignal) => Promise<boolean>
    }
    /** Overridden by checks that need scripted provider attempts. */
    createClient?: (
      options: ConstructorParameters<typeof TurboCodeClient>[0],
    ) => Pick<TurboCodeClient, 'run'>
    /** Overridden by checks so a slow server does not add a long wait. */
    mcpCheckTimeoutMs?: number
    /** Overridden by checks so setup import reads a temporary home folder. */
    setupImportRoots?: SetupImportOptions
  }) {
    this.emit = options.emit
    this.dataDir = options.dataDir
    this.agentDefinitions = options.agentDefinitions ?? loadAgentDefinitions()
    this.agentId =
      options.agentId ??
      (options.agentDefinitions
        ? (options.agentDefinitions[0]?.id ?? resolveAgentId())
        : resolveAgentId())
    const secrets: ByokSecretStore =
      options.secretStore ??
      createVaultSecretStore(path.join(options.dataDir, 'vault'))
    this.connections = createConnectionStore({
      directory: path.join(options.dataDir, 'connections'),
      secretStore: secrets,
    })
    this.threads = new ThreadStore(path.join(options.dataDir, 'sessions'))
    this.checkpoints = new CheckpointStore(options.dataDir)
    this.retryDelaysMs = options.retry?.delaysMs ?? AUTO_RETRY_DELAYS_MS
    this.waitForRetry = options.retry?.wait ?? waitForRetry
    this.mcpCheckTimeoutMs = options.mcpCheckTimeoutMs ?? MCP_CHECK_TIMEOUT_MS
    this.setupImportRoots = options.setupImportRoots ?? {}
    this.createClient = options.createClient ?? ((clientOptions) => new TurboCodeClient(clientOptions))
    this.terminal = new TerminalRunner((event) => this.emit(event))
    // A broken or missing file means "no servers", never a failed start.
    this.mcpReady = loadMcpServers(this.dataDir)
      .then((servers) => {
        this.mcpServers = servers
      })
      .catch(() => {})
  }

  async listMcpServers(): Promise<McpServerView[]> {
    await this.mcpReady
    return Object.entries(this.mcpServers).map(([name, config]) =>
      toMcpView(name, config, this.mcpChecks.get(name)),
    )
  }

  async addMcpServer(input: McpServerInput): Promise<McpServerView[]> {
    await this.mcpReady
    this.mcpServers = await writeMcpServer(this.dataDir, input)
    this.mcpChecks.delete(input.name.trim())
    return this.listMcpServers()
  }

  async removeMcpServer(name: string): Promise<McpServerView[]> {
    await this.mcpReady
    this.mcpServers = await eraseMcpServer(this.dataDir, name)
    this.mcpChecks.delete(name)
    return this.listMcpServers()
  }

  /** Connect to one saved server, list its tools and remember the result. */
  async checkMcpServer(input: {
    name: string
    timeoutMs?: number
  }): Promise<McpServerView[]> {
    await this.mcpReady
    const name = String(input.name ?? '').trim()
    const config = this.mcpServers[name]
    if (!config) throw new Error('That MCP server is not saved.')
    const result = await probeMcpServer(config, {
      timeoutMs: input.timeoutMs ?? this.mcpCheckTimeoutMs,
    })
    // A server removed or replaced during the check keeps no stale result.
    if (this.mcpServers[name] !== config) return this.listMcpServers()
    this.mcpChecks.set(name, {
      status: result.ok ? 'ready' : 'error',
      tools: result.tools,
      ...(result.error ? { error: result.error } : {}),
      checkedAt: new Date().toISOString(),
      durationMs: result.durationMs,
    })
    return this.listMcpServers()
  }

  /** Find setup files from other coding tools on this computer. */
  async scanSetupImport(): Promise<{ items: SetupImportItem[] }> {
    return scanAgentSetup(this.setupImportRoots)
  }

  /**
   * Apply reviewed setup items. Instructions append to the open folder's
   * AGENTS.md; MCP servers join the app's own server list without overwriting
   * an existing entry. Skills, commands and hooks have no local store here.
   */
  async applySetupImport(input: {
    ids: string[]
    cwd: string
  }): Promise<{ results: SetupImportResult[] }> {
    const cwd = String(input.cwd ?? '').trim()
    if (!cwd) throw new Error('Choose a folder before importing setup.')
    const root = path.resolve(cwd)
    const rootStat = await fs.stat(root).catch(() => null)
    if (!rootStat || !rootStat.isDirectory()) {
      throw new Error('Choose an existing folder before importing setup.')
    }
    await this.mcpReady
    const ids = Array.isArray(input.ids)
      ? [...new Set(input.ids.filter((id): id is string => typeof id === 'string'))]
      : []
    if (!ids.length) return { results: [] }

    return applyAgentSetup(this.setupImportRoots, ids, {
      skill: async (): Promise<SetupImportOutcome> => 'unsupported',
      hook: async (): Promise<SetupImportOutcome> => 'unsupported',
      instructions: async (text, item) => this.importInstructions(root, text, item),
      mcp: async (name, config) => this.importMcpServer(name, config),
    })
  }

  private async importInstructions(
    root: string,
    text: string,
    item: SetupImportItem,
  ): Promise<SetupImportOutcome> {
    const target = path.join(root, 'AGENTS.md')
    const relative = path.relative(root, target)
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      throw new Error('That file is outside the working folder.')
    }
    const stat = await fs.lstat(target).catch(() => null)
    if (stat?.isSymbolicLink()) throw new Error('Linked instructions cannot be changed.')
    if (stat && !stat.isFile()) throw new Error('The instructions path is not a file.')
    const existing = stat ? await fs.readFile(target, 'utf8') : ''
    const trimmed = text.trim()
    if (!trimmed) return 'unchanged'
    if (existing.includes(trimmed)) return 'unchanged'
    const body = existing.trimEnd()
    const next = body ? `${body}\n\n${trimmed}\n` : `${trimmed}\n`
    await fs.writeFile(target, next, 'utf8')
    return 'imported'
  }

  private async importMcpServer(
    name: string,
    config: SetupImportMcp,
  ): Promise<SetupImportOutcome> {
    const input: McpServerInput =
      config.type === 'stdio'
        ? {
            name,
            type: 'stdio',
            command: config.command,
            args: config.args,
            env: config.env,
          }
        : {
            name,
            type: 'http',
            url: config.url,
            headers: config.headers,
          }
    const existing = this.mcpServers[name]
    if (existing) {
      return JSON.stringify(existing) === JSON.stringify(config) ? 'unchanged' : 'conflict'
    }
    this.mcpServers = await writeMcpServer(this.dataDir, input)
    this.mcpChecks.delete(name)
    return 'imported'
  }

  /** Stop anything the app started before it closes. */
  dispose(): void {
    this.stopAll('The app closed before this turn finished.')
    for (const pending of [...this.askRequests.values()]) {
      pending.resolve({ requestId: '', skipped: true })
    }
    this.askRequests.clear()
    this.stopWatching()
    this.terminal.killAll()
  }

  /** Abort every active turn and release its pending question. */
  stopAll(reason = 'The app closed before this turn finished.'): void {
    const active = new Set<AbortController>(this.controllers)
    for (const controller of this.running.values()) active.add(controller)
    for (const controller of active) controller.abort(new Error(reason))
    for (const threadId of [...this.running.keys()]) this.cancelAskRequests(threadId)
  }

  /** Resolve one pending ask_user question with the renderer's answers. */
  async answerAskUser(input: AskUserAnswerInput): Promise<void> {
    const requestId = String(input?.requestId ?? '').trim()
    const pending = this.askRequests.get(requestId)
    if (!pending) throw new Error('That question is no longer waiting for an answer.')
    const payload: AskUserAnswerInput =
      input.skipped === true
        ? { requestId, skipped: true }
        : { requestId, skipped: false, answers: normalizeAskAnswers(input.answers) }
    pending.resolve(payload)
  }

  private cancelAskRequests(threadId: string): void {
    for (const [requestId, pending] of [...this.askRequests]) {
      if (pending.threadId === threadId) pending.resolve({ requestId, skipped: true })
    }
  }

  private requestAskUser(
    threadId: string,
    input: { questions?: unknown },
    toolCallId?: string,
  ): Promise<ToolResultOutput[]> {
    const questions = Array.isArray(input?.questions) ? input.questions : []
    const requestId = `ask-${++this.askSequence}-${crypto.randomUUID()}`
    return new Promise<ToolResultOutput[]>((resolve) => {
      this.askRequests.set(requestId, {
        threadId,
        resolve: (payload) => {
          if (!this.askRequests.has(requestId)) return
          this.askRequests.delete(requestId)
          this.emit({ type: 'ask-user-closed', requestId })
          resolve([
            {
              type: 'json',
              value: payload.skipped
                ? { skipped: true }
                : { answers: payload.answers ?? [] },
            },
          ])
        },
      })
      this.emit({
        type: 'ask-user',
        requestId,
        threadId,
        ...(toolCallId ? { toolCallId } : {}),
        questions: questions as import('./protocol').AskUserQuestion[],
      })
    })
  }

  runCommand(input: { id: string; cwd: string; command: string }): { started: boolean } {
    return this.terminal.run(input)
  }

  killCommand(id: string): void {
    this.terminal.kill(id)
  }

  /** True while a turn is in flight for this conversation. */
  isRunning(threadId: string): boolean {
    return this.running.has(threadId)
  }

  async listConnections(): Promise<ConnectionView[]> {
    const saved = await this.connections.list()
    return saved.map(toConnectionView)
  }

  async addConnection(input: AddConnectionInput): Promise<ConnectionView> {
    const created = await this.connections.create({
      name: input.name,
      provider: input.provider,
      model: input.model,
      baseUrl: input.baseUrl,
      apiKey: storedApiKey(input.provider, input.apiKey),
      contextWindow: input.contextWindow,
      maxOutputTokens: input.maxOutputTokens,
    })
    return toConnectionView(created)
  }

  async removeConnection(input: { id: string; revision: number }): Promise<void> {
    await this.connections.remove(input)
  }

  async updateConnection(input: UpdateConnectionInput): Promise<ConnectionView> {
    // Only the fields that were actually sent reach the store: an explicit
    // `undefined` would overwrite a saved limit instead of leaving it alone.
    const patch: ByokConnectionPatch = {}
    const incoming = input.patch ?? {}
    if (incoming.name !== undefined) patch.name = incoming.name
    if (incoming.model !== undefined) patch.model = incoming.model
    if (incoming.baseUrl !== undefined) patch.baseUrl = incoming.baseUrl
    if (incoming.apiKey) patch.apiKey = incoming.apiKey
    if (incoming.contextWindow !== undefined) patch.contextWindow = incoming.contextWindow
    if (incoming.maxOutputTokens !== undefined) patch.maxOutputTokens = incoming.maxOutputTokens
    const updated = await this.connections.update({
      id: input.id,
      revision: input.revision,
      patch,
    })
    return toConnectionView(updated)
  }

  reasoningEfforts(input: { provider: string }): Promise<string[]> {
    return Promise.resolve([...byokReasoningEfforts(input.provider ?? '')])
  }

  async validateConnection(input: {
    id: string
    revision: number
  }): Promise<ValidateConnectionResult> {
    const result = await this.connections.validate(input)
    if (result.ok) {
      return {
        ok: true,
        modelListed: result.modelListed,
        availableModels: result.availableModels,
        message: result.modelListed === false
          ? 'The endpoint answered, but it does not list this model. This still works when the endpoint routes model ids it does not list.'
          : undefined,
      }
    }
    return { ok: false, message: describeErrorLine(result.message) }
  }

  async listFiles(input: { cwd: string }): Promise<FileEntry[]> {
    return listWorkspaceFiles(input.cwd)
  }

  async readFile(input: { cwd: string; path: string }): Promise<WorkspaceFile> {
    return readWorkspaceFile(input.cwd, input.path)
  }

  /** Resolve a workspace file after checking it is inside the folder. */
  resolveFileForOpen(input: { cwd: string; path: string }): Promise<string> {
    return resolveWorkspaceFile(input.cwd, input.path)
  }

  /** Watch the open folder for external changes; null stops watching. */
  async watchFiles(input: { cwd: string | null }): Promise<void> {
    this.stopWatching()
    const raw = input.cwd?.trim()
    if (!raw) return
    const root = path.resolve(raw)
    const stat = await fs.stat(root).catch(() => null)
    if (!stat?.isDirectory()) return

    const ignored = (filename: unknown) =>
      /(^|[\\/])(node_modules|\.git|dist|build|out|\.next|\.nuxt|\.cache|coverage|\.venv|venv|__pycache__|target)([\\/]|$)/.test(
        String(filename ?? ''),
      )
    const start = (recursive: boolean) => {
      const watcher = watch(
        root,
        recursive ? { recursive: true } : {},
        (_event, filename) => {
          if (ignored(filename)) return
          this.scheduleFilesChanged(root)
        },
      )
      watcher.on('error', () => {
        if (this.workspaceWatcher === watcher) this.stopWatching()
      })
      this.workspaceWatcher = watcher
      this.watchedCwd = root
    }

    try {
      start(true)
    } catch {
      try {
        start(false)
      } catch {
        this.stopWatching()
      }
    }
  }

  async listThreads(): Promise<ThreadView[]> {
    const records = await this.threads.list()
    const views: ThreadView[] = []
    for (const record of records) {
      let state: RunState | null
      try {
        state = await this.threads.get(record.id)
      } catch {
        // One damaged conversation file must not hide the healthy history.
        continue
      }
      views.push({
        id: record.id,
        title: record.title,
        cwd: record.cwd,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
        messageCount: ThreadStore.messageCount(state),
        interrupted: isInterruptedRunState(state),
      })
    }
    return views
  }

  async loadThread(input: { threadId: string }): Promise<LoadedThread> {
    const record = (await this.threads.list()).find(
      (entry) => entry.id === input.threadId,
    )
    let runState: RunState | null
    try {
      runState = await this.threads.get(input.threadId)
    } catch {
      throw new Error(
        'The saved history for this conversation is damaged and cannot be opened.',
      )
    }
    const contextTokens = contextTokensFrom(runState)
    return {
      runState,
      interrupted: isInterruptedRunState(runState),
      ...(record?.cwd ? { cwd: record.cwd } : {}),
      ...(contextTokens !== undefined ? { contextTokens } : {}),
    }
  }

  async renameThread(input: { threadId: string; title: string }): Promise<void> {
    await this.threads.rename(input.threadId, input.title)
  }

  /** Search titles and visible message text across saved conversations. */
  async searchThreads(input: { query: string; limit?: number }): Promise<ThreadSearchResult[]> {
    const query = String(input.query ?? '').trim()
    if (!query) return []
    const limit =
      typeof input.limit === 'number' && Number.isFinite(input.limit)
        ? Math.min(100, Math.max(1, Math.floor(input.limit)))
        : 50
    const records = await this.threads.list()
    const results: ThreadSearchResult[] = []
    for (const record of records) {
      let state: RunState | null
      try {
        state = await this.threads.get(record.id)
      } catch {
        continue
      }
      const match = matchThread(state, record.title, query)
      if (!match) continue
      results.push({
        threadId: record.id,
        title: record.title,
        updatedAt: record.updatedAt,
        messageCount: ThreadStore.messageCount(state),
        ...match,
      })
    }
    results.sort(
      (a, b) =>
        Number(b.titleMatch) - Number(a.titleMatch) ||
        b.updatedAt.localeCompare(a.updatedAt),
    )
    return results.slice(0, limit)
  }

  /** Build the saved conversation as Markdown or JSON for export. */
  async exportThread(input: {
    threadId: string
    format?: ExportFormat
  }): Promise<{ filename: string; content: string; format: ExportFormat }> {
    const threadId = input.threadId?.trim()
    if (!threadId) throw new Error('A conversation is needed to export.')
    const record = (await this.threads.list()).find((entry) => entry.id === threadId)
    if (!record) throw new Error('That conversation no longer exists.')
    const state = await this.threads.get(threadId)
    return buildThreadExport(record, state, input.format === 'json' ? 'json' : 'markdown')
  }

  /** Copy saved history up to a message boundary into a new conversation. */
  async branchThread(input: {
    threadId: string
    messageIndex: number
    includeMessage: boolean
  }): Promise<{ threadId: string; title: string }> {
    const sourceId = input.threadId?.trim()
    if (!sourceId) throw new Error('A conversation is needed to branch.')
    if (this.running.has(sourceId)) {
      throw new Error('Stop the turn before branching this conversation.')
    }
    const record = (await this.threads.list()).find((entry) => entry.id === sourceId)
    if (!record) throw new Error('That conversation no longer exists.')
    const source = await this.threads.get(sourceId)
    if (!source) throw new Error('This conversation has no saved messages to branch from.')
    const state = buildBranchState(source, input.messageIndex, input.includeMessage === true)
    const title = `Branch: ${record.title}`.slice(0, 120)
    const created = await this.threads.create({ title, cwd: record.cwd })
    await this.threads.save(created.id, state, { cwd: record.cwd, title })
    return { threadId: created.id, title }
  }

  async removeThread(input: { threadId: string }): Promise<void> {
    this.running.get(input.threadId)?.abort(new Error('Conversation closed.'))
    this.cancelAskRequests(input.threadId)
    this.lastFailed.delete(input.threadId)
    await this.threads.remove(input.threadId)
    await this.checkpoints.removeThread(input.threadId).catch(() => {})
  }

  /** Probe the fixed loopback ports for Ollama and LM Studio model lists. */
  scanLocalModels(): Promise<LocalModelServer[]> {
    return probeLocalModels()
  }

  /** Re-run the last failed turn from the state before it started. */
  async retryLastTurn(input: { threadId: string }): Promise<RunTurnResult> {
    const threadId = input.threadId?.trim()
    if (!threadId) throw new Error('A conversation is needed to retry a turn.')
    if (this.running.has(threadId)) throw new Error('A turn is already running.')
    const failed = this.lastFailed.get(threadId)
    if (!failed) throw new Error('There is no failed turn to retry.')
    return this.executeTurn(failed.input, { previousRun: failed.previousRun })
  }

  async listCheckpoints(input: { threadId: string }): Promise<CheckpointView[]> {
    return this.checkpoints.list(input.threadId)
  }

  async revertCheckpointFile(input: {
    checkpointId: string
    path: string
  }): Promise<CheckpointView[]> {
    return this.checkpoints.revertFile(input.checkpointId, input.path)
  }

  async revertCheckpoint(input: { checkpointId: string }): Promise<CheckpointView[]> {
    return this.checkpoints.revertTurn(input.checkpointId)
  }

  stop(threadId: string): void {
    this.running
      .get(threadId)
      ?.abort(new Error('Stopped by the user.'))
    this.cancelAskRequests(threadId)
  }

  private scheduleFilesChanged(root: string): void {
    if (this.watchedCwd !== root) return
    if (this.filesChangedTimer) clearTimeout(this.filesChangedTimer)
    this.filesChangedTimer = setTimeout(() => {
      this.filesChangedTimer = null
      if (this.watchedCwd !== root) return
      this.emit({ type: 'files-changed', cwd: root })
    }, 200)
    ;(this.filesChangedTimer as unknown as { unref?: () => void }).unref?.()
  }

  private stopWatching(): void {
    if (this.filesChangedTimer) {
      clearTimeout(this.filesChangedTimer)
      this.filesChangedTimer = null
    }
    this.workspaceWatcher?.close()
    this.workspaceWatcher = null
    this.watchedCwd = null
  }

  /**
   * One prompt, one turn.
   *
   * The history is pinned to the provider connection that produced it. A user
   * picking a connection for this turn is an explicit choice, so the history may
   * move with them; the harness refuses to move for any other reason.
   */
  async runTurn(input: RunTurnInput): Promise<RunTurnResult> {
    return this.executeTurn(input)
  }

  private async executeTurn(
    input: RunTurnInput,
    retryBase?: { previousRun: RunState | null },
  ): Promise<RunTurnResult> {
    const requestedThreadId = input.threadId?.trim() || undefined
    const controller = new AbortController()
    const claim = { threadId: requestedThreadId }
    if (requestedThreadId) {
      if (this.running.has(requestedThreadId)) {
        throw new Error('A turn is already running for this conversation.')
      }
      // Claim the conversation before the first await so two overlapping
      // calls cannot both start on the same saved conversation.
      this.running.set(requestedThreadId, controller)
    }
    this.controllers.add(controller)
    try {
      return await this.executeClaimedTurn(input, retryBase, controller, claim)
    } catch (error) {
      if (claim.threadId && this.running.get(claim.threadId) === controller) {
        this.running.delete(claim.threadId)
      }
      throw error
    } finally {
      this.controllers.delete(controller)
    }
  }

  private async executeClaimedTurn(
    input: RunTurnInput,
    retryBase: { previousRun: RunState | null } | undefined,
    controller: AbortController,
    claim: { threadId: string | undefined },
  ): Promise<RunTurnResult> {
    const retry = retryBase !== undefined

    const images = normalizeRunImages(input.images)
    const prompt =
      (input.prompt ?? '').trim() ||
      (images.length ? 'See attached image(s)' : '')
    if (!prompt) throw new Error('A turn needs a prompt.')
    const content = images.length ? imageContentParts(images) : undefined

    const saved = await this.connections.list()
    const selected = saved.find(
      (connection) => connection.id === input.connectionId,
    )
    if (!selected) {
      throw new Error('Select a provider connection before sending a prompt.')
    }

    let threadId = claim.threadId
    let previousRun: RunState | null = null
    let turnCwd = input.cwd
    if (threadId) {
      const record = (await this.threads.list()).find(
        (entry) => entry.id === threadId,
      )
      if (record?.cwd) {
        if (!sameFolder(record.cwd, input.cwd)) {
          throw new Error(
            `This conversation belongs to ${record.cwd}. Open it to use that folder.`,
          )
        }
        turnCwd = record.cwd
      }
      if (!retry) this.lastFailed.delete(threadId)
      previousRun = retry ? (retryBase?.previousRun ?? null) : await this.threads.get(threadId)
    } else {
      const record = await this.threads.create({
        title: titleFrom(prompt),
        cwd: turnCwd,
      })
      threadId = record.id
    }
    const turnInput: RunTurnInput = { ...input, cwd: turnCwd, threadId }

    this.running.set(threadId, controller)
    claim.threadId = threadId

    // A checkpoint is written periodically while the turn runs so a crash or a
    // closed window does not lose the in-flight work.
    const checkpoint = (snapshot: RunState) => {
      void this.threads
        .save(threadId!, snapshot, { cwd: turnCwd })
        .catch(() => {})
    }

    // File snapshots are captured before each editing tool runs. Each edit
    // flushes the changed files so a crash during the turn still leaves undo.
    const turnFiles = new TurnCheckpoint(turnCwd)
    const editingCalls = new Set<string>()
    let fileCheckpointId: string | null = null
    let fileCheckpointSignature = ''
    let checkpointQueue: Promise<void> = Promise.resolve()
    const saveFileCheckpoint = async () => {
      const work = async () => {
        try {
          const changed = await turnFiles.finish()
          if (!changed.length) {
            if (fileCheckpointId) {
              await this.checkpoints.remove(fileCheckpointId)
              fileCheckpointId = null
              fileCheckpointSignature = ''
            }
            return
          }
          const signature = JSON.stringify(
            changed.map((file) => [file.path, file.change, file.afterHash]),
          )
          if (fileCheckpointId && signature === fileCheckpointSignature) return
          const saved = await this.checkpoints.save({
            ...(fileCheckpointId ? { id: fileCheckpointId } : {}),
            threadId: threadId!,
            cwd: turnCwd,
            prompt,
            files: changed,
          })
          fileCheckpointId = saved.id
          fileCheckpointSignature = signature
          this.emit({ type: 'checkpoint', checkpoint: saved })
        } catch (error) {
          console.error('[checkpoint]', error)
        }
      }
      checkpointQueue = checkpointQueue.then(work)
      return checkpointQueue
    }

    // Saved MCP servers belong to the agent this app runs; a subagent's own
    // list stays exactly as it was bundled.
    await this.mcpReady
    if (controller.signal.aborted) {
      throw new Error('The turn stopped before it started.')
    }
    const definitions = Object.keys(this.mcpServers).length
      ? this.agentDefinitions.map((definition) =>
          definition.id === this.agentId
            ? {
                ...definition,
                mcpServers: { ...definition.mcpServers, ...this.mcpServers },
              }
            : definition,
        )
      : this.agentDefinitions

    this.emit({ type: 'turn-start', threadId, agentId: this.agentId })

    const maxAttempts = 1 + this.retryDelaysMs.length
    let toolCallHappened = false

    try {
      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        let sawProgress = false
        let result: RunState | null = null
        let failure: {
          message: string
          statusCode?: number
          error?: unknown
          result?: RunState
          output: TurnOutput
        } | null = null

        try {
          // Resolve the current connection for every attempt, so a manual retry
          // after editing the provider uses the updated key and revision.
          const current = (await this.connections.list()).find(
            (connection) => connection.id === selected.id,
          )
          if (!current) {
            throw new Error('Select a provider connection before sending a prompt.')
          }
          const resolved = withByokReasoningEffort(
            await this.connections.resolve({
              id: current.id,
              revision: current.revision,
            }),
            input.reasoningEffort,
          )

          const client = this.createClient({
            cwd: turnCwd,
            // A direct run never reaches a remote agent registry; the definitions are
            // the ones bundled in this app.
            agentDefinitions: definitions,
            disableAgentRegistry: true,
            byok: resolved,
            overrideTools: {
              ask_user: (toolInput, context) =>
                this.requestAskUser(threadId!, toolInput, context?.toolCallId),
            },
            handleEvent: (event) => {
              if (event.type === 'error') {
                // A sourceless error is followed by the final turn-error. Keep
                // failed attempts quiet so an automatic retry does not flash an
                // error card before it succeeds.
                if (!event.source) return
              }
              if (event.type === 'tool_call') {
                toolCallHappened = true
                sawProgress = true
                const targets = checkpointTargets(event.toolName, event.input)
                for (const target of targets) turnFiles.capture(target)
                if (targets.length && typeof event.toolCallId === 'string') {
                  editingCalls.add(event.toolCallId)
                }
              } else if (event.type === 'tool_result') {
                if (
                  typeof event.toolCallId === 'string' &&
                  editingCalls.delete(event.toolCallId)
                ) {
                  void saveFileCheckpoint()
                }
              } else if (event.type === 'text' && event.text) {
                sawProgress = true
              }
              this.emit({ type: 'event', event })
            },
            handleStreamChunk: (chunk) => {
              if (typeof chunk === 'string') {
                if (chunk.length) sawProgress = true
                this.emit({ type: 'text-delta', text: chunk })
                return
              }
              if (chunk.type === 'reasoning_chunk') {
                if (chunk.chunk) sawProgress = true
                this.emit({
                  type: 'reasoning-delta',
                  text: chunk.chunk,
                  agentId: chunk.agentId,
                })
                return
              }
              if (chunk.chunk) sawProgress = true
              this.emit({
                type: 'subagent-text-delta',
                text: chunk.chunk,
                agentId: chunk.agentId,
                agentType: chunk.agentType,
              })
            },
            handleToolInput: (event) => {
              if (event.delta) sawProgress = true
              this.emit({
                type: 'tool-input-delta',
                inputId: event.inputId,
                toolName: event.toolName,
                delta: event.delta,
                done: event.done === true,
              })
            },
            onUsage: (usage) => {
              this.emit({ type: 'usage', usage })
            },
            onCompactionStart: (data) => {
              this.emit({ type: 'compaction-start', trigger: String(data.trigger) })
            },
            onCompaction: (data) => {
              this.emit({
                type: 'compaction',
                data: {
                  trigger: String(data.trigger),
                  ...(typeof data.thresholdTokens === 'number'
                    ? { thresholdTokens: data.thresholdTokens }
                    : {}),
                  ...(typeof data.preTokens === 'number'
                    ? { preTokens: data.preTokens }
                    : {}),
                  ...(typeof data.durationMs === 'number'
                    ? { durationMs: data.durationMs }
                    : {}),
                },
              })
            },
            onCompactionEnd: () => {
              this.emit({ type: 'compaction-end' })
            },
            onStateSnapshot: checkpoint,
          })

          result = await client.run({
            agent: this.agentId,
            prompt,
            ...(content ? { content } : {}),
            previousRun: previousRun ?? undefined,
            cwd: turnCwd,
            signal: controller.signal,
            allowInferenceSourceChange: input.allowConnectionChange ?? true,
          })
        } catch (error) {
          failure = {
            message:
              error instanceof Error
                ? error.message
                : typeof error === 'string'
                  ? error
                  : String(error ?? 'The turn could not run.'),
            error,
            output: { type: 'error', message: describeErrorLine(error) },
          }
        }

        if (result && result.output.type !== 'error') {
          await this.threads.save(threadId, result, { cwd: turnCwd })
          await saveFileCheckpoint()
          this.lastFailed.delete(threadId)
          this.emit({ type: 'turn-end', threadId, output: result.output })
          const contextTokens = contextTokensFrom(result)
          return {
            threadId,
            output: result.output,
            ...(contextTokens !== undefined ? { contextTokens } : {}),
          }
        }

        if (result && result.output.type === 'error') {
          failure = {
            message: result.output.message,
            ...(typeof result.output.statusCode === 'number'
              ? { statusCode: result.output.statusCode }
              : {}),
            result,
            output: result.output,
          }
        }
        if (!failure) throw new Error('The turn ended without a result.')

        const aborted = controller.signal.aborted
        if (
          !aborted &&
          !toolCallHappened &&
          !sawProgress &&
          attempt < maxAttempts &&
          isRetryableProviderFailure({
            message: failure.message,
            ...(failure.statusCode !== undefined
              ? { statusCode: failure.statusCode }
              : {}),
            ...(failure.error !== undefined ? { error: failure.error } : {}),
          })
        ) {
          this.emit({
            type: 'retry',
            threadId,
            attempt: attempt + 1,
            maxAttempts,
            message: describeErrorLine(failure.error ?? failure.message),
          })
          const waited = await this.waitForRetry(
            this.retryDelaysMs[attempt - 1] ?? 0,
            controller.signal,
          )
          if (waited) continue
          failure = {
            message: 'Stopped.',
            error: new Error('Stopped by the user.'),
            output: { type: 'error', message: 'Stopped.' },
          }
        }

        if (failure.result) {
          await this.threads.save(threadId, failure.result, { cwd: turnCwd })
        }
        await saveFileCheckpoint()

        // A manual retry repeats the prompt from the state before the turn. Do
        // not offer it after a tool ran, because repeating tool effects is not safe.
        const canRetry = !controller.signal.aborted && !toolCallHappened
        if (canRetry) {
          this.lastFailed.set(threadId, { input: turnInput, previousRun })
        } else {
          this.lastFailed.delete(threadId)
        }
        this.emit({
          type: 'turn-error',
          threadId,
          message: describeErrorLine(failure.error ?? failure.message),
          ...(canRetry ? { canRetry: true } : {}),
        })
        this.emit({ type: 'turn-end', threadId, output: failure.output })
        const contextTokens = failure.result
          ? contextTokensFrom(failure.result)
          : undefined
        return {
          threadId,
          output: failure.output,
          ...(contextTokens !== undefined ? { contextTokens } : {}),
        }
      }
      throw new Error('The turn ended without a result.')
    } catch (error) {
      await saveFileCheckpoint()
      const message = describeErrorLine(error)
      this.emit({ type: 'turn-error', threadId, message })
      this.emit({
        type: 'turn-end',
        threadId,
        output: { type: 'error', message },
      })
      return { threadId, output: { type: 'error', message } }
    } finally {
      this.running.delete(threadId)
    }
  }
}
