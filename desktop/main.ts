import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, screen, shell } from 'electron'

import { HarnessHost } from './harness/host'
import type {
  AddConnectionInput,
  AskUserAnswerInput,
  HarnessEvent,
  McpServerInput,
  RunTurnInput,
  UpdateConnectionInput,
} from './harness/protocol'
import {
  fitWindowState,
  loadWindowState,
  MIN_WINDOW_HEIGHT,
  MIN_WINDOW_WIDTH,
  saveWindowState,
} from './window-state'

/**
 * Application entry.
 *
 * The window is a view onto a harness that runs here, in this process. Nothing
 * is fetched to render the interface and nothing runs behind the user's back:
 * the only network traffic a session produces is the model request they asked
 * for, to the endpoint they configured.
 */

const isSmokeTest = process.argv.includes('--smoke-test')

// A smoke run must never touch the real profile, provider list or saved
// conversations. Everything it writes lives under one temporary folder that is
// removed before the process exits.
const smokeRoot = isSmokeTest
  ? mkdtempSync(path.join(tmpdir(), 'turbocode-smoke-'))
  : null
const smokeWorkspace = smokeRoot ? path.join(smokeRoot, 'workspace') : null
const smokeUserData = smokeRoot ? path.join(smokeRoot, 'user-data') : null
const smokeHostData = smokeRoot ? path.join(smokeRoot, 'host-data') : null
if (smokeRoot && smokeWorkspace && smokeUserData) {
  mkdirSync(smokeWorkspace, { recursive: true })
  mkdirSync(smokeUserData, { recursive: true })
  app.setPath('userData', smokeUserData)
}

let mainWindow: BrowserWindow | null = null
let host: HarnessHost
let smokeFinishing = false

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

const smokeSse = (body: unknown) =>
  new Response('data: ' + JSON.stringify(body) + '\n\ndata: [DONE]\n\n', {
    headers: { 'content-type': 'text/event-stream' },
  })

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

const configureMenu = () => {
  // No View menu: its Reload command resets the renderer in the middle of a turn.
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      { label: 'File', submenu: [{ role: 'quit' }] },
      {
        label: 'Edit',
        submenu: [
          { role: 'undo' },
          { role: 'redo' },
          { type: 'separator' },
          { role: 'cut' },
          { role: 'copy' },
          { role: 'paste' },
          { role: 'selectAll' },
        ],
      },
    ]),
  )
}

const createWindow = (): BrowserWindow => {
  const stateFile = path.join(app.getPath('userData'), 'window-state.json')
  const savedState = fitWindowState(
    loadWindowState(stateFile),
    screen.getAllDisplays().map((display) => display.workArea),
  )
  const window = new BrowserWindow({
    width: savedState.width,
    height: savedState.height,
    ...(savedState.x !== undefined && savedState.y !== undefined
      ? { x: savedState.x, y: savedState.y }
      : {}),
    minWidth: MIN_WINDOW_WIDTH,
    minHeight: MIN_WINDOW_HEIGHT,
    // The interface draws its own title bar and window controls.
    frame: false,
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
  if (savedState.maximized) window.maximize()

  let stateTimer: NodeJS.Timeout | null = null
  const saveWindowStateNow = () => {
    if (window.isDestroyed()) return
    const bounds = window.getNormalBounds()
    try {
      saveWindowState(stateFile, {
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height,
        maximized: window.isMaximized(),
      })
    } catch {
      // Remembering the window shape is a convenience and must not block closing.
    }
  }
  const scheduleWindowStateSave = () => {
    if (stateTimer) clearTimeout(stateTimer)
    stateTimer = setTimeout(() => {
      stateTimer = null
      saveWindowStateNow()
    }, 300)
    stateTimer.unref?.()
  }
  window.on('resize', scheduleWindowStateSave)
  window.on('move', scheduleWindowStateSave)
  window.on('maximize', scheduleWindowStateSave)
  window.on('unmaximize', scheduleWindowStateSave)
  window.on('close', () => {
    if (stateTimer) {
      clearTimeout(stateTimer)
      stateTimer = null
    }
    saveWindowStateNow()
  })

  window.webContents.on('preload-error', (_event, file, error) => {
    console.error('[preload]', file, error?.message ?? error)
  })

  window.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return
    const key = String(input.key ?? '').toLowerCase()
    if (key === 'f5' || ((input.control || input.meta) && key === 'r')) {
      event.preventDefault()
    }
  })

  // A renderer reload or navigation must not leave a turn or question waiting in main.
  window.webContents.on('did-start-loading', () => {
    if (host) host.stopAll('The app reloaded before this turn finished.')
  })

  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })

  void window.loadFile(distPath('renderer', 'index.html'))
  return window
}

