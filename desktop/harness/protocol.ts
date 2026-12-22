import type { RunState } from '../../sdk/src/run-state'
import type { PrintModeEvent } from '../../common/src/types/print-mode'

export type {
  McpServerInput,
  McpServerStatus,
  McpServerView,
  McpToolView,
} from './mcp'
export type { LocalModelServer } from './local-models'
export type { ExportFormat, ThreadSearchResult } from './session-tools'
export type {
  SetupImportItem,
  SetupImportOutcome,
  SetupImportResult,
} from '../../common/src/setup-import/types'

/**
 * The wire contract between the harness (main process) and any renderer.
 *
 * Everything here is plain JSON so it survives structured cloning over IPC.
 * Model keys never appear in it: the renderer only ever sees connection
 * metadata, and a key is write-only from the settings screen inward.
 */

export type TurnOutput = RunState['output']

/** One turn is a single prompt and everything the harness does for it. */
export type HarnessEvent =
  | { type: 'turn-start'; threadId: string; agentId: string }
  /** Streaming text of the root agent, token by token. */
  | { type: 'text-delta'; text: string }
  /** Streaming text of a subagent, attributed to the agent that produced it. */
  | { type: 'subagent-text-delta'; text: string; agentId: string; agentType: string }
  | { type: 'reasoning-delta'; text: string; agentId: string }
  /** A tool call's arguments while the model writes them. Display only. */
  | {
      type: 'tool-input-delta'
      inputId: string
      toolName: string
      delta: string
      done: boolean
    }
  /** Every discrete harness event: tool calls, results, text blocks, errors. */
  | { type: 'event'; event: PrintModeEvent }
  | { type: 'usage'; usage: unknown }
  | { type: 'compaction-start'; trigger: string }
  | { type: 'compaction'; data: CompactionData }
  | { type: 'compaction-end' }
  | { type: 'turn-end'; threadId: string; output: TurnOutput }
  | { type: 'turn-error'; threadId: string; message: string; canRetry?: boolean }
  /** An automatic retry will start after a safe, empty attempt failed. */
  | {
      type: 'retry'
      threadId: string
      attempt: number
      maxAttempts: number
      message: string
    }
  /** A turn changed files; its pre-turn snapshot can be reverted. */
  | { type: 'checkpoint'; checkpoint: CheckpointView }
  /** A command in the terminal pane wrote something. */
  | { type: 'terminal-output'; id: string; chunk: string }
  | { type: 'terminal-exit'; id: string; exitCode: number | null }
  /** A workspace changed outside the app, so the file tree should refresh. */
  | { type: 'files-changed'; cwd: string }
  /** The running agent asked the user questions and waits for the answers. */
  | {
      type: 'ask-user'
      requestId: string
      threadId: string
      toolCallId?: string
      questions: AskUserQuestion[]
    }
  /** A pending question was answered, skipped, or closed by stopping the turn. */
  | { type: 'ask-user-closed'; requestId: string }

export type CompactionData = {
  trigger: string
  thresholdTokens?: number
  preTokens?: number
  durationMs?: number
}

/** A saved provider entry, as the settings screen may see it. */
export type ConnectionView = {
  id: string
  revision: number
  name: string
  provider: string
  model: string
  baseUrl?: string
  contextWindow?: number
  maxOutputTokens?: number
  /** The window a run actually uses (the saved value or the default). */
  effectiveContextWindow?: number
  /** Where automatic compaction usually starts for this connection. */
  compactionAt?: number
  updatedAt: string
}

export type FileEntry = {
  path: string
  type: 'file' | 'dir'
  depth: number
}

export type WorkspaceFile = {
  path: string
  text: string
  truncated: boolean
}

export type ThreadView = {
  id: string
  title: string
  /** The folder this conversation works in. */
  cwd: string
  createdAt: string
  updatedAt: string
  messageCount: number
  /** True when the last saved turn is an unfinished snapshot from a restart. */
  interrupted: boolean
}

/** A saved conversation as the history view loads it. */
export type LoadedThread = {
  runState: RunState | null
  interrupted: boolean
  /** The folder this conversation works in. */
  cwd?: string
  /** The root agent's context use after the saved turn, when known. */
  contextTokens?: number
}

export type CheckpointFileChange = 'modified' | 'created' | 'deleted'

export type CheckpointFileView = {
  /** Workspace-relative path when inside the folder, otherwise absolute. */
  path: string
  change: CheckpointFileChange
}

export type CheckpointView = {
  id: string
  threadId: string
  createdAt: string
  prompt: string
  files: CheckpointFileView[]
}

export type AddConnectionInput = {
  name: string
  provider: 'openrouter' | 'openai-compatible'
  model: string
  baseUrl?: string
  /** Blank is stored as the `local` placeholder for OpenAI-compatible endpoints. */
  apiKey: string
  contextWindow?: number
  maxOutputTokens?: number
}

export type UpdateConnectionInput = {
  id: string
  revision: number
  /** Only the fields the user actually changed; anything absent stays as it is. */
  patch: {
    name?: string
    model?: string
    baseUrl?: string
    apiKey?: string
    contextWindow?: number
    maxOutputTokens?: number
  }
}

export type ValidateConnectionResult = {
  ok: boolean
  message?: string
  modelListed?: boolean
  /** What the endpoint lists, when it answered with a model list. */
  availableModels?: string[]
}

export type RunImage = {
  /** Base64 image bytes without a data: prefix. */
  data: string
  mediaType: string
  /** Original file name, for display only. */
  name?: string
}

