import { contextBridge, ipcRenderer } from 'electron'

import type { DesktopBridge, HarnessEvent } from './harness/protocol'

/**
 * The only surface the renderer can reach.
 *
 * No filesystem, no shell, no provider key: every privileged action is a named
 * call the main process validates. Keys travel one way only — a key is handed to
 * main to be stored and is never read back into this process.
 */
const bridge: DesktopBridge = {
  platform: process.platform,

  listConnections: () => ipcRenderer.invoke('connections:list'),
  addConnection: (input) => ipcRenderer.invoke('connections:add', input),
  removeConnection: (input) => ipcRenderer.invoke('connections:remove', input),
  updateConnection: (input) => ipcRenderer.invoke('connections:update', input),
  reasoningEfforts: (input) => ipcRenderer.invoke('connections:efforts', input),
  validateConnection: (input) => ipcRenderer.invoke('connections:validate', input),

  listMcpServers: () => ipcRenderer.invoke('mcp:list'),
  addMcpServer: (input) => ipcRenderer.invoke('mcp:add', input),
  removeMcpServer: (input) => ipcRenderer.invoke('mcp:remove', input),
  checkMcpServer: (input) => ipcRenderer.invoke('mcp:check', input),

  scanSetupImport: () => ipcRenderer.invoke('setup-import:scan'),
  applySetupImport: (input) => ipcRenderer.invoke('setup-import:apply', input),

  listFiles: (input) => ipcRenderer.invoke('files:list', input),
  readFile: (input) => ipcRenderer.invoke('files:read', input),
  openFileExternal: (input) => ipcRenderer.invoke('files:open-external', input),
  watchFiles: (input) => ipcRenderer.invoke('files:watch', input),

  listThreads: () => ipcRenderer.invoke('threads:list'),
  searchThreads: (input) => ipcRenderer.invoke('threads:search', input),
  loadThread: (input) => ipcRenderer.invoke('threads:load', input),
  renameThread: (input) => ipcRenderer.invoke('threads:rename', input),
  removeThread: (input) => ipcRenderer.invoke('threads:remove', input),
  exportThread: (input) => ipcRenderer.invoke('threads:export', input),
  copyThread: (input) => ipcRenderer.invoke('threads:copy', input),
  branchThread: (input) => ipcRenderer.invoke('threads:branch', input),

  runTurn: (input) => ipcRenderer.invoke('harness:run', input),
  retryLastTurn: (input) => ipcRenderer.invoke('harness:retry', input),
  abort: (threadId) => ipcRenderer.invoke('harness:abort', threadId),
  answerAskUser: (input) => ipcRenderer.invoke('harness:answer-ask-user', input),
  scanLocalModels: () => ipcRenderer.invoke('models:scan'),

  listCheckpoints: (input) => ipcRenderer.invoke('checkpoints:list', input),
  revertCheckpointFile: (input) => ipcRenderer.invoke('checkpoints:revert-file', input),
  revertCheckpoint: (input) => ipcRenderer.invoke('checkpoints:revert-turn', input),

  runCommand: (input) => ipcRenderer.invoke('terminal:run', input),
  killCommand: (id) => ipcRenderer.invoke('terminal:kill', id),

  chooseDirectory: () => ipcRenderer.invoke('app:choose-directory'),

  minimizeWindow: () => ipcRenderer.invoke('window:minimize'),
  toggleMaximizeWindow: () => ipcRenderer.invoke('window:toggle-maximize'),
  closeWindow: () => ipcRenderer.invoke('window:close'),
  copyText: (input) => ipcRenderer.invoke('app:copy-text', input),

  onEvent: (listener) => {
    const handler = (_event: unknown, payload: HarnessEvent) => listener(payload)
    ipcRenderer.on('harness:event', handler)
    return () => {
      ipcRenderer.removeListener('harness:event', handler)
    }
  },
}

contextBridge.exposeInMainWorld('turbocode', bridge)
