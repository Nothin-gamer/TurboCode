import path from 'node:path'

import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'

import { HarnessHost } from './harness/host'
import type {
  AddConnectionInput,
  HarnessEvent,
  McpServerInput,
  RunTurnInput,
  UpdateConnectionInput,
} from './harness/protocol'

/**
 * Application entry.
 *
 * The window is a view onto a harness that runs here, in this process. Nothing
 * is fetched to render the interface and nothing runs behind the user's back:
 * the only network traffic a session produces is the model request they asked
 * for, to the endpoint they configured.
 */

const isSmokeTest = process.argv.includes('--smoke-test')

let mainWindow: BrowserWindow | null = null
let host: HarnessHost

const emitToWindow = (event: HarnessEvent) => {
  if (!mainWindow || mainWindow.isDestroyed()) return
  try {
    mainWindow.webContents.send('harness:event', event)
  } catch {
    // A window closing mid-turn is not an application error.
  }
}

/**
 * Everything this app ships lives in `dist/`. `__dirname` cannot be used here:
 * the bundler resolves it at build time, so it would carry this machine's
 * checkout path into the bundle and break on any other computer.
 */
const distPath = (...parts: string[]): string =>
  path.join(app.getAppPath(), 'dist', ...parts)

const requireString = (value: unknown, label: string): string => {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${label} is required.`)
  }
  return value
}

const createWindow = (): BrowserWindow => {
  const window = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 880,
    minHeight: 600,
    show: !isSmokeTest,
    backgroundColor: '#0b0d10',
    title: 'TurboCode',
    autoHideMenuBar: true,
    webPreferences: {
      preload: distPath('preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  })

  window.webContents.on('preload-error', (_event, file, error) => {
    console.error('[preload]', file, error?.message ?? error)
  })

  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })

  void window.loadFile(distPath('renderer', 'index.html'))
  return window
}

const registerHandlers = () => {
  ipcMain.handle('connections:list', () => host.listConnections())

  ipcMain.handle('connections:add', (_event, raw: AddConnectionInput) => {
    const input = raw ?? ({} as AddConnectionInput)
    const provider = input.provider
    if (provider !== 'openrouter' && provider !== 'openai-compatible') {
      throw new Error('That provider is not supported.')
    }
    return host.addConnection({
      name: requireString(input.name, 'A name'),
      provider,
      model: requireString(input.model, 'A model'),
      baseUrl: input.baseUrl?.trim() || undefined,
      apiKey: requireString(input.apiKey, 'An API key'),
      contextWindow: input.contextWindow,
      maxOutputTokens: input.maxOutputTokens,
    })
  })

  ipcMain.handle('connections:remove', (_event, raw: { id: string; revision: number }) =>
    host.removeConnection({
      id: requireString(raw?.id, 'A connection'),
      revision: Number(raw?.revision),
    }),
  )

  ipcMain.handle('connections:update', (_event, raw: UpdateConnectionInput) =>
    host.updateConnection({
      id: requireString(raw?.id, 'A connection'),
      revision: Number(raw?.revision),
      patch: raw?.patch ?? {},
    }),
  )

  ipcMain.handle('connections:efforts', (_event, raw: { provider: string }) =>
    host.reasoningEfforts({ provider: String(raw?.provider ?? '') }),
  )

  ipcMain.handle('connections:validate', (_event, raw: { id: string; revision: number }) =>
    host.validateConnection({
      id: requireString(raw?.id, 'A connection'),
      revision: Number(raw?.revision),
    }),
  )

  ipcMain.handle('mcp:list', () => host.listMcpServers())

  ipcMain.handle('mcp:add', (_event, raw: McpServerInput) =>
    host.addMcpServer({
      name: requireString(raw?.name, 'A name'),
      type: raw?.type === 'http' || raw?.type === 'sse' ? raw.type : 'stdio',
      command: raw?.command,
      args: Array.isArray(raw?.args) ? raw.args : undefined,
      url: raw?.url,
    }),
  )

  ipcMain.handle('mcp:remove', (_event, raw: { name: string }) =>
    host.removeMcpServer(requireString(raw?.name, 'A server')),
  )

  ipcMain.handle(
    'terminal:run',
    (_event, raw: { id: string; cwd: string; command: string }) =>
      host.runCommand({
        id: requireString(raw?.id, 'A terminal'),
        cwd: requireString(raw?.cwd, 'A working folder'),
        command: requireString(raw?.command, 'A command'),
      }),
  )

  ipcMain.handle('terminal:kill', (_event, id: string) =>
    host.killCommand(requireString(id, 'A terminal')),
  )

  ipcMain.handle('files:list', (_event, raw: { cwd: string }) =>
    host.listFiles({ cwd: requireString(raw?.cwd, 'A working folder') }),
  )

  ipcMain.handle('files:read', (_event, raw: { cwd: string; path: string }) =>
    host.readFile({
      cwd: requireString(raw?.cwd, 'A working folder'),
      path: requireString(raw?.path, 'A file'),
    }),
  )

  ipcMain.handle('threads:list', () => host.listThreads())
  ipcMain.handle('threads:load', (_event, raw: { threadId: string }) =>
    host.loadThread({ threadId: requireString(raw?.threadId, 'A conversation') }),
  )
  ipcMain.handle('threads:rename', (_event, raw: { threadId: string; title: string }) =>
    host.renameThread({
      threadId: requireString(raw?.threadId, 'A conversation'),
      title: requireString(raw?.title, 'A title'),
    }),
  )
  ipcMain.handle('threads:remove', (_event, raw: { threadId: string }) =>
    host.removeThread({ threadId: requireString(raw?.threadId, 'A conversation') }),
  )

  ipcMain.handle('harness:run', (_event, raw: RunTurnInput) => {
    const input = raw ?? ({} as RunTurnInput)
    return host.runTurn({
      threadId: input.threadId,
      prompt: requireString(input.prompt, 'A prompt'),
      connectionId: requireString(input.connectionId, 'A provider connection'),
      cwd: requireString(input.cwd, 'A working folder'),
      reasoningEffort:
        typeof input.reasoningEffort === 'string' ? input.reasoningEffort : undefined,
      allowConnectionChange: input.allowConnectionChange,
    })
  })

  ipcMain.handle('harness:abort', (_event, threadId: string) => {
    host.stop(requireString(threadId, 'A conversation'))
  })

  ipcMain.handle('checkpoints:list', (_event, raw: { threadId: string }) =>
    host.listCheckpoints({
      threadId: requireString(raw?.threadId, 'A conversation'),
    }),
  )

  ipcMain.handle(
    'checkpoints:revert-file',
    (_event, raw: { checkpointId: string; path: string }) =>
      host.revertCheckpointFile({
        checkpointId: requireString(raw?.checkpointId, 'A checkpoint'),
        path: requireString(raw?.path, 'A file'),
      }),
  )

  ipcMain.handle('checkpoints:revert-turn', (_event, raw: { checkpointId: string }) =>
    host.revertCheckpoint({
      checkpointId: requireString(raw?.checkpointId, 'A checkpoint'),
    }),
  )

  ipcMain.handle('app:choose-directory', async () => {
    if (!mainWindow) return null
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose the folder to work in',
      properties: ['openDirectory', 'createDirectory'],
    })
    return result.canceled ? null : (result.filePaths[0] ?? null)
  })
}

if (!isSmokeTest && !app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  })

  void app.whenReady().then(() => {
    host = new HarnessHost({
      dataDir: app.getPath('userData'),
      emit: emitToWindow,
    })
    registerHandlers()

    mainWindow = createWindow()
    mainWindow.on('closed', () => {
      mainWindow = null
    })

    app.on('activate', () => {
      if (!mainWindow) mainWindow = createWindow()
    })

    if (isSmokeTest) {
      const fail = setTimeout(() => app.exit(1), 20_000)
      const window = mainWindow
      window.webContents.once('did-finish-load', () => {
        clearTimeout(fail)
        // A pass means the window, the preload bridge AND the interface came
        // up: the page has to have drawn a turn or the empty state, which only
        // happens once the renderer scripts have run.
        setTimeout(async () => {
          const probe = await window.webContents
            .executeJavaScript(
              `JSON.stringify({
                bridge: typeof window.turbocode?.runTurn === 'function',
                drawn: Boolean(document.querySelector('.empty, .turn')),
                scripts: document.scripts.length,
              })`,
            )
            .catch(() => '{}')
          const result = JSON.parse(probe || '{}')
          // The parser ships as a wasm file beside the executable, which is the
          // part of packaging that is easiest to get wrong, so the smoke test
          // loads it for real instead of trusting the file list.
          const parser = await import('@turbocode/code-map/init-node')
            .then((module) => module.initTreeSitterForNode())
            .then(() => true)
            .catch((error: Error) => {
              console.error('[smoke] parser failed:', error?.message ?? error)
              return false
            })
          const ok =
            result.bridge === true &&
            result.drawn === true &&
            result.scripts === 4 &&
            parser
          console.log('[smoke]', JSON.stringify(result))
          app.exit(ok ? 0 : 1)
        }, 800)
      })
    }
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })

  app.on('will-quit', () => {
    host?.dispose()
  })
}
