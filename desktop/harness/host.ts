// Must come first: the runtime validates its public configuration when it is
// evaluated, so these defaults have to exist before the import below.
import './env'

import path from 'node:path'

import { compactionThreshold } from '../../common/src/constants/compaction-policy'
import { byokReasoningEfforts } from '../../common/src/constants/reasoning-effort'
import type { MCPConfig } from '../../common/src/types/mcp'
import type { AgentDefinition } from '../../common/src/templates/initial-agents-dir/types/agent-definition'
import { TurboCodeClient } from '../../sdk/src/index'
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
import { imageContentParts, normalizeRunImages } from './images'
import {
  addMcpServer as writeMcpServer,
  loadMcpServers,
  removeMcpServer as eraseMcpServer,
  toView as toMcpView,
  type McpServerInput,
  type McpServerView,
} from './mcp'
import { createConnectionStore } from './connections'
import {
  CheckpointStore,
  TurnCheckpoint,
  checkpointTargets,
} from './checkpoints'
import type {
  AddConnectionInput,
  CheckpointView,
  ConnectionView,
  FileEntry,
  HarnessEvent,
  LoadedThread,
  RunTurnInput,
  RunTurnResult,
  ThreadView,
  UpdateConnectionInput,
  ValidateConnectionResult,
  WorkspaceFile,
} from './protocol'
import { isInterruptedRunState } from './recovery'
import { createVaultSecretStore } from './secure-store'
import { ThreadStore } from './sessions'
import { TerminalRunner } from './terminal'
import { listWorkspaceFiles, readWorkspaceFile } from './workspace'

/**
 * The desktop host for the TurboCode agent harness.
 *
 * Everything runs in this process, against the user's own provider endpoint.
 * There is no server, no account and no key of ours: a run either reaches the
 * endpoint the user configured or it does not run at all.
 */