const registerHandlers = () => {
  ipcMain.handle('window:minimize', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return
    mainWindow.minimize()
  })

  ipcMain.handle('window:toggle-maximize', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return false
    if (mainWindow.isMaximized()) mainWindow.unmaximize()
    else mainWindow.maximize()
    return mainWindow.isMaximized()
  })

  ipcMain.handle('window:close', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return
    mainWindow.close()
  })

  ipcMain.handle('app:copy-text', (_event, raw: { text?: unknown }) => {
    const text = raw?.text
    if (typeof text !== 'string') throw new Error('Text to copy is required.')
    clipboard.writeText(text)
  })

  ipcMain.handle('connections:list', () => host.listConnections())

  ipcMain.handle('connections:add', (_event, raw: AddConnectionInput) => {
    const input = raw ?? ({} as AddConnectionInput)
    const provider = input.provider
    if (provider !== 'openrouter' && provider !== 'openai-compatible') {
      throw new Error('That provider is not supported.')
    }
    const apiKeyInput = typeof input.apiKey === 'string' ? input.apiKey.trim() : ''
    return host.addConnection({
      name: requireString(input.name, 'A name'),
      provider,
      model: requireString(input.model, 'A model'),
      baseUrl: input.baseUrl?.trim() || undefined,
      apiKey:
        provider === 'openai-compatible'
          ? apiKeyInput || 'local'
          : requireString(input.apiKey, 'An API key'),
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
      env:
        raw?.env && typeof raw.env === 'object' && !Array.isArray(raw.env)
          ? raw.env
          : undefined,
      headers:
        raw?.headers && typeof raw.headers === 'object' && !Array.isArray(raw.headers)
          ? raw.headers
          : undefined,
    }),
  )

  ipcMain.handle('mcp:remove', (_event, raw: { name: string }) =>
    host.removeMcpServer(requireString(raw?.name, 'A server')),
  )

  ipcMain.handle('mcp:check', (_event, raw: { name: string }) =>
    host.checkMcpServer({ name: requireString(raw?.name, 'A server') }),
  )

  ipcMain.handle('setup-import:scan', () => host.scanSetupImport())
  ipcMain.handle(
    'setup-import:apply',
    (_event, raw: { ids?: unknown; cwd?: unknown }) => {
      const ids = Array.isArray(raw?.ids)
        ? raw.ids.filter((id): id is string => typeof id === 'string').slice(0, 200)
        : []
      return host.applySetupImport({
        ids,
        cwd: requireString(raw?.cwd, 'A working folder'),
      })
    },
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

  ipcMain.handle('files:open-external', async (_event, raw: { cwd: string; path: string }) => {
    const filePath = await host.resolveFileForOpen({
      cwd: requireString(raw?.cwd, 'A working folder'),
      path: requireString(raw?.path, 'A file'),
    })
    // Smoke runs must not launch an external editor process.
    if (isSmokeTest) return
    const error = await shell.openPath(filePath)
    if (error) throw new Error(error)
  })

  ipcMain.handle('files:watch', (_event, raw: { cwd: string | null }) =>
    host.watchFiles({
      cwd:
        typeof raw?.cwd === 'string' && raw.cwd.trim()
          ? requireString(raw.cwd, 'A working folder')
          : null,
    }),
  )

  ipcMain.handle('threads:list', () => host.listThreads())

  ipcMain.handle('threads:search', (_event, raw: { query: string }) =>
    host.searchThreads({ query: typeof raw?.query === 'string' ? raw.query : '' }),
  )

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

  ipcMain.handle('threads:export', async (_event, raw: { threadId: string }) => {
    const threadId = requireString(raw?.threadId, 'A conversation')
    const markdown = await host.exportThread({ threadId, format: 'markdown' })
    if (!mainWindow) return { saved: false }
    const result = await dialog.showSaveDialog(mainWindow, {
      title: 'Export conversation',
      defaultPath: path.join(app.getPath('documents'), markdown.filename),
      filters: [
        { name: 'Markdown', extensions: ['md'] },
        { name: 'JSON', extensions: ['json'] },
      ],
    })
    if (result.canceled || !result.filePath) return { saved: false }
    let filePath = result.filePath
    const extension = path.extname(filePath).toLowerCase()
    const format = extension === '.json' ? 'json' : 'markdown'
    if (!extension) filePath += format === 'json' ? '.json' : '.md'
    const exported =
      format === markdown.format
        ? markdown
        : await host.exportThread({ threadId, format })
    await writeFile(filePath, exported.content, 'utf8')
    return { saved: true, path: filePath, format }
  })

  ipcMain.handle('threads:copy', async (_event, raw: { threadId: string }) => {
    const threadId = requireString(raw?.threadId, 'A conversation')
    const markdown = await host.exportThread({ threadId, format: 'markdown' })
    clipboard.writeText(markdown.content)
    return { copied: true, length: markdown.content.length }
  })

  ipcMain.handle(
    'threads:branch',
    (_event, raw: { threadId: string; messageIndex: number; includeMessage: boolean }) =>
      host.branchThread({
        threadId: requireString(raw?.threadId, 'A conversation'),
        messageIndex: Number(raw?.messageIndex),
        includeMessage: raw?.includeMessage === true,
      }),
  )

  ipcMain.handle('harness:run', (_event, raw: RunTurnInput) => {
    const input = raw ?? ({} as RunTurnInput)
    return host.runTurn({
      threadId: input.threadId,
      prompt: typeof input.prompt === 'string' ? input.prompt : '',
      images: Array.isArray(input.images) ? input.images : undefined,
      connectionId: requireString(input.connectionId, 'A provider connection'),
      cwd: requireString(input.cwd, 'A working folder'),
      reasoningEffort:
        typeof input.reasoningEffort === 'string' ? input.reasoningEffort : undefined,
      allowConnectionChange: input.allowConnectionChange,
    })
  })

  ipcMain.handle('harness:retry', (_event, raw: { threadId: string }) =>
    host.retryLastTurn({
      threadId: requireString(raw?.threadId, 'A conversation'),
    }),
  )

  ipcMain.handle('harness:abort', (_event, threadId: string) => {
    host.stop(requireString(threadId, 'A conversation'))
  })

  ipcMain.handle('harness:answer-ask-user', (_event, raw: AskUserAnswerInput) => {
    const input = raw ?? ({} as AskUserAnswerInput)
    return host.answerAskUser({
      requestId: requireString(input.requestId, 'A question'),
      skipped: input.skipped === true,
      ...(input.skipped === true
        ? {}
        : { answers: Array.isArray(input.answers) ? input.answers : [] }),
    } as AskUserAnswerInput)
  })

  ipcMain.handle('models:scan', () => host.scanLocalModels())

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

  void app.whenReady().then(async () => {
    host = new HarnessHost({
      dataDir: smokeHostData ?? app.getPath('userData'),
      emit: emitToWindow,
      ...(isSmokeTest ? { secretStore: memorySecrets() } : {}),
    })

    const smokePrompt = 'Create smoke.txt with the smoke test content.'
    const smokeRequests: string[] = []
    let smokeModelCalls = 0
    let smokeConnectionId = ''

    if (isSmokeTest) {
      // The whole turn runs against a scripted endpoint: a file write followed
      // by a final sentence, so the packaged app is checked end to end without
      // any network request leaving this computer.
      const connection = await host.addConnection({
        name: 'Smoke provider',
        provider: 'openai-compatible',
        model: 'mock',
        baseUrl: 'http://127.0.0.1:9/v1',
        apiKey: 'smoke-key',
        contextWindow: 8192,
        maxOutputTokens: 1024,
      })
      smokeConnectionId = connection.id
      globalThis.fetch = (async (_input: unknown, init?: RequestInit) => {
        smokeModelCalls += 1
        smokeRequests.push(String(init?.body ?? '{}'))
        if (smokeModelCalls === 1) {
          return smokeSse({
            id: 'smoke-1',
            object: 'chat.completion.chunk',
            created: 1,
            model: 'mock',
            usage: { prompt_tokens: 700, completion_tokens: 30, total_tokens: 730 },
            choices: [
              {
                index: 0,
                delta: {
                  role: 'assistant',
                  tool_calls: [
                    {
                      index: 0,
                      id: 'smoke-call-1',
                      type: 'function',
                      function: {
                        name: 'write_file',
                        arguments: JSON.stringify({
                          path: 'smoke.txt',
                          instructions: 'Create the smoke test file.',
                          content: 'Smoke test file.\n',
                        }),
                      },
                    },
                  ],
                },
                finish_reason: 'tool_calls',
              },
            ],
          })
        }
        return smokeSse({
          id: 'smoke-2',
          object: 'chat.completion.chunk',
          created: 2,
          model: 'mock',
          usage: { prompt_tokens: 900, completion_tokens: 20, total_tokens: 920 },
          choices: [
            {
              index: 0,
              delta: { role: 'assistant', content: 'Created smoke.txt.' },
              finish_reason: 'stop',
            },
          ],
        })
      }) as unknown as typeof fetch
    }

    registerHandlers()
    configureMenu()

    mainWindow = createWindow()
    mainWindow.on('closed', () => {
      mainWindow = null
    })

    app.on('activate', () => {
      if (!mainWindow) mainWindow = createWindow()
    })

    if (isSmokeTest) {
      const window = mainWindow
      let stage = 0
      let finished = false
      const finish = (code: number, result?: unknown) => {
        if (finished) return
        finished = true
        smokeFinishing = true
        clearTimeout(fail)
        if (result !== undefined) console.log('[smoke]', JSON.stringify(result))
        try {
          if (!window.isDestroyed()) window.destroy()
        } catch {}
        try {
          host?.dispose()
        } catch {}
        if (smokeRoot) {
          try {
            rmSync(smokeRoot, {
              recursive: true,
              force: true,
              maxRetries: 3,
              retryDelay: 100,
            })
          } catch {
            // Chromium can still hold its profile files for a moment.
          }
        }
        app.exit(code)
      }
      const fail = setTimeout(() => {
        console.error('[smoke] timed out')
        finish(1)
      }, 45_000)

      window.webContents.on('did-finish-load', () => {
        if (stage === 0) {
          // Set the folder the same way the folder picker does, then reload so
          // the renderer boots with it exactly as it would for a real user.
          stage = 1
          void window.webContents
            .executeJavaScript(
              `localStorage.setItem('turbocode.cwd', ${JSON.stringify(smokeWorkspace)}); location.reload();`,
            )
            .catch((error: Error) => {
              console.error('[smoke] reload failed:', error?.message ?? error)
              finish(1)
            })
          return
        }
        if (stage !== 1) return
        stage = 2
        void (async () => {
          try {
            const outcome = await window.webContents.executeJavaScript(`(async () => {
              const waitFor = async (check, label, timeout = 15000) => {
                const started = Date.now()
                while (Date.now() - started < timeout) {
                  if (check()) return true
                  await new Promise((resolve) => setTimeout(resolve, 50))
                }
                throw new Error('Timed out waiting for ' + label)
              }
              await waitFor(
                () =>
                  document.getElementById('connection-select')?.value &&
                  document.getElementById('prompt') &&
                  !document.getElementById('settings')?.open,
                'boot',
              )
              document.getElementById('prompt').value = ${JSON.stringify(smokePrompt)}
              document.getElementById('composer').requestSubmit()
              await waitFor(
                () =>
                  document.querySelector('#transcript .turn.user') &&
                  document.querySelectorAll('#transcript .tool').length > 0 &&
                  document.querySelector('#transcript .agent-text') &&
                  !document.getElementById('send').disabled &&
                  document.querySelectorAll('#thread-list .thread-title').length > 0,
                'turn completion',
              )
              await new Promise((resolve) => setTimeout(resolve, 150))
              const texts = (selector) =>
                [...document.querySelectorAll(selector)].map((node) => node.textContent)
              return JSON.stringify({
                bridge: typeof window.turbocode?.runTurn === 'function',
                drawn: Boolean(document.querySelector('.empty, .turn')),
                scripts: document.scripts.length,
                connectionSelected: document.getElementById('connection-select')?.value ?? '',
                settingsOpen: Boolean(document.getElementById('settings')?.open),
                projectName: document.getElementById('project-name')?.textContent ?? '',
                status: document.getElementById('status')?.textContent ?? '',
                sendDisabled: Boolean(document.getElementById('send')?.disabled),
                user: document.querySelector('#transcript .turn.user .bubble')?.textContent ?? '',
                toolNames: texts('#transcript .tool-name'),
                toolTargets: texts('#transcript .tool-target'),
                toolOk: [...document.querySelectorAll('#transcript .tool')].map((node) =>
                  node.classList.contains('ok'),
                ),
                diffCounts: texts('#transcript .diff-counts'),
                diffAdds: texts('#transcript .diff-row.add .diff-text'),
                resultTexts: [...document.querySelectorAll('#transcript .tool-result')].map((node) => ({
                  hidden: node.hidden,
                  text: node.textContent,
                })),
                agentTexts: texts('#transcript .agent-text'),
                threads: texts('#thread-list .thread-title'),
                checkpointsHidden: document.getElementById('checkpoints-section')?.hidden ?? true,
                checkpointCount: document.querySelectorAll('#checkpoint-list .checkpoint').length,
                contextLeft: document.getElementById('context-left')?.textContent ?? '',
              })
            })()`)
            const result = JSON.parse(outcome || '{}') as Record<string, any>
            const smokeFile = smokeWorkspace ? path.join(smokeWorkspace, 'smoke.txt') : ''
            const fileText =
              smokeFile && existsSync(smokeFile)
                ? readFileSync(smokeFile, 'utf8')
                : null
            const threads = await host.listThreads()
            const checkpoints = threads[0]
              ? await host.listCheckpoints({ threadId: threads[0].id })
              : []
            // The parser ships as a wasm file beside the executable, which is
            // the part of packaging that is easiest to get wrong, so the smoke
            // test loads it for real instead of trusting the file list.
            const parser = await import('@turbocode/code-map/init-node')
              .then((module) => module.initTreeSitterForNode())
              .then(() => true)
              .catch((error: Error) => {
                console.error('[smoke] parser failed:', error?.message ?? error)
                return false
              })
            const toolNames: string[] = Array.isArray(result.toolNames)
              ? result.toolNames
              : []
            const toolTargets: string[] = Array.isArray(result.toolTargets)
              ? result.toolTargets
              : []
            const toolOk: boolean[] = Array.isArray(result.toolOk)
              ? result.toolOk
              : []
            const diffAdds: string[] = Array.isArray(result.diffAdds)
              ? result.diffAdds
              : []
            const resultTexts: any[] = Array.isArray(result.resultTexts)
              ? result.resultTexts
              : []
            const agentTexts: string[] = Array.isArray(result.agentTexts)
              ? result.agentTexts
              : []
            const renderedThreads: string[] = Array.isArray(result.threads)
              ? result.threads
              : []
            const ok =
              result.bridge === true &&
              result.drawn === true &&
              result.scripts === 4 &&
              result.connectionSelected === smokeConnectionId &&
              result.settingsOpen === false &&
              result.projectName === 'workspace' &&
              result.status === 'Ready' &&
              result.sendDisabled === false &&
              result.user === smokePrompt &&
              toolNames.includes('write_file') &&
              toolTargets.includes('smoke.txt') &&
              toolOk.length > 0 &&
              toolOk.every(Boolean) &&
              diffAdds.some((line) => line.includes('Smoke test file.')) &&
              resultTexts.some(
                (entry) =>
                  entry &&
                  entry.hidden === false &&
                  String(entry.text ?? '').includes('Created file successfully.'),
              ) &&
              agentTexts.some((line) => line.includes('Created smoke.txt.')) &&
              renderedThreads.length === 1 &&
              result.checkpointsHidden === false &&
              result.checkpointCount === 1 &&
              fileText === 'Smoke test file.\n' &&
              threads.length === 1 &&
              checkpoints.length === 1 &&
              smokeModelCalls === 2 &&
              smokeRequests.length === 2 &&
              smokeRequests[0]!.includes(smokePrompt) &&
              smokeRequests[1]!.includes('Created file successfully.') &&
              parser
            finish(ok ? 0 : 1, {
              ...result,
              modelCalls: smokeModelCalls,
              fileText,
              savedThreads: threads.length,
              savedCheckpoints: checkpoints.length,
              parser,
              ok,
            })
          } catch (error) {
            console.error(
              '[smoke] turn failed:',
              String((error as Error)?.message ?? error),
            )
            finish(1)
          }
        })()
      })
    }
  })

  app.on('window-all-closed', () => {
    if (smokeFinishing) return
    if (process.platform !== 'darwin') app.quit()
  })

  app.on('will-quit', () => {
    host?.dispose()
  })
}