export type AskUserValidation = {
  maxLength?: number
  minLength?: number
  pattern?: string
  patternError?: string
}

export type AskUserOption = {
  label: string
  description?: string
}

export type AskUserQuestion = {
  question: string
  header?: string
  options: AskUserOption[]
  multiSelect?: boolean
  validation?: AskUserValidation
}

export type AskUserAnswer = {
  questionIndex: number
  selectedOption?: string
  selectedOptions?: string[]
  otherText?: string
}

export type AskUserAnswerInput =
  | { requestId: string; skipped: true }
  | { requestId: string; skipped?: false; answers: AskUserAnswer[] }

export type RunTurnInput = {
  threadId?: string
  prompt: string
  /** Screenshots or image files attached to this prompt. */
  images?: RunImage[]
  connectionId: string
  cwd: string
  /** One of the provider's own rungs; absent means the provider's default. */
  reasoningEffort?: string
  allowConnectionChange?: boolean
}

export type RunTurnResult = {
  threadId: string
  output: TurnOutput
  /** The root agent's context use after this turn, when known. */
  contextTokens?: number
}

/** Exposed on `window.turbocode` by the preload bridge. */
export type DesktopBridge = {
  platform: string
  listConnections(): Promise<ConnectionView[]>
  addConnection(input: AddConnectionInput): Promise<ConnectionView>
  removeConnection(input: { id: string; revision: number }): Promise<void>
  updateConnection(input: UpdateConnectionInput): Promise<ConnectionView>
  /** The reasoning rungs this provider accepts, in ascending order. */
  reasoningEfforts(input: { provider: string }): Promise<string[]>
  validateConnection(input: {
    id: string
    revision: number
  }): Promise<ValidateConnectionResult>
  /** MCP servers saved for this app, added to the root agent on each run. */
  listMcpServers(): Promise<import('./mcp').McpServerView[]>
  addMcpServer(input: import('./mcp').McpServerInput): Promise<import('./mcp').McpServerView[]>
  removeMcpServer(input: { name: string }): Promise<import('./mcp').McpServerView[]>
  /** Connect to one saved server and return the list with its fresh status and tools. */
  checkMcpServer(input: { name: string }): Promise<import('./mcp').McpServerView[]>

  /** Find setup files from other coding tools on this computer. */
  scanSetupImport(): Promise<{ items: import('./protocol').SetupImportItem[] }>
  /** Import reviewed setup items into this app and the chosen working folder. */
  applySetupImport(input: {
    ids: string[]
    cwd: string
  }): Promise<{ results: import('./protocol').SetupImportResult[] }>

  /** Read-only view of the working folder, for the file panel. */
  listFiles(input: { cwd: string }): Promise<FileEntry[]>
  readFile(input: { cwd: string; path: string }): Promise<WorkspaceFile>
  /** Open a workspace file in the system editor (the default app for its type). */
  openFileExternal(input: { cwd: string; path: string }): Promise<void>
  /** Watch the open folder for changes made outside the app. */
  watchFiles(input: { cwd: string | null }): Promise<void>

  listThreads(): Promise<ThreadView[]>
  /** Search titles and visible message text across saved conversations. */
  searchThreads(input: { query: string }): Promise<import('./session-tools').ThreadSearchResult[]>
  loadThread(input: { threadId: string }): Promise<LoadedThread>
  renameThread(input: { threadId: string; title: string }): Promise<void>
  removeThread(input: { threadId: string }): Promise<void>
  /** Save an open conversation as Markdown or JSON through the system dialog. */
  exportThread(input: { threadId: string }): Promise<{
    saved: boolean
    path?: string
    format?: import('./session-tools').ExportFormat
  }>
  /** Copy an open conversation to the system clipboard as Markdown. */
  copyThread(input: { threadId: string }): Promise<{ copied: boolean; length: number }>
  /** Create a new conversation from an earlier saved message. */
  branchThread(input: {
    threadId: string
    messageIndex: number
    includeMessage: boolean
  }): Promise<{ threadId: string; title: string }>
  runTurn(input: RunTurnInput): Promise<RunTurnResult>
  /** Retry the last failed turn from the state before it started. */
  retryLastTurn(input: { threadId: string }): Promise<RunTurnResult>
  abort(threadId: string): Promise<void>
  /** Submit or skip the answers to a pending ask_user question. */
  answerAskUser(input: AskUserAnswerInput): Promise<void>
  /** Probe local Ollama and LM Studio servers for their model lists. */
  scanLocalModels(): Promise<import('./local-models').LocalModelServer[]>

  /** Pre-write snapshots for a conversation, newest first. */
  listCheckpoints(input: { threadId: string }): Promise<CheckpointView[]>
  /** Revert one file from a turn and return the remaining checkpoints. */
  revertCheckpointFile(input: {
    checkpointId: string
    path: string
  }): Promise<CheckpointView[]>
  /** Revert every file from one turn and return the remaining checkpoints. */
  revertCheckpoint(input: { checkpointId: string }): Promise<CheckpointView[]>

  /** The terminal pane: one command at a time, in the working folder. */
  runCommand(input: { id: string; cwd: string; command: string }): Promise<{ started: boolean }>
  killCommand(id: string): Promise<void>
  onEvent(listener: (event: HarnessEvent) => void): () => void
  chooseDirectory(): Promise<string | null>

  /** Frameless window controls. */
  minimizeWindow(): Promise<void>
  toggleMaximizeWindow(): Promise<boolean>
  closeWindow(): Promise<void>
  /** Copy plain text, such as a code block, to the system clipboard. */
  copyText(input: { text: string }): Promise<void>
}