const titleFrom = (prompt: string) => {
  const firstLine = prompt.trim().split('\n')[0]?.trim() ?? ''
  if (!firstLine) return 'New conversation'
  return firstLine.length > 70 ? `${firstLine.slice(0, 70)}…` : firstLine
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
  private readonly terminal: TerminalRunner
  private mcpServers: Record<string, MCPConfig> = {}
  private readonly mcpReady: Promise<void>

  constructor(options: {
    dataDir: string
    emit: (event: HarnessEvent) => void
    /** Overridden by harness checks that run outside a window. */
    secretStore?: ByokSecretStore
    /** Overridden by checks that need a small test agent. */
    agentDefinitions?: AgentDefinition[]
    agentId?: string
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
    return Object.entries(this.mcpServers).map(([name, config]) => toMcpView(name, config))
  }

  async addMcpServer(input: McpServerInput): Promise<McpServerView[]> {
    await this.mcpReady
    this.mcpServers = await writeMcpServer(this.dataDir, input)
    return this.listMcpServers()
  }

  async removeMcpServer(name: string): Promise<McpServerView[]> {
    await this.mcpReady
    this.mcpServers = await eraseMcpServer(this.dataDir, name)
    return this.listMcpServers()
  }

  /** Stop anything the app started before it closes. */
  dispose(): void {
    this.terminal.killAll()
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
      apiKey: input.apiKey,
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

  async listThreads(): Promise<ThreadView[]> {
    const records = await this.threads.list()
    const views: ThreadView[] = []
    for (const record of records) {
      const state = await this.threads.get(record.id)
      views.push({
        id: record.id,
        title: record.title,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
        messageCount: ThreadStore.messageCount(state),
        interrupted: isInterruptedRunState(state),
      })
    }
    return views
  }

  async loadThread(input: { threadId: string }): Promise<LoadedThread> {
    const runState = await this.threads.get(input.threadId)
    const contextTokens = contextTokensFrom(runState)
    return {
      runState,
      interrupted: isInterruptedRunState(runState),
      ...(contextTokens !== undefined ? { contextTokens } : {}),
    }
  }

  async renameThread(input: { threadId: string; title: string }): Promise<void> {
    await this.threads.rename(input.threadId, input.title)
  }

  async removeThread(input: { threadId: string }): Promise<void> {
    this.running.get(input.threadId)?.abort(new Error('Conversation closed.'))
    await this.threads.remove(input.threadId)
    await this.checkpoints.removeThread(input.threadId).catch(() => {})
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
  }

  /**
   * One prompt, one turn.
   *
   * The history is pinned to the provider connection that produced it. A user
   * picking a connection for this turn is an explicit choice, so the history may
   * move with them; the harness refuses to move for any other reason.
   */
  async runTurn(input: RunTurnInput): Promise<RunTurnResult> {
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

    let threadId = input.threadId
    let previousRun: RunState | null = null
    if (threadId) {
      previousRun = await this.threads.get(threadId)
    } else {
      const record = await this.threads.create({
        title: titleFrom(prompt),
        cwd: input.cwd,
      })
      threadId = record.id
    }

    const resolved = withByokReasoningEffort(
      await this.connections.resolve({
        id: selected.id,
        revision: selected.revision,
      }),
      input.reasoningEffort,
    )

    const controller = new AbortController()
    this.running.set(threadId, controller)

    // A checkpoint is written periodically while the turn runs so a crash or a
    // closed window does not lose the in-flight work.
    const checkpoint = (snapshot: RunState) => {
      void this.threads
        .save(threadId!, snapshot, { cwd: input.cwd })
        .catch(() => {})
    }

    // File snapshots are captured before each editing tool runs, then kept
    // only for paths that actually changed when the turn ends.
    const turnFiles = new TurnCheckpoint(input.cwd)
    const saveFileCheckpoint = async () => {
      try {
        const changed = await turnFiles.finish()
        if (!changed.length) return
        const saved = await this.checkpoints.save({
          threadId: threadId!,
          cwd: input.cwd,
          prompt,
          files: changed,
        })
        this.emit({ type: 'checkpoint', checkpoint: saved })
      } catch (error) {
        console.error('[checkpoint]', error)
      }
    }

    // Saved MCP servers belong to the agent this app runs; a subagent's own
    // list stays exactly as it was bundled.
    await this.mcpReady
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

    const client = new TurboCodeClient({
      cwd: input.cwd,
      // A direct run never reaches a remote agent registry; the definitions are
      // the ones bundled in this app.
      agentDefinitions: definitions,
      disableAgentRegistry: true,
      byok: resolved,
      handleEvent: (event) => {
        if (event.type === 'tool_call') {
          for (const target of checkpointTargets(event.toolName, event.input)) {
            turnFiles.capture(target)
          }
        }
        this.emit({ type: 'event', event })
      },
      handleStreamChunk: (chunk) => {
        if (typeof chunk === 'string') {
          this.emit({ type: 'text-delta', text: chunk })
          return
        }
        if (chunk.type === 'reasoning_chunk') {
          this.emit({
            type: 'reasoning-delta',
            text: chunk.chunk,
            agentId: chunk.agentId,
          })
          return
        }
        this.emit({
          type: 'subagent-text-delta',
          text: chunk.chunk,
          agentId: chunk.agentId,
          agentType: chunk.agentType,
        })
      },
      handleToolInput: (event) => {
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

    this.emit({ type: 'turn-start', threadId, agentId: this.agentId })

    try {
      const result = await client.run({
        agent: this.agentId,
        prompt,
        ...(content ? { content } : {}),
        previousRun: previousRun ?? undefined,
        cwd: input.cwd,
        signal: controller.signal,
        allowInferenceSourceChange: input.allowConnectionChange ?? true,
      })

      await this.threads.save(threadId, result, { cwd: input.cwd })
      await saveFileCheckpoint()

      if (result.output.type === 'error') {
        this.emit({
          type: 'turn-error',
          threadId,
          message: describeErrorLine(result.output.message),
        })
      }
      this.emit({ type: 'turn-end', threadId, output: result.output })
      const contextTokens = contextTokensFrom(result)
      return {
        threadId,
        output: result.output,
        ...(contextTokens !== undefined ? { contextTokens } : {}),
      }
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
