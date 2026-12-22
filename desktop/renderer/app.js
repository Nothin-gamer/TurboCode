'use strict'

const api = window.turbocode ?? window.turbocodeMock

if (!api) {
  document.body.textContent = 'The app bridge did not load. Restart TurboCode.'
  throw new Error('The preload bridge is unavailable.')
}
const el = (id) => document.getElementById(id)
const transcript = () => el('transcript')

const makeKeyboardButton = (element, handler) => {
  element.setAttribute('tabindex', '0')
  element.setAttribute('role', 'button')
  element.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    handler(event)
  })
}

const state = {
  connections: [],
  threads: [],
  threadId: null,
  cwd: localStorage.getItem('turbocode.cwd') || '',
  running: false,
  turnThreadId: null,
  live: null,
  frame: 0,
  editing: null,
  mcp: [],
  checkpoints: [],
  reverting: false,
  usage: { input: 0, output: 0, total: 0 },
  contextTokens: null,
  compactionNote: null,
  pendingImages: [],
  pendingTexts: [],
  queue: [],
  todoPanel: null,
  askCards: new Map(),
  promptHistory: [],
  historyIndex: -1,
  historyDraft: '',
  slashOpen: false,
  slashItems: [],
  slashIndex: 0,
  fileOpen: false,
  fileItems: [],
  fileIndex: 0,
  fileMatch: null,
  projectFiles: null,
  retrying: false,
  searchQuery: '',
  searchResults: [],
  searchError: '',
  searching: false,
  searchTimer: null,
  searchSeq: 0,
  viewerPath: null,
  setupImport: [],
  setupImportSelected: new Set(),
  setupImportResults: new Map(),
  setupImportError: '',
  setupImportStatus: '',
}

/* ---------------------------------------------------------------- helpers */

const setStatus = (text) => {
  el('status').textContent = text
  el('status').classList.toggle('retrying', Boolean(state.retrying))
}

const clearRetrying = () => {
  if (!state.retrying) return
  state.retrying = false
  el('status').title = ''
  el('status').classList.remove('retrying')
  setStatus('Working…')
}

const messageCountLabel = (count) =>
  `${count} message${count === 1 ? '' : 's'}`

const formatWhen = (iso) => {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

const loadPromptHistory = () => {
  try {
    const parsed = JSON.parse(localStorage.getItem('turbocode.promptHistory') || '[]')
    return Array.isArray(parsed)
      ? parsed.filter((entry) => typeof entry === 'string').slice(-100)
      : []
  } catch {
    return []
  }
}

state.promptHistory = loadPromptHistory()

const scrollToEnd = (force) => {
  const node = transcript()
  const near = node.scrollHeight - node.scrollTop - node.clientHeight < 160
  if (force || near) node.scrollTop = node.scrollHeight
}

const setRunning = (running) => {
  state.running = running
  if (!running) state.turnThreadId = null
  el('send').disabled = running
  el('stop').hidden = !running
  renderCheckpoints()
}

const autosize = () => {
  const box = el('prompt')
  box.style.height = 'auto'
  box.style.height = `${Math.min(box.scrollHeight, 220)}px`
}

const focusPrompt = () => el('prompt').focus()

const compact = (value) =>
  value >= 1000 ? `${(value / 1000).toFixed(value >= 10_000 ? 0 : 1)}k` : String(value)

/** Tokens only, and only while the provider reports them: no guessed prices. */
const paintUsage = () => {
  const { input, output, total } = state.usage
  el('usage').textContent = total
    ? `${compact(total)} tokens · ${compact(input)} in / ${compact(output)} out`
    : ''
}

const formatTokens = (value) => {
  if (!Number.isFinite(value) || value < 0) return '0'
  if (value < 1000) return String(Math.round(value))
  const scaled = value >= 1_000_000 ? value / 1_000_000 : value / 1000
  const suffix = value >= 1_000_000 ? 'M' : 'k'
  const rounded = Math.round(scaled * 10) / 10
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)}${suffix}`
}

/* ---------------------------------------------------------------- images */

const IMAGE_MEDIA_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
])
const IMAGE_EXTENSION_TYPES = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
}
// Mirrors common/src/constants/images.ts: attachments are sent inline, so the
// limits keep a message inside what vision providers and the saved history can
// handle comfortably.
const MAX_IMAGE_FILE_SIZE = 10 * 1024 * 1024
const MAX_IMAGE_BASE64_SIZE = 1 * 1024 * 1024
const MAX_TOTAL_IMAGE_BYTES = 5 * 1024 * 1024
const MAX_PENDING_IMAGES = 10

let imageSequence = 0
let dragDepth = 0
let textSequence = 0
let queueSequence = 0

const PASTED_TEXT_THRESHOLD = 1000
const MAX_PENDING_TEXTS = 5
const MAX_PENDING_TEXT_CHARS = 200_000

const formatChars = (count) =>
  count >= 1000 ? `${(count / 1000).toFixed(count >= 10_000 ? 0 : 1)}k chars` : `${count} chars`

const addTextAttachment = (text) => {
  const value = String(text ?? '')
  if (!value.trim()) return false
  if (state.pendingTexts.length >= MAX_PENDING_TEXTS) {
    notice(`A message can include at most ${MAX_PENDING_TEXTS} pasted text attachments.`)
    return true
  }
  if (value.length > MAX_PENDING_TEXT_CHARS) {
    notice('That pasted text is larger than 200,000 characters.')
    return true
  }
  state.pendingTexts.push({
    id: `text-${++textSequence}`,
    text: value,
    chars: value.length,
  })
  renderTextPreviews()
  return true
}

const renderTextPreviews = () => {
  const strip = el('text-previews')
  if (!strip) return
  strip.innerHTML = ''
  strip.hidden = state.pendingTexts.length === 0
  for (const entry of state.pendingTexts) {
    const item = document.createElement('div')
    item.className = 'text-preview'
    item.title = entry.text.slice(0, 500)
    const name = document.createElement('span')
    name.className = 'text-preview-name'
    name.textContent = 'Pasted text'
    const meta = document.createElement('span')
    meta.className = 'text-preview-meta'
    meta.textContent = formatChars(entry.chars)
    const remove = document.createElement('button')
    remove.type = 'button'
    remove.className = 'text-preview-remove'
    remove.textContent = '✕'
    remove.title = 'Remove pasted text'
    remove.setAttribute('aria-label', 'Remove pasted text')
    remove.onclick = () => {
      state.pendingTexts = state.pendingTexts.filter((value) => value.id !== entry.id)
      renderTextPreviews()
      focusPrompt()
    }
    item.append(name, meta, remove)
    strip.append(item)
  }
}

const composePromptWithAttachments = (prompt, attachments) => {
  if (!attachments.length) return prompt
  const blocks = attachments.map((attachment, index) => {
    const label = `Pasted text ${index + 1} (${formatChars(attachment.chars)})`
    return `<attached-text name="${label}">\n${attachment.text}\n</attached-text>`
  })
  return `${prompt}\n\n${blocks.join('\n\n')}`
}

const splitAttachedText = (text) => {
  const raw = String(text ?? '')
  const pattern = /\n*<attached-text name="([^"]*)">\n?([\s\S]*?)\n?<\/attached-text>/g
  const attachments = []
  let matched = false
  const cleaned = raw.replace(pattern, (_all, label, body) => {
    matched = true
    attachments.push({
      id: `saved-text-${attachments.length + 1}`,
      text: String(body ?? ''),
      chars: String(body ?? '').length,
      name: label || 'Pasted text',
    })
    return ''
  })
  return { text: matched ? cleaned.trim() : raw, attachments }
}

const imageMediaTypeFor = (file) => {
  const type = String(file?.type ?? '').trim().toLowerCase()
  if (IMAGE_MEDIA_TYPES.has(type)) return type
  const name = String(file?.name ?? '').trim().toLowerCase()
  const extension = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : ''
  return IMAGE_EXTENSION_TYPES[extension] ?? ''
}

const bytesToBase64 = (bytes) => {
  let binary = ''
  const chunk = 0x8000
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk))
  }
  return btoa(binary)
}

const base64ByteLength = (base64) => {
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding)
}

const imageDataUrl = (image) =>
  `data:${image.mediaType || 'image/png'};base64,${image.data}`

const samePath = (a, b) =>
  String(a ?? '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase() ===
  String(b ?? '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()

const imageFileName = (file, mediaType) => {
  const raw = String(file?.name ?? '').trim()
  if (raw) return raw.slice(0, 120)
  const extension = mediaType === 'image/jpeg' ? 'jpg' : mediaType.split('/')[1] || 'png'
  return `pasted-image.${extension}`
}

const compressImageFile = async (file) => {
  if (typeof createImageBitmap !== 'function') {
    throw new Error('This image is too large to attach. Use a smaller image.')
  }
  const bitmap = await createImageBitmap(file)
  try {
    const canvas = document.createElement('canvas')
    const context = canvas.getContext?.('2d')
    if (!context) {
      throw new Error('This image is too large to attach. Use a smaller image.')
    }
    for (const limit of [1500, 1200, 800, 600]) {
      for (const quality of [85, 70, 50, 30]) {
        const scale = Math.min(1, limit / Math.max(bitmap.width, bitmap.height))
        canvas.width = Math.max(1, Math.round(bitmap.width * scale))
        canvas.height = Math.max(1, Math.round(bitmap.height * scale))
        context.fillStyle = '#ffffff'
        context.fillRect(0, 0, canvas.width, canvas.height)
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
        const url = canvas.toDataURL('image/jpeg', quality / 100)
        const base64 = url.slice(url.indexOf(',') + 1)
        if (base64.length <= MAX_IMAGE_BASE64_SIZE) {
          return { data: base64, mediaType: 'image/jpeg' }
        }
      }
    }
    throw new Error('This image is too large to attach even after resizing. Use a smaller image.')
  } finally {
    bitmap?.close?.()
  }
}

const readImageAttachment = async (file) => {
  const mediaType = imageMediaTypeFor(file)
  const name = imageFileName(file, mediaType || 'image/png')
  if (!mediaType) {
    throw new Error('Only PNG, JPEG, GIF and WebP images can be attached.')
  }
  if (typeof file.size === 'number' && file.size > MAX_IMAGE_FILE_SIZE) {
    throw new Error(`"${name}" is larger than 10 MB.`)
  }
  const buffer = await file.arrayBuffer()
  const bytes = new Uint8Array(buffer)
  if (!bytes.length) throw new Error(`"${name}" is empty.`)
  let data = bytesToBase64(bytes)
  let finalType = mediaType
  let decoded = bytes.length
  if (data.length > MAX_IMAGE_BASE64_SIZE) {
    if (mediaType === 'image/gif') {
      throw new Error(`"${name}" is too large to attach. GIF files must be 1 MB or smaller.`)
    }
    const compressed = await compressImageFile(file)
    data = compressed.data
    finalType = compressed.mediaType
    decoded = base64ByteLength(data)
  }
  return { name: imageFileName(file, finalType), mediaType: finalType, data, bytes: decoded }
}

const renderImagePreviews = () => {
  const strip = el('image-previews')
  if (!strip) return
  strip.innerHTML = ''
  strip.hidden = state.pendingImages.length === 0
  for (const image of state.pendingImages) {
    const item = document.createElement('div')
    item.className = 'image-preview'
    item.title = image.name

    const thumb = document.createElement('img')
    thumb.className = 'image-thumb'
    thumb.src = imageDataUrl(image)
    thumb.alt = image.name

    const remove = document.createElement('button')
    remove.type = 'button'
    remove.className = 'image-remove'
    remove.textContent = '✕'
    remove.title = `Remove ${image.name}`
    remove.setAttribute('aria-label', `Remove ${image.name}`)
    remove.onclick = () => {
      state.pendingImages = state.pendingImages.filter((entry) => entry.id !== image.id)
      renderImagePreviews()
      focusPrompt()
    }

    item.append(thumb, remove)
    strip.append(item)
  }
}

const addImageFiles = async (files) => {
  for (const file of files) {
    let prepared
    try {
      prepared = await readImageAttachment(file)
    } catch (error) {
      notice(String(error?.message ?? error))
      continue
    }
    if (state.pendingImages.length >= MAX_PENDING_IMAGES) {
      notice(`A message can include at most ${MAX_PENDING_IMAGES} images.`)
      break
    }
    const used = state.pendingImages.reduce(
      (sum, image) => sum + base64ByteLength(image.data),
      0,
    )
    if (used + prepared.bytes > MAX_TOTAL_IMAGE_BYTES) {
      notice('Attached images can total at most 5 MB.')
      continue
    }
    state.pendingImages.push({
      id: `image-${++imageSequence}`,
      name: prepared.name,
      mediaType: prepared.mediaType,
      data: prepared.data,
    })
  }
  renderImagePreviews()
}

const imagesFromPicker = (picker) => {
  const files =
    picker?.files && typeof picker.files.length === 'number'
      ? Array.from(picker.files)
      : []
  if (picker) picker.value = ''
  return files
}

const imagesFromClipboard = (clipboardData) => {
  if (!clipboardData) return []
  const files = []
  if (clipboardData.items && typeof clipboardData.items.length === 'number') {
    for (const item of Array.from(clipboardData.items)) {
      if (!item || item.kind !== 'file') continue
      const type = String(item.type ?? '').toLowerCase()
      if (!type.startsWith('image/')) continue
      const file = typeof item.getAsFile === 'function' ? item.getAsFile() : null
      if (file) files.push(file)
    }
  }
  if (!files.length && clipboardData.files && typeof clipboardData.files.length === 'number') {
    for (const file of Array.from(clipboardData.files)) {
      if (imageMediaTypeFor(file)) files.push(file)
    }
  }
  return files
}

const dragHasFiles = (event) => {
  const types = event?.dataTransfer?.types
  if (!types) return false
  return Array.from(types).some((type) => String(type).toLowerCase() === 'files')
}

const setDropOverlay = (visible) => {
  const overlay = el('drop-overlay')
  if (overlay) overlay.hidden = !visible
}

const selectedConnection = () =>
  state.connections.find((entry) => entry.id === el('connection-select').value) ?? null

const paintContext = () => {
  const meter = el('context-meter')
  const left = el('context-left')
  const detail = el('context-detail')
  const fill = el('context-fill')
  if (!meter || !left || !detail || !fill) return

  const connection = selectedConnection()
  const windowTokens =
    typeof connection?.effectiveContextWindow === 'number'
      ? connection.effectiveContextWindow
      : typeof connection?.contextWindow === 'number'
        ? connection.contextWindow
        : null
  const compactionAt =
    typeof connection?.compactionAt === 'number' ? connection.compactionAt : null
  const used =
    typeof state.contextTokens === 'number' && state.contextTokens > 0
      ? state.contextTokens
      : null

  fill.className = 'context-fill'
  if (used === null) {
    fill.style.width = '0%'
    left.textContent = windowTokens ? `${formatTokens(windowTokens)} available` : '—'
    detail.textContent = windowTokens
      ? 'Token use appears after the next reply.'
      : 'Select a provider to see context use.'
    meter.title = windowTokens
      ? `Context window: ${formatTokens(windowTokens)} tokens`
      : 'Context window use'
    return
  }

  if (!windowTokens) {
    fill.style.width = '0%'
    left.textContent = `${formatTokens(used)} used`
    detail.textContent = 'No context window is set for this provider.'
    meter.title = `Last reply used about ${formatTokens(used)} tokens`
    return
  }

  const remaining = Math.max(0, windowTokens - used)
  const percent = Math.min(
    100,
    Math.max(1, Math.round((used / windowTokens) * 100)),
  )
  left.textContent = remaining > 0 ? `${formatTokens(remaining)} left` : 'No space left'
  detail.textContent = `${formatTokens(used)} of ${formatTokens(windowTokens)} used (${percent}%)`
  fill.style.width = `${Math.min(100, (used / windowTokens) * 100)}%`
  if (used >= windowTokens) fill.classList.add('full')
  else if (compactionAt !== null && used >= compactionAt) fill.classList.add('warn')
  meter.title =
    `${formatTokens(used)} tokens in context; ${formatTokens(remaining)} left of ${formatTokens(windowTokens)}.` +
    (compactionAt !== null
      ? ` Automatic compaction starts near ${formatTokens(compactionAt)} tokens.`
      : '')
}

const resetUsage = () => {
  state.usage = { input: 0, output: 0, total: 0 }
  paintUsage()
  state.contextTokens = null
  paintContext()
}

const notice = (text, options = {}) => {
  const node = document.createElement('div')
  node.className = 'turn'
  const line = document.createElement('div')
  line.className = 'error-line'

  // A described error arrives as a summary line followed by the provider's own
  // words; keeping them apart reads far better than one long run-on line.
  const [summary, ...rest] = String(text ?? '').split('\n')
  line.textContent = summary
  if (rest.length) {
    const detail = document.createElement('div')
    detail.className = 'error-detail'
    detail.textContent = rest.join('\n')
    line.append(detail)
  }

  if (options.canRetry) {
    const actions = document.createElement('div')
    actions.className = 'error-actions'
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'retry-turn-button'
    button.textContent = 'Retry last turn'
    button.title = 'Send the last prompt again from the state before it failed.'
    button.onclick = () => void retryLastTurn(button)
    actions.append(button)
    line.append(actions)
  }

  node.append(line)
  transcript().append(node)
  scrollToEnd(true)
}

const clearRetryActions = () => {
  for (const actions of transcript().querySelectorAll('.error-actions')) {
    actions.remove()
  }
}

const stopTurnFirst = (action) => {
  if (!state.running) return false
  notice(`Stop the turn before ${action}.`)
  return true
}

/* ----------------------------------------------------------- action dialog */

const actionDialogEl = () => el('action-dialog')
let actionPending = null

const setActionError = (text) => {
  const line = el('action-error')
  line.textContent = text || ''
  line.hidden = !text
}

const resetActionDialog = () => {
  actionPending = null
  el('action-confirm').disabled = false
  el('action-cancel').disabled = false
  el('action-close').disabled = false
  setActionError('')
}

const closeActionDialog = () => {
  if (actionPending?.busy) return
  const dialog = actionDialogEl()
  resetActionDialog()
  if (dialog.open) dialog.close()
}

// One in-app dialog for rename and destructive confirmations. Electron does not
// support window.prompt, and a real dialog lets errors stay in front of the user.
const openActionDialog = (options) => {
  const dialog = actionDialogEl()
  if (!dialog) return
  resetActionDialog()
  actionPending = options
  el('action-title').textContent = options.title ?? 'Confirm'
  const message = el('action-message')
  message.textContent = options.message ?? ''
  message.hidden = !options.message
  const withInput = typeof options.value === 'string'
  el('action-input-field').hidden = !withInput
  el('action-input-label').textContent = options.inputLabel ?? 'Name'
  const input = el('action-input')
  input.value = withInput ? options.value : ''
  input.placeholder = options.placeholder ?? ''
  const confirmButton = el('action-confirm')
  confirmButton.textContent = options.confirmLabel ?? 'Confirm'
  confirmButton.className = options.danger ? 'send danger' : 'send'
  if (!dialog.open) dialog.showModal()
  if (withInput) {
    input.focus()
    if (typeof input.select === 'function') input.select()
  } else if (options.danger) {
    el('action-cancel').focus()
  } else {
    confirmButton.focus()
  }
}

const submitActionDialog = async () => {
  const options = actionPending
  if (!options || options.busy) return
  const confirmButton = el('action-confirm')
  const cancelButton = el('action-cancel')
  const closeButton = el('action-close')

  let value
  if (typeof options.value === 'string') {
    value = el('action-input').value.trim()
    if (!value) {
      setActionError(options.emptyError ?? 'Enter a value to continue.')
      el('action-input').focus()
      return
    }
  }

  options.busy = true
  const label = confirmButton.textContent
  confirmButton.disabled = true
  cancelButton.disabled = true
  closeButton.disabled = true
  if (options.busyLabel) confirmButton.textContent = options.busyLabel
  setActionError('')

  try {
    await options.onConfirm(value)
    if (actionPending === options) {
      resetActionDialog()
      const dialog = actionDialogEl()
      if (dialog.open) dialog.close()
    }
  } catch (error) {
    if (actionPending === options) {
      options.busy = false
      confirmButton.disabled = false
      cancelButton.disabled = false
      closeButton.disabled = false
      confirmButton.textContent = label
      setActionError(String(error?.message ?? error))
      if (typeof options.value === 'string') el('action-input').focus()
      else confirmButton.focus()
    }
  }
}

const retryLastTurn = async (button) => {
  if (state.running) return
  const threadId = state.threadId
  if (!threadId) return
  const turn = button?.closest?.('.turn')
  clearRetryActions()
  if (turn) turn.remove()

  state.live = null
  state.reasoningBody = null
  state.sawDelta = false
  state.retrying = false
  state.turnThreadId = threadId
  el('status').title = ''
  setRunning(true)
  setStatus('Retrying last turn…')

  try {
    const result = await api.retryLastTurn({ threadId })
    state.threadId = result.threadId
    if (typeof result.contextTokens === 'number' && result.contextTokens > 0) {
      state.contextTokens = result.contextTokens
      paintContext()
    }
    finishTurn()
    setRunning(false)
    setStatus('Ready')
    await refreshCheckpoints()
    await refreshThreads()
  } catch (error) {
    notice(String(error?.message ?? error))
    setRunning(false)
    setStatus('Ready')
  }
}

const addUserMessage = (text, images = [], options = {}) => {
  state.todoPanel = null
  const turn = document.createElement('div')
  turn.className = 'turn user'
  const bubble = document.createElement('div')
  bubble.className = 'bubble'
  if (images.length) {
    const gallery = document.createElement('div')
    gallery.className = 'bubble-images'
    for (const image of images) {
      const picture = document.createElement('img')
      picture.className = 'bubble-image'
      picture.src = imageDataUrl(image)
      picture.alt = image.name || 'Attached image'
      picture.title = image.name || 'Attached image'
      gallery.append(picture)
    }
    bubble.append(gallery)
  }
  if (text) {
    const label = document.createElement('div')
    label.className = 'bubble-text'
    label.textContent = text
    bubble.append(label)
  }
  const attachments = Array.isArray(options.attachments) ? options.attachments : []
  if (attachments.length) {
    const strip = document.createElement('div')
    strip.className = 'bubble-attachments'
    for (const attachment of attachments) {
      const chip = document.createElement('span')
      chip.className = 'bubble-attachment'
      chip.textContent = `Pasted text · ${formatChars(attachment.chars)}`
      chip.title = attachment.text.slice(0, 300)
      strip.append(chip)
    }
    bubble.append(strip)
  }
  if (typeof options.onBranch === 'function') {
    const wrap = document.createElement('div')
    wrap.className = 'user-message'
    wrap.append(bubble)
    const row = document.createElement('div')
    row.className = 'message-actions'
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'message-action branch-button'
    button.textContent = 'Branch'
    button.title = 'Branch from this prompt'
    button.onclick = () => void options.onBranch()
    row.append(button)
    wrap.append(row)
    turn.append(wrap)
  } else {
    turn.append(bubble)
  }
  transcript().append(turn)
  scrollToEnd(true)
}

const addMessageAction = (turn, title, handler) => {
  if (!turn) return
  const row = document.createElement('div')
  row.className = 'message-actions'
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'message-action branch-button'
  button.textContent = 'Branch'
  button.title = title
  button.onclick = handler
  row.append(button)
  turn.append(row)
}

/* ------------------------------------------------------------- turn frame */

const ensureLive = () => {
  if (state.live) return state.live
  const turn = document.createElement('div')
  turn.className = 'turn'
  const body = document.createElement('div')
  body.className = 'turn-body'
  turn.append(body)
  transcript().append(turn)
  state.live = {
    turn,
    body,
    text: '',
    textNode: null,
    cursor: null,
    tools: new Map(),
    subagents: new Map(),
  }
  return state.live
}

const paintText = (live) => {
  if (!live.textNode) return
  live.textNode.textContent = ''
  live.textNode.append(window.renderMarkdown(live.text))
  if (live.cursor) live.textNode.append(live.cursor)
  scrollToEnd()
}

const schedulePaint = () => {
  if (state.frame) return
  state.frame = requestAnimationFrame(() => {
    state.frame = 0
    if (state.live) paintText(state.live)
  })
}

const appendText = (text) => {
  const live = ensureLive()
  if (!live.textNode) {
    const node = document.createElement('div')
    node.className = 'agent-text'
    live.textNode = node
    live.cursor = document.createElement('span')
    live.cursor.className = 'cursor'
    live.body.append(node)
    live.text = ''
  }
  live.text += text
  schedulePaint()
}

const endTextBlock = () => {
  if (!state.live) return
  state.live.textNode = null
  state.live.cursor = null
  state.live.text = ''
}

const iconFor = (name) => {
  if (/^(write|edit|create|delete|move|copy)/.test(name)) return '◧'
  if (/^(read|list|glob|grep|code_search)/.test(name)) return '☰'
  if (/^(bash|run|exec)/.test(name)) return '▶'
  return '⌘'
}

const targetFor = (toolName, input) => {
  if (!input || typeof input !== 'object') return ''
  if (toolName === 'read_tool_output' && typeof input.id === 'string') {
    const field = typeof input.field === 'string' ? input.field.trim() : ''
    const offset =
      typeof input.offset === 'number' && input.offset > 0
        ? `@${Math.floor(input.offset)}`
        : ''
    return [input.id.trim(), field, offset].filter(Boolean).join(' ')
  }
  return (
    input.path ||
    input.file ||
    input.command ||
    input.query ||
    input.pattern ||
    input.url ||
    ''
  )
}

/**
 * File-writing tools carry enough information to show the change itself, which
 * is far more useful than the raw arguments.
 */
const fileChange = (toolName, input) => {
  if (!input || typeof input !== 'object') return null
  const target = input.path ?? input.file_path ?? input.file ?? ''

  const before =
    typeof input.old_string === 'string'
      ? input.old_string
      : typeof input.oldString === 'string'
        ? input.oldString
        : null
  const after =
    typeof input.new_string === 'string'
      ? input.new_string
      : typeof input.newString === 'string'
        ? input.newString
        : null
  if (before !== null || after !== null) {
    return { target, before: before ?? '', after: after ?? '' }
  }

  if (Array.isArray(input.replacements)) {
    const pairs = input.replacements
      .map((replacement) => {
        if (!replacement || typeof replacement !== 'object') return null
        const from =
          typeof replacement.oldString === 'string'
            ? replacement.oldString
            : typeof replacement.old_string === 'string'
              ? replacement.old_string
              : null
        const to =
          typeof replacement.newString === 'string'
            ? replacement.newString
            : typeof replacement.new_string === 'string'
              ? replacement.new_string
              : null
        return from !== null && to !== null ? { from, to } : null
      })
      .filter(Boolean)
    if (pairs.length) {
      return {
        target,
        before: pairs.map((pair) => pair.from).join('\n'),
        after: pairs.map((pair) => pair.to).join('\n'),
      }
    }
  }

  if (/^(write|create)/.test(toolName) && typeof input.content === 'string') {
    return {
      target,
      before: typeof input.old_content === 'string' ? input.old_content : '',
      after: input.content,
    }
  }

  return null
}

const toolOutputParts = (output) => {
  if (Array.isArray(output)) return output
  if (typeof output === 'string') return [{ type: 'text', value: output }]
  if (output && typeof output === 'object') return [{ type: 'json', value: output }]
  return []
}

const toolOutputValue = (output) => {
  for (const part of toolOutputParts(output)) {
    if (part?.type === 'json') return part.value
  }
  return null
}

const terminalCommandText = (value) => {
  if (!value || typeof value !== 'object') {
    return typeof value === 'string' ? value : JSON.stringify(value, null, 2)
  }
  if (typeof value.errorMessage === 'string' && value.errorMessage.trim()) {
    return value.errorMessage
  }
  if (value.backgroundProcessStatus) {
    return typeof value.message === 'string' && value.message
      ? value.message
      : JSON.stringify(value, null, 2)
  }
  const stdout = typeof value.stdout === 'string' ? value.stdout : ''
  const stderr = typeof value.stderr === 'string' ? value.stderr : ''
  const combined = `${stdout}${stderr}`.replace(/\s+$/, '')
  if (combined) return combined
  if (typeof value.message === 'string' && value.message) return value.message
  return JSON.stringify(value, null, 2)
}

const toolOutputText = (toolName, output) => {
  if (typeof output === 'string') return output
  const lines = []
  for (const part of toolOutputParts(output)) {
    if (!part || typeof part !== 'object') {
      if (part !== null && part !== undefined) lines.push(String(part))
      continue
    }
    if (part.type === 'json') {
      if (
        toolName === 'run_terminal_command' &&
        part.value &&
        typeof part.value === 'object' &&
        !Array.isArray(part.value)
      ) {
        lines.push(terminalCommandText(part.value))
      } else if (typeof part.value === 'string') {
        lines.push(part.value)
      } else {
        lines.push(JSON.stringify(part.value, null, 2))
      }
      continue
    }
    if (part.type === 'media') {
      lines.push(`[${String(part.mediaType || 'file')} attached]`)
      continue
    }
    lines.push(String(part.value ?? part.text ?? ''))
  }
  return lines.filter((line) => line !== '').join('\n')
}

const valueLooksFailed = (value, depth = 0) => {
  if (value === null || value === undefined || depth > 4) return false
  if (Array.isArray(value)) {
    return value.some((item) => valueLooksFailed(item, depth + 1))
  }
  if (typeof value !== 'object') return false
  if (typeof value.errorMessage === 'string' && value.errorMessage.trim()) return true
  if (typeof value.error === 'string' && value.error.trim()) return true
  if (value.success === false || value.ok === false) return true
  if (typeof value.exitCode === 'number' && value.exitCode !== 0) return true
  if (value.backgroundProcessStatus === 'error') return true
  if (value.value && typeof value.value === 'object') {
    return valueLooksFailed(value.value, depth + 1)
  }
  return false
}

const toolOutputFailed = (toolName, output) => {
  if (typeof output === 'string') return /^\s*(error:|failed\b)/i.test(output)
  for (const part of toolOutputParts(output)) {
    if (!part || typeof part !== 'object') continue
    if (part.type === 'json') {
      if (
        typeof part.value === 'string' &&
        /^\s*(error:|failed\b)/i.test(part.value)
      ) {
        return true
      }
      if (valueLooksFailed(part.value)) return true
    }
    if (part.type === 'media') continue
    const text = String(part.value ?? part.text ?? '')
    if (/^\s*(error:|failed\b)/i.test(text)) return true
  }
  return false
}

const applyToolResult = (card, toolName, output) => {
  if (!card) return
  const failed = toolOutputFailed(toolName, output)
  card.classList.remove('ok', 'failed')
  card.classList.add(failed ? 'failed' : 'ok')
  const text = toolOutputText(toolName, output)
  const body = card.querySelector('.tool-result') ?? card.querySelector('.tool-body')
  if (text && body) {
    body.textContent = text.slice(0, 6000)
    body.hidden = false
  }
  const dot = card.querySelector('.tool-state')
  if (dot) dot.title = failed ? 'Failed' : 'Completed'
}

const addToolCard = (toolName, input) => {
  const live = ensureLive()
  endTextBlock()

  const card = document.createElement('div')
  card.className = 'tool'

  const head = document.createElement('div')
  head.className = 'tool-head'

  const icon = document.createElement('span')
  icon.className = 'tool-icon'
  icon.textContent = iconFor(toolName)

  const name = document.createElement('span')
  name.className = 'tool-name'
  name.textContent = toolName

  const target = document.createElement('span')
  target.className = 'tool-target'
  target.textContent = targetFor(toolName, input)

  const dot = document.createElement('span')
  dot.className = 'tool-state'

  const chevron = document.createElement('span')
  chevron.className = 'tool-chevron'
  chevron.textContent = '▶'

  head.append(icon, name, target, dot, chevron)
  const toggleTool = () => card.classList.toggle('open')
  head.onclick = toggleTool
  makeKeyboardButton(head, toggleTool)

  const change = fileChange(toolName, input)
  const diff = change ? window.renderDiff?.(change.before, change.after) : null

  if (diff) {
    const counts = document.createElement('span')
    counts.className = 'diff-counts'
    counts.textContent = `+${diff.added} −${diff.removed}`
    counts.title = 'Lines added and removed'
    head.insertBefore(counts, dot)

    const body = document.createElement('div')
    body.className = 'tool-body diff'
    body.append(diff.fragment)

    // The tool's own result lands here so it never replaces the diff.
    const result = document.createElement('pre')
    result.className = 'tool-result'
    result.hidden = true

    card.append(head, body, result)
    card.classList.add('open', 'edit')
    live.body.append(card)
    scrollToEnd()
    return card
  }

  const body = document.createElement('pre')
  body.className = 'tool-body'
  body.textContent = JSON.stringify(input ?? {}, null, 2)

  card.append(head, body)
  live.body.append(card)
  scrollToEnd()
  return card
}

const addReasoning = () => {
  const live = ensureLive()
  endTextBlock()
  const details = document.createElement('details')
  details.className = 'reasoning'
  const summary = document.createElement('summary')
  summary.textContent = 'Thinking'
  const body = document.createElement('div')
  body.className = 'reasoning-body'
  details.append(summary, body)
  live.body.append(details)
  return body
}

/* ---------------------------------------------------------- todo panel */

const normalizeTodos = (input) =>
  Array.isArray(input?.todos)
    ? input.todos
        .filter((entry) => entry && typeof entry === 'object')
        .map((entry) => ({
          task:
            typeof entry.task === 'string' ? entry.task : String(entry.task ?? ''),
          completed: entry.completed === true,
        }))
    : []

const upsertTodoPanel = (input) => {
  const todos = normalizeTodos(input)
  let panel = state.todoPanel
  if (!panel) {
    const live = ensureLive()
    endTextBlock()
    const card = document.createElement('div')
    card.className = 'todo-panel'
    const head = document.createElement('div')
    head.className = 'todo-head'
    const title = document.createElement('span')
    title.textContent = 'Todo list'
    const progress = document.createElement('span')
    progress.className = 'todo-progress'
    head.append(title, progress)
    const list = document.createElement('ul')
    list.className = 'todo-list'
    card.append(head, list)
    live.body.append(card)
    panel = state.todoPanel = { card, progress, list }
  }
  panel.list.innerHTML = ''
  const done = todos.filter((todo) => todo.completed).length
  panel.progress.textContent = todos.length
    ? `${done} of ${todos.length} done`
    : 'No tasks'
  for (const todo of todos) {
    const item = document.createElement('li')
    item.className = `todo-item${todo.completed ? ' done' : ''}`
    const check = document.createElement('span')
    check.className = 'todo-check'
    check.textContent = todo.completed ? '✓' : '○'
    const task = document.createElement('span')
    task.className = 'todo-task'
    task.textContent = todo.task
    item.append(check, task)
    panel.list.append(item)
  }
  scrollToEnd()
}

/* ---------------------------------------------------- follow-up chips */

const normalizeFollowups = (input) => {
  if (!Array.isArray(input?.followups)) return []
  const items = []
  for (const entry of input.followups) {
    if (!entry || typeof entry !== 'object') continue
    const prompt = typeof entry.prompt === 'string' ? entry.prompt.trim() : ''
    if (!prompt) continue
    const label = typeof entry.label === 'string' ? entry.label.trim() : ''
    items.push({ prompt, label: label || prompt })
  }
  return items
}

const addFollowupChips = (input) => {
  const followups = normalizeFollowups(input)
  if (!followups.length) return
  const live = ensureLive()
  endTextBlock()
  const wrap = document.createElement('div')
  wrap.className = 'followups'
  for (const entry of followups) {
    const chip = document.createElement('button')
    chip.type = 'button'
    chip.className = 'followup-chip'
    chip.textContent = entry.label
    chip.title = entry.prompt
    chip.onclick = () => {
      chip.classList.add('used')
      void sendSuggestion(entry.prompt)
    }
    wrap.append(chip)
  }
  live.body.append(wrap)
  scrollToEnd()
}

/* ------------------------------------------------------- ask_user form */

const normalizeAskQuestions = (input) => {
  if (!Array.isArray(input?.questions)) return []
  const questions = []
  for (const entry of input.questions) {
    if (!entry || typeof entry !== 'object') continue
    const question =
      typeof entry.question === 'string' ? entry.question : String(entry.question ?? '')
    const options = Array.isArray(entry.options)
      ? entry.options
          .filter((option) => option && typeof option === 'object')
          .map((option) => ({
            label:
              typeof option.label === 'string'
                ? option.label
                : String(option.label ?? ''),
            description:
              typeof option.description === 'string' ? option.description : '',
          }))
          .filter((option) => option.label)
      : []
    if (!options.length) continue
    questions.push({
      question,
      header: typeof entry.header === 'string' ? entry.header : '',
      options,
      multiSelect: entry.multiSelect === true,
      validation:
        entry.validation && typeof entry.validation === 'object'
          ? entry.validation
          : null,
    })
  }
  return questions
}

const validateOtherText = (question, text) => {
  const rules = question.validation
  if (!rules) return ''
  if (typeof rules.maxLength === 'number' && text.length > rules.maxLength) {
    return `Use ${rules.maxLength} characters or fewer.`
  }
  if (typeof rules.minLength === 'number' && text.length < rules.minLength) {
    return `Use at least ${rules.minLength} characters.`
  }
  if (typeof rules.pattern === 'string' && rules.pattern) {
    try {
      if (!new RegExp(rules.pattern).test(text)) {
        return rules.patternError || 'Does not match the required pattern.'
      }
    } catch {
      // An invalid pattern from the model must not block the user.
    }
  }
  return ''
}

const formatAskAnswers = (answers) => {
  if (!Array.isArray(answers)) return []
  const lines = []
  for (let index = 0; index < answers.length; index += 1) {
    const answer = answers[index]
    if (!answer || typeof answer !== 'object') continue
    const questionIndex = Number.isInteger(answer.questionIndex)
      ? answer.questionIndex
      : index
    const labels = Array.isArray(answer.selectedOptions)
      ? answer.selectedOptions.filter(
          (label) => typeof label === 'string' && label.trim(),
        )
      : typeof answer.selectedOption === 'string' && answer.selectedOption.trim()
        ? [answer.selectedOption]
        : []
    const parts = [...labels]
    if (typeof answer.otherText === 'string' && answer.otherText.trim()) {
      parts.push(`Other: ${answer.otherText.trim()}`)
    }
    lines.push(`Q${questionIndex + 1}: ${parts.join(', ')}`)
  }
  return lines
}

const closeAskCard = (record, message) => {
  if (!record || record.closed || record.answering) return
  record.closed = true
  record.card.classList.add('settled')
  for (const control of record.controls) control.disabled = true
  record.actions.remove()
  if (!record.settled) {
    record.head.textContent = 'Question closed'
    const note = document.createElement('div')
    note.className = 'ask-summary'
    note.textContent = message || 'The turn stopped before an answer was sent.'
    record.card.append(note)
  }
}

const closeAllAskCards = () => {
  for (const [requestId, record] of [...state.askCards]) {
    if (record.answering) {
      state.askCards.delete(requestId)
      continue
    }
    closeAskCard(record)
  }
  state.askCards.clear()
}

const renderAskUserForm = (event) => {
  const questions = normalizeAskQuestions({ questions: event.questions })
  if (!questions.length) return
  const live = ensureLive()
  endTextBlock()
  const card = document.createElement('div')
  card.className = 'ask-user-card'
  const head = document.createElement('div')
  head.className = 'ask-user-head'
  head.textContent = 'The agent needs your input'
  card.append(head)

  const controls = []
  const selections = questions.map(() => new Set())
  const others = []
  const optionButtons = []

  for (let questionIndex = 0; questionIndex < questions.length; questionIndex += 1) {
    const question = questions[questionIndex]
    const block = document.createElement('div')
    block.className = 'ask-question'
    if (question.header) {
      const chip = document.createElement('div')
      chip.className = 'ask-header'
      chip.textContent = question.header
      block.append(chip)
    }
    const text = document.createElement('div')
    text.className = 'ask-question-text'
    text.textContent = question.question
    block.append(text)
    const optionsWrap = document.createElement('div')
    optionsWrap.className = 'ask-options'
    optionButtons[questionIndex] = []
    for (const option of question.options) {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'ask-option'
      button.setAttribute('data-value', option.label)
      const label = document.createElement('span')
      label.className = 'ask-option-label'
      label.textContent = option.label
      button.append(label)
      if (option.description) {
        const desc = document.createElement('span')
        desc.className = 'ask-option-desc'
        desc.textContent = option.description
        button.append(desc)
      }
      button.onclick = () => {
        if (question.multiSelect) {
          if (selections[questionIndex].has(option.label)) {
            selections[questionIndex].delete(option.label)
          } else {
            selections[questionIndex].add(option.label)
          }
        } else {
          selections[questionIndex].clear()
          selections[questionIndex].add(option.label)
          if (others[questionIndex]) others[questionIndex].value = ''
          for (const other of optionButtons[questionIndex]) {
            other.classList.remove('selected')
          }
        }
        button.classList.toggle(
          'selected',
          selections[questionIndex].has(option.label),
        )
      }
      optionButtons[questionIndex].push(button)
      controls.push(button)
      optionsWrap.append(button)
    }
    block.append(optionsWrap)

    const otherLabel = document.createElement('label')
    otherLabel.className = 'ask-other-label'
    const otherText = document.createElement('span')
    otherText.textContent = 'Other'
    const otherInput = document.createElement('input')
    otherInput.type = 'text'
    otherInput.className = 'ask-other'
    otherInput.placeholder = 'Type a custom answer'
    otherInput.onclick = () => {
      if (question.multiSelect) return
      for (const other of optionButtons[questionIndex]) {
        other.classList.remove('selected')
      }
      selections[questionIndex].clear()
    }
    others[questionIndex] = otherInput
    controls.push(otherInput)
    otherLabel.append(otherText, otherInput)
    block.append(otherLabel)
    card.append(block)
  }

  const actions = document.createElement('div')
  actions.className = 'ask-user-actions'
  const error = document.createElement('span')
  error.className = 'ask-error'
  error.hidden = true
  const skip = document.createElement('button')
  skip.type = 'button'
  skip.className = 'ask-skip'
  skip.textContent = 'Skip'
  skip.title = 'Skip the questions and let the agent continue'
  const submit = document.createElement('button')
  submit.type = 'button'
  submit.className = 'ask-submit'
  submit.textContent = 'Submit answers'
  actions.append(error, skip, submit)
  card.append(actions)
  live.body.append(card)
  scrollToEnd()

  const record = {
    card,
    head,
    error,
    actions,
    skip,
    submit,
    controls,
    closed: false,
    settled: false,
    answering: false,
  }
  state.askCards.set(event.requestId, record)

  const settle = (summary, skipped) => {
    if (record.settled) return
    record.settled = true
    record.closed = true
    card.classList.add('settled')
    for (const control of controls) control.disabled = true
    actions.remove()
    head.textContent = skipped ? 'Question skipped' : 'Answers sent'
    const note = document.createElement('div')
    note.className = 'ask-summary'
    note.textContent = summary
    card.append(note)
    scrollToEnd()
  }

  const fail = (message) => {
    error.textContent = message
    error.hidden = false
  }

  skip.onclick = async () => {
    if (record.settled || record.answering) return
    record.answering = true
    try {
      await api.answerAskUser({ requestId: event.requestId, skipped: true })
      settle('Skipped — the agent will continue with your guidance.', true)
      setStatus('Working…')
    } catch (error) {
      record.answering = false
      fail(String(error?.message ?? error))
    }
  }

  submit.onclick = async () => {
    if (record.settled || record.answering) return
    error.hidden = true
    const answers = []
    for (let index = 0; index < questions.length; index += 1) {
      const question = questions[index]
      const selected = [...selections[index]]
      const other = others[index].value.trim()
      if (other) {
        const problem = validateOtherText(question, other)
        if (problem) {
          fail(`Question ${index + 1}: ${problem}`)
          return
        }
      }
      if (!selected.length && !other) {
        fail(`Answer question ${index + 1} or skip the questions.`)
        return
      }
      const answer = { questionIndex: index }
      if (question.multiSelect) {
        if (selected.length) answer.selectedOptions = selected
        if (other) answer.otherText = other
      } else if (other) {
        answer.otherText = other
      } else {
        answer.selectedOption = selected[0]
      }
      answers.push(answer)
    }
    record.answering = true
    try {
      await api.answerAskUser({ requestId: event.requestId, answers })
      settle(formatAskAnswers(answers).join('\n'), false)
      setStatus('Working…')
    } catch (error) {
      record.answering = false
      fail(String(error?.message ?? error))
    }
  }
}

const renderAskUserStatic = (input, output) => {
  const questions = normalizeAskQuestions(input)
  if (!questions.length) return
  const live = ensureLive()
  endTextBlock()
  const card = document.createElement('div')
  card.className = 'ask-user-card settled'
  const head = document.createElement('div')
  head.className = 'ask-user-head'
  head.textContent = 'Question asked'
  card.append(head)
  for (const question of questions) {
    const block = document.createElement('div')
    block.className = 'ask-question'
    if (question.header) {
      const chip = document.createElement('div')
      chip.className = 'ask-header'
      chip.textContent = question.header
      block.append(chip)
    }
    const text = document.createElement('div')
    text.className = 'ask-question-text'
    text.textContent = question.question
    block.append(text)
    const optionsWrap = document.createElement('div')
    optionsWrap.className = 'ask-options'
    for (const option of question.options) {
      const item = document.createElement('div')
      item.className = 'ask-option'
      const label = document.createElement('span')
      label.textContent = option.label
      item.append(label)
      if (option.description) {
        const desc = document.createElement('span')
        desc.className = 'ask-option-desc'
        desc.textContent = option.description
        item.append(desc)
      }
      optionsWrap.append(item)
    }
    block.append(optionsWrap)
    card.append(block)
  }
  const result = toolOutputValue(output)
  if (result && typeof result === 'object') {
    if (result.skipped === true) {
      head.textContent = 'Question skipped'
      const note = document.createElement('div')
      note.className = 'ask-summary'
      note.textContent = 'Skipped — the agent continued without an answer.'
      card.append(note)
    } else if (Array.isArray(result.answers) && result.answers.length) {
      const lines = formatAskAnswers(result.answers)
      if (lines.length) {
        head.textContent = 'Answers sent'
        const note = document.createElement('div')
        note.className = 'ask-summary'
        note.textContent = lines.join('\n')
        card.append(note)
      }
    }
  }
  live.body.append(card)
}

/* ----------------------------------------------------- slash commands */

const SLASH_COMMANDS = [
  { name: 'help', description: 'Show commands and keyboard shortcuts' },
  { name: 'new', description: 'Start a new conversation (Ctrl+N)' },
  { name: 'search', description: 'Search your conversation history' },
  { name: 'settings', description: 'Open providers and settings' },
  { name: 'files', description: 'Toggle the project files panel' },
  { name: 'terminal', description: 'Toggle the terminal panel' },
  { name: 'export', description: 'Save this conversation as .md or .json' },
  { name: 'copy', description: 'Copy this conversation as Markdown' },
  { name: 'stop', description: 'Stop the running turn' },
]

const showHelp = () => {
  const turn = document.createElement('div')
  turn.className = 'turn'
  const card = document.createElement('div')
  card.className = 'help-card'
  const title = document.createElement('div')
  title.className = 'help-title'
  title.textContent = 'Commands and shortcuts'
  const grid = document.createElement('dl')
  grid.className = 'help-grid'
  const rows = [
    ...SLASH_COMMANDS.map((command) => [`/${command.name}`, command.description]),
    ['@path', 'Suggest and insert a project file path'],
    ['↑ / ↓', 'Recall earlier prompts in the composer'],
    ['Ctrl+N', 'Start a new conversation'],
    ['Enter', 'Send the prompt'],
    ['Shift+Enter', 'Add a new line'],
    ['Esc', 'Stop the running turn'],
  ]
  for (const [key, description] of rows) {
    const term = document.createElement('dt')
    term.textContent = key
    const detail = document.createElement('dd')
    detail.textContent = description
    grid.append(term, detail)
  }
  card.append(title, grid)
  turn.append(card)
  transcript().append(turn)
  scrollToEnd(true)
}

const executeSlashCommand = (name) => {
  switch (name) {
    case 'help':
      showHelp()
      break
    case 'new':
      if (startThread()) focusPrompt()
      break
    case 'search':
      el('thread-search')?.focus()
      break
    case 'settings':
      openSettings()
      break
    case 'files':
      void toggleExplorer()
      break
    case 'terminal':
      void toggleTerminal()
      break
    case 'export':
      if (!state.threadId) notice('Start a conversation before exporting it.')
      else if (state.running) notice('Stop the turn before exporting this conversation.')
      else void exportThreadById(state.threadId)
      break
    case 'copy':
      void copyThreadById(state.threadId)
      break
    case 'stop':
      if (state.running) el('stop').click()
      else notice('No turn is running.')
      break
    default:
      break
  }
}

/* --------------------------------------------------------- subagents */

const ensureSubagentBlock = (agentId, agentType, displayName, name) => {
  const live = ensureLive()
  endTextBlock()
  const key = agentId || agentType || 'subagent'
  let block = live.subagents.get(key)
  if (!block) {
    const details = document.createElement('details')
    details.className = 'subagent'
    details.open = true
    const summary = document.createElement('summary')
    const title = document.createElement('span')
    title.className = 'subagent-name'
    title.textContent =
      displayName || name || (agentType ? String(agentType) : 'Subagent')
    const type = document.createElement('span')
    type.className = 'subagent-type'
    type.textContent = agentType ? String(agentType) : ''
    const status = document.createElement('span')
    status.className = 'subagent-status'
    status.textContent = 'running'
    summary.append(title)
    if (agentType) summary.append(type)
    if (name && name !== title.textContent) {
      const label = document.createElement('span')
      label.className = 'subagent-type'
      label.textContent = name
      summary.append(label)
    }
    summary.append(status)
    const body = document.createElement('pre')
    body.className = 'subagent-body'
    details.append(summary, body)
    live.body.append(details)
    block = {
      details,
      title,
      status,
      body,
      text: '',
      name: title.textContent,
      agentType: agentType ? String(agentType) : '',
    }
    live.subagents.set(key, block)
  }
  return block
}

/* ------------------------------------------------------------ connections */

const CONNECTION_STORAGE_KEY = 'turbocode.connection'

const connectionOptionLabel = (connection) => {
  const name = String(connection.name ?? '').trim()
  const model = String(connection.model ?? '').trim()
  if (name && model && name !== model) return `${name} · ${model}`
  return model || name || String(connection.provider ?? '') || 'Provider'
}

const rememberConnection = () => {
  const id = el('connection-select').value
  try {
    if (id) localStorage.setItem(CONNECTION_STORAGE_KEY, id)
    else localStorage.removeItem(CONNECTION_STORAGE_KEY)
  } catch {
    // Remembering the last provider is a convenience; a storage failure must not block it.
  }
}

const rememberedConnection = () => {
  try {
    return localStorage.getItem(CONNECTION_STORAGE_KEY) || ''
  } catch {
    return ''
  }
}

const selectConnection = () => {
  const select = el('connection-select')
  const previous = select.value
  const remembered = rememberedConnection()
  select.innerHTML = ''
  for (const connection of state.connections) {
    const option = document.createElement('option')
    option.value = connection.id
    option.textContent = connectionOptionLabel(connection)
    select.append(option)
  }
  if (!state.connections.length) {
    const placeholder = document.createElement('option')
    placeholder.textContent = 'Add a provider…'
    placeholder.value = ''
    select.append(placeholder)
  }
  const known = (id) =>
    Boolean(id) && state.connections.some((entry) => entry.id === id)
  const next = known(previous) ? previous : known(remembered) ? remembered : ''
  if (next) select.value = next
  select.disabled = state.connections.length === 0
  rememberConnection()
  paintContext()
  void refreshEfforts()
}

const EFFORT_LABELS = {
  low: 'Low effort',
  medium: 'Medium effort',
  high: 'High effort',
  xhigh: 'Extra high effort',
  max: 'Max effort',
  ultra: 'Ultra effort',
}

const effortKey = (connectionId) => `turbocode.effort.${connectionId}`

/**
 * Reasoning rungs are per provider, and an empty choice means "whatever the
 * provider defaults to" — the only safe answer for a model we cannot inspect.
 */
const refreshEfforts = async () => {
  const select = el('effort-select')
  const connection = state.connections.find(
    (entry) => entry.id === el('connection-select').value,
  )
  select.innerHTML = ''
  if (!connection) {
    select.disabled = true
    return
  }

  const rungs = await api
    .reasoningEfforts({ provider: connection.provider })
    .catch(() => [])

  const automatic = document.createElement('option')
  automatic.value = ''
  automatic.textContent = 'Default effort'
  select.append(automatic)

  for (const rung of rungs) {
    const option = document.createElement('option')
    option.value = rung
    option.textContent = EFFORT_LABELS[rung] ?? rung
    select.append(option)
  }

  const saved = localStorage.getItem(effortKey(connection.id)) ?? ''
  select.value = rungs.includes(saved) ? saved : ''
  select.disabled = rungs.length === 0
}

const syncProviderFields = () => {
  const isOpenRouter = el('field-provider').value === 'openrouter'
  el('field-base-url').disabled = isOpenRouter
  // A saved entry keeps its provider: moving one to another endpoint needs the
  // credential again, which is a new entry, not an edit.
  el('field-provider').disabled = Boolean(state.editing)
  if (isOpenRouter && !state.editing) el('field-base-url').value = ''
  el('field-key').placeholder = state.editing
    ? 'Leave blank to keep the saved key'
    : isOpenRouter
      ? 'sk-…'
      : 'Leave blank for local servers'
}

const fillForm = (connection) => {
  state.editing = connection
    ? { id: connection.id, revision: connection.revision }
    : null
  el('field-name').value = connection?.name ?? ''
  el('field-provider').value = connection?.provider ?? 'openai-compatible'
  el('field-model').value = connection?.model ?? ''
  el('field-base-url').value = connection?.baseUrl ?? ''
  el('field-key').value = ''
  el('field-context').value = connection?.contextWindow ?? ''
  el('field-max-output').value = connection?.maxOutputTokens ?? ''
  el('connection-submit').textContent = connection ? 'Save changes' : 'Add provider'
  el('cancel-edit').hidden = !connection
  syncProviderFields()
  el('connection-error').hidden = true
  if (el('settings').open) el('field-name').focus()
}

const applyScannedModel = (server, model) => {
  if (state.editing && el('field-provider').value !== 'openai-compatible') {
    fillForm(null)
  }
  el('field-provider').value = 'openai-compatible'
  syncProviderFields()
  if (!state.editing && !el('field-name').value.trim()) {
    el('field-name').value = server.name
  }
  el('field-model').value = model
  el('field-base-url').value = server.baseUrl
  if (!el('field-key').value) el('field-key').value = 'local'
  el('connection-error').hidden = true
  el('field-model').focus()
}

const renderLocalScan = (servers) => {
  const box = el('local-scan-result')
  if (!box) return
  box.innerHTML = ''
  box.hidden = false
  const found = servers.filter(
    (server) => server.reachable && Array.isArray(server.models) && server.models.length,
  )
  if (!found.length) {
    const note = document.createElement('p')
    note.className = 'settings-note'
    note.textContent =
      'No local models found. Start Ollama or LM Studio, load a model, then scan again.'
    box.append(note)
    return
  }

  for (const server of servers) {
    const card = document.createElement('div')
    card.className = `local-server${server.reachable ? '' : ' unavailable'}`

    const head = document.createElement('div')
    head.className = 'local-server-head'
    const name = document.createElement('span')
    name.className = 'local-server-name'
    name.textContent = server.name
    const url = document.createElement('small')
    url.textContent = server.baseUrl
    head.append(name, url)
    card.append(head)

    if (!server.reachable) {
      const note = document.createElement('p')
      note.className = 'local-server-empty'
      note.textContent = `No server answered${server.detail ? ` (${server.detail})` : ''}.`
      card.append(note)
    } else if (!server.models.length) {
      const note = document.createElement('p')
      note.className = 'local-server-empty'
      note.textContent = 'The server is running, but it lists no models.'
      card.append(note)
    } else {
      const chips = document.createElement('div')
      chips.className = 'model-suggestions'
      for (const model of server.models.slice(0, 20)) {
        const chip = document.createElement('button')
        chip.type = 'button'
        chip.className = 'chip-small'
        chip.textContent = model
        chip.title = `Use ${model} from ${server.name}`
        chip.onclick = () => applyScannedModel(server, model)
        chips.append(chip)
      }
      card.append(chips)
      if (server.models.length > 20) {
        const more = document.createElement('small')
        more.textContent = `and ${server.models.length - 20} more`
        card.append(more)
      }
    }

    box.append(card)
  }
}

const scanLocalModels = async () => {
  const button = el('scan-local-models')
  const box = el('local-scan-result')
  if (!button || button.disabled) return
  button.disabled = true
  button.textContent = 'Scanning…'
  box.innerHTML = ''
  box.hidden = false
  const waiting = document.createElement('p')
  waiting.className = 'settings-note'
  waiting.textContent = 'Checking Ollama and LM Studio on this computer…'
  box.append(waiting)
  try {
    const servers = await api.scanLocalModels()
    renderLocalScan(Array.isArray(servers) ? servers : [])
  } catch (error) {
    box.innerHTML = ''
    const line = document.createElement('p')
    line.className = 'form-error'
    line.textContent = String(error?.message ?? error)
    box.append(line)
  } finally {
    button.disabled = false
    button.textContent = 'Scan local models'
  }
}

/* ----------------------------------------------------------- setup import */

const setupSourceLabels = {
  claude: 'Claude Code',
  codex: 'Codex',
  cursor: 'Cursor',
  antigravity: 'Antigravity',
}
const setupKindLabels = {
  instructions: 'Instructions',
  mcp: 'MCP server',
  skill: 'Skill',
  command: 'Command',
  hook: 'Hook',
}
const setupApplyLabels = {
  imported: 'Imported',
  unchanged: 'Already imported',
  conflict: 'Not changed — a different entry with this name already exists',
  unsupported: 'Not supported here',
  stale: 'Source changed — scan again',
  failed: 'Could not import',
  declined: 'Skipped',
}
const setupKindSupported = (kind) => kind === 'instructions' || kind === 'mcp'

const renderSetupImport = () => {
  const list = el('setup-import-list')
  const errorLine = el('setup-import-error')
  const statusLine = el('setup-import-status')
  const applyButton = el('apply-setup-import')
  list.innerHTML = ''
  errorLine.hidden = !state.setupImportError
  errorLine.textContent = state.setupImportError
  statusLine.textContent = state.setupImportStatus
  applyButton.disabled = !state.setupImportSelected.size

  if (!state.setupImport.length) {
    const empty = document.createElement('p')
    empty.className = 'settings-note'
    empty.textContent =
      'No setup files found for Claude Code, Codex, Cursor, or Antigravity on this computer.'
    list.append(empty)
    return
  }

  for (const item of state.setupImport) {
    const supported = item.status === 'available' && setupKindSupported(item.kind)
    const row = document.createElement('button')
    row.type = 'button'
    row.className = 'setup-import-item'
    row.classList.toggle('selected', state.setupImportSelected.has(item.id))
    row.disabled = !supported

    const meta = document.createElement('span')
    meta.className = 'setup-import-meta'
    const name = document.createElement('strong')
    name.textContent = item.displayName
    const detail = document.createElement('small')
    detail.textContent = `${setupSourceLabels[item.source] ?? item.source} · ${setupKindLabels[item.kind] ?? item.kind}`
    meta.append(name, detail)

    const note = document.createElement('small')
    note.className = 'setup-import-note'
    const result = state.setupImportResults.get(item.id)
    if (result) {
      note.textContent = setupApplyLabels[result.status] ?? result.status
      if (result.reason) note.title = result.reason
    } else if (item.status !== 'available') {
      note.textContent = item.reason || 'This item is not available.'
    } else if (!setupKindSupported(item.kind)) {
      note.textContent = `${setupKindLabels[item.kind] ?? item.kind} import is not available in this app.`
    } else if (state.setupImportSelected.has(item.id)) {
      note.textContent = 'Selected'
    } else if (item.kind === 'instructions') {
      note.textContent = 'Appends to AGENTS.md in the open folder'
    } else {
      note.textContent = 'Adds to MCP servers'
    }

    row.append(meta, note)
    row.onclick = () => {
      if (!supported) return
      if (state.setupImportSelected.has(item.id)) state.setupImportSelected.delete(item.id)
      else state.setupImportSelected.add(item.id)
      renderSetupImport()
    }
    list.append(row)
  }
}

const scanSetupImport = async () => {
  const button = el('scan-setup-import')
  const box = el('setup-import-result')
  if (!button || button.disabled) return
  button.disabled = true
  button.textContent = 'Scanning…'
  state.setupImport = []
  state.setupImportSelected.clear()
  state.setupImportResults.clear()
  state.setupImportError = ''
  state.setupImportStatus = ''
  box.hidden = false
  const list = el('setup-import-list')
  list.innerHTML = ''
  const waiting = document.createElement('p')
  waiting.className = 'settings-note'
  waiting.textContent = 'Checking this computer for setup files…'
  list.append(waiting)
  try {
    const result = await api.scanSetupImport()
    state.setupImport = Array.isArray(result?.items) ? result.items : []
  } catch (error) {
    state.setupImportError = String(error?.message ?? error)
  } finally {
    button.disabled = false
    button.textContent = 'Scan this computer'
    renderSetupImport()
  }
}

const applySetupImport = async () => {
  const button = el('apply-setup-import')
  if (!button || button.disabled) return
  const ids = [...state.setupImportSelected]
  if (!ids.length) return
  const cwd = String(state.cwd || '').trim()
  if (!cwd) {
    state.setupImportError = 'Choose a folder before importing setup.'
    renderSetupImport()
    return
  }
  state.setupImportError = ''
  state.setupImportStatus = ''
  button.disabled = true
  button.textContent = 'Importing…'
  try {
    const result = await api.applySetupImport({ ids, cwd })
    const results = Array.isArray(result?.results) ? result.results : []
    state.setupImportResults = new Map(results.map((entry) => [entry.id, entry]))
    state.setupImportSelected.clear()
    const imported = results.filter((entry) => entry.status === 'imported').length
    state.setupImportStatus = imported
      ? `Imported ${imported} item${imported === 1 ? '' : 's'}.`
      : 'Nothing changed.'
    const changedMcp = state.setupImport.some(
      (item) =>
        item.kind === 'mcp' &&
        ids.includes(item.id) &&
        state.setupImportResults.get(item.id)?.status === 'imported',
    )
    if (changedMcp) {
      await refreshMcp()
      void checkUncheckedMcp()
    }
  } catch (error) {
    state.setupImportError = String(error?.message ?? error)
  } finally {
    button.textContent = 'Import selected'
    renderSetupImport()
  }
}

const renderConnections = () => {
  const list = el('connection-list')
  list.innerHTML = ''

  if (!state.connections.length) {
    const empty = document.createElement('li')
    empty.className = 'notice'
    empty.textContent = 'No providers yet — add one below.'
    list.append(empty)
  }

  for (const connection of state.connections) {
    const item = document.createElement('li')

    const meta = document.createElement('div')
    meta.className = 'connection-meta'
    const name = document.createElement('span')
    name.textContent = connection.name
    const detail = document.createElement('small')
    detail.textContent = `${connection.provider} · ${connection.model}`
    meta.append(name, detail)

    const edit = document.createElement('button')
    edit.className = 'ghost'
    edit.textContent = 'Edit'
    edit.onclick = () => fillForm(connection)

    const test = document.createElement('button')
    test.className = 'ghost'
    test.textContent = 'Test'
    test.onclick = async () => {
      test.disabled = true
      test.textContent = 'Testing…'
      try {
        const result = await api.validateConnection({
          id: connection.id,
          revision: connection.revision,
        })
        test.textContent = result.ok ? 'Reachable' : 'Failed'
        if (result.message) detail.textContent = result.message
        if (Array.isArray(result.availableModels) && result.availableModels.length) {
          const suggestions = document.createElement('div')
          suggestions.className = 'model-suggestions'
          for (const model of result.availableModels.slice(0, 8)) {
            const chip = document.createElement('button')
            chip.className = 'chip-small'
            chip.textContent = model
            chip.title = 'Use this model id'
            chip.onclick = async () => {
              try {
                await api.updateConnection({
                  id: connection.id,
                  revision: connection.revision,
                  patch: { model },
                })
                await refreshConnections()
              } catch (error) {
                detail.textContent = String(error?.message ?? error)
              }
            }
            suggestions.append(chip)
          }
          item.append(suggestions)
        }
      } catch (error) {
        test.textContent = 'Failed'
        detail.textContent = String(error?.message ?? error)
      } finally {
        setTimeout(() => {
          test.disabled = false
          test.textContent = 'Test'
        }, 2200)
      }
    }

    const remove = document.createElement('button')
    remove.className = 'ghost'
    remove.textContent = 'Remove'
    remove.onclick = () => {
      openActionDialog({
        title: 'Remove provider',
        message: `Remove "${connection.name}"? Its saved API key is deleted from this computer.`,
        confirmLabel: 'Remove',
        busyLabel: 'Removing…',
        danger: true,
        onConfirm: async () => {
          await api.removeConnection({
            id: connection.id,
            revision: connection.revision,
          })
          await refreshConnections()
        },
      })
    }

    item.append(meta, edit, test, remove)
    list.append(item)
  }

  selectConnection()
}

/* ------------------------------------------------------------------- mcp */

const mcpStatusText = (server) => {
  if (server.checking) return 'Checking…'
  if (server.status === 'ready') {
    const count = Array.isArray(server.tools) ? server.tools.length : 0
    const took = typeof server.durationMs === 'number' ? ` · ${server.durationMs} ms` : ''
    return `Ready · ${count} tool${count === 1 ? '' : 's'}${took}`
  }
  if (server.status === 'error') {
    return `Failed${server.error ? `: ${server.error}` : ''}`
  }
  return 'Not checked'
}

const renderMcp = () => {
  const list = el('mcp-list')
  list.innerHTML = ''

  if (!state.mcp.length) {
    const empty = document.createElement('li')
    empty.className = 'notice'
    empty.textContent = 'No servers added — the agent runs with its bundled tools.'
    list.append(empty)
    return
  }

  for (const server of state.mcp) {
    const item = document.createElement('li')

    const meta = document.createElement('div')
    meta.className = 'connection-meta'
    const name = document.createElement('span')
    name.textContent = server.name
    const detail = document.createElement('small')
    detail.textContent =
      server.type === 'stdio'
        ? [server.command, ...(server.args ?? [])].filter(Boolean).join(' ')
        : `${server.type.toUpperCase()} ${server.url ?? ''}`
    meta.append(name, detail)

    const keys = Object.keys(
      (server.type === 'stdio' ? server.env : server.headers) ?? {},
    )
    if (keys.length) {
      const values = document.createElement('small')
      values.className = 'mcp-env-summary'
      values.textContent = `${server.type === 'stdio' ? 'Env' : 'Headers'}: ${keys.join(', ')}`
      meta.append(values)
    }

    const status = document.createElement('small')
    const statusKind = server.checking ? 'checking' : server.status || 'unknown'
    status.className = `mcp-status mcp-status-${statusKind}`
    status.textContent = mcpStatusText(server)
    if (server.error) status.title = server.error
    meta.append(status)

    const actions = document.createElement('div')
    actions.className = 'mcp-actions'

    const check = document.createElement('button')
    check.type = 'button'
    check.className = 'ghost'
    check.textContent = 'Check'
    check.title = `Connect to ${server.name} and list its tools`
    check.onclick = () => void checkMcpServer(server.name)

    const remove = document.createElement('button')
    remove.type = 'button'
    remove.className = 'ghost'
    remove.textContent = 'Remove'
    remove.onclick = () => {
      openActionDialog({
        title: 'Remove MCP server',
        message: `Remove "${server.name}"? It will no longer join your runs.`,
        confirmLabel: 'Remove',
        busyLabel: 'Removing…',
        danger: true,
        onConfirm: async () => {
          state.mcp = await api.removeMcpServer({ name: server.name })
          renderMcp()
        },
      })
    }

    actions.append(check, remove)
    item.append(meta, actions)

    if (server.status === 'ready') {
      const tools = Array.isArray(server.tools) ? server.tools : []
      if (tools.length) {
        const toolList = document.createElement('ul')
        toolList.className = 'mcp-tools'
        for (const tool of tools.slice(0, 50)) {
          const entry = document.createElement('li')
          entry.className = 'mcp-tool'
          const toolName = document.createElement('code')
          toolName.textContent = tool.name
          entry.append(toolName)
          if (tool.description) {
            const description = document.createElement('span')
            description.textContent = tool.description
            entry.title = tool.description
            entry.append(description)
          }
          toolList.append(entry)
        }
        if (tools.length > 50) {
          const more = document.createElement('li')
          more.className = 'notice mcp-tool-more'
          more.textContent = `and ${tools.length - 50} more`
          toolList.append(more)
        }
        item.append(toolList)
      } else {
        const empty = document.createElement('small')
        empty.className = 'mcp-no-tools'
        empty.textContent = 'The server is reachable but offers no tools.'
        item.append(empty)
      }
    }

    list.append(item)
  }
}

const checkMcpServer = async (serverName) => {
  if (!state.mcp.some((server) => server.name === serverName && !server.checking)) return
  state.mcp = state.mcp.map((server) =>
    server.name === serverName ? { ...server, checking: true } : server,
  )
  renderMcp()
  try {
    const updated = await api.checkMcpServer({ name: serverName })
    if (Array.isArray(updated)) state.mcp = updated
  } catch (error) {
    state.mcp = state.mcp.map((server) =>
      server.name === serverName
        ? {
            ...server,
            checking: false,
            status: 'error',
            error: String(error?.message ?? error),
            tools: [],
          }
        : server,
    )
  }
  renderMcp()
}

const checkUncheckedMcp = async () => {
  const pending = state.mcp
    .filter((server) => !server.status || server.status === 'unknown')
    .map((server) => server.name)
  for (const serverName of pending) {
    if (!state.mcp.some((server) => server.name === serverName)) continue
    await checkMcpServer(serverName)
  }
}

const refreshMcp = async () => {
  // Listing saved servers only; probing one needs an explicit user action.
  state.mcp = await api.listMcpServers().catch(() => [])
  renderMcp()
}

/* ---------------------------------------------------------------- threads */

const resetThreadSearchState = () => {
  if (state.searchTimer) {
    clearTimeout(state.searchTimer)
    state.searchTimer = null
  }
  state.searchQuery = ''
  state.searchResults = []
  state.searchError = ''
  state.searching = false
  state.searchSeq += 1
  const input = el('thread-search')
  if (input) input.value = ''
  const clear = el('clear-thread-search')
  if (clear) clear.hidden = true
}

const renderThreadSearchResults = () => {
  const list = el('thread-search-results')
  if (!list) return
  list.innerHTML = ''
  const query = state.searchQuery.trim()
  if (!query) return

  if (state.searching) {
    const note = document.createElement('li')
    note.className = 'notice search-note'
    note.textContent = 'Searching conversations…'
    list.append(note)
    return
  }
  if (state.searchError) {
    const note = document.createElement('li')
    note.className = 'notice search-note'
    note.textContent = state.searchError
    list.append(note)
    return
  }
  if (!state.searchResults.length) {
    const note = document.createElement('li')
    note.className = 'notice search-note'
    note.textContent = `No conversations match "${query}".`
    list.append(note)
    return
  }

  for (const result of state.searchResults) {
    const item = document.createElement('li')
    item.className = 'search-result'

    const title = document.createElement('span')
    title.className = 'search-result-title'
    title.textContent = result.title

    const snippet = document.createElement('span')
    snippet.className = 'search-result-snippet'
    snippet.textContent =
      result.snippet || (result.titleMatch ? 'Title match' : 'No preview available.')

    const meta = document.createElement('small')
    meta.className = 'search-result-meta'
    const bits = []
    const when = formatWhen(result.updatedAt)
    if (when) bits.push(when)
    if (result.titleMatch) bits.push('Title match')
    if (result.matchedMessages > 0) {
      bits.push(`${result.matchedMessages} message${result.matchedMessages === 1 ? '' : 's'}`)
    }
    bits.push(messageCountLabel(result.messageCount ?? 0))
    meta.textContent = bits.join(' · ')

    item.append(title, snippet, meta)
    const openResult = () => void openThread(result.threadId)
    item.onclick = openResult
    makeKeyboardButton(item, openResult)
    list.append(item)
  }
}

const runThreadSearch = async (rawQuery) => {
  if (state.searchTimer) {
    clearTimeout(state.searchTimer)
    state.searchTimer = null
  }
  const query = String(rawQuery ?? '').trim()
  state.searchQuery = query
  state.searchError = ''
  state.searchResults = []
  const seq = ++state.searchSeq
  const clear = el('clear-thread-search')
  if (clear) clear.hidden = !query
  if (!query) {
    state.searching = false
    renderThreads()
    return
  }
  state.searching = true
  renderThreads()
  try {
    const results = await api.searchThreads({ query })
    if (seq !== state.searchSeq) return
    state.searchResults = Array.isArray(results) ? results : []
  } catch (error) {
    if (seq !== state.searchSeq) return
    state.searchResults = []
    state.searchError = String(error?.message ?? error)
  }
  state.searching = false
  renderThreads()
}

const clearThreadSearch = (focus = false) => {
  resetThreadSearchState()
  renderThreads()
  if (focus) el('thread-search')?.focus()
}

const exportThreadById = async (threadId) => {
  try {
    const result = await api.exportThread({ threadId })
    if (!result?.saved) return
    setStatus(result.path ? `Exported to ${result.path}` : 'Conversation exported')
    el('status').title = result.path ?? ''
  } catch (error) {
    notice(String(error?.message ?? error))
  }
}

const copyThreadById = async (threadId) => {
  if (!threadId) {
    notice('Start a conversation before copying it.')
    return
  }
  try {
    const result = await api.copyThread({ threadId })
    if (!result?.copied) {
      notice('The conversation could not be copied.')
      return
    }
    setStatus('Copied conversation as Markdown')
    el('status').title = result.length ? `${result.length} characters` : ''
  } catch (error) {
    notice(String(error?.message ?? error))
  }
}

const renderThreads = () => {
  const list = el('thread-list')
  const results = el('thread-search-results')
  const searching = Boolean(state.searchQuery.trim())
  if (results) {
    results.hidden = !searching
    if (searching) renderThreadSearchResults()
  }
  if (list) list.hidden = searching
  if (searching) return
  if (!list) return
  list.innerHTML = ''

  for (const thread of state.threads) {
    const item = document.createElement('li')
    if (thread.id === state.threadId) item.classList.add('active')

    const info = document.createElement('div')
    info.className = 'thread-info'
    const head = document.createElement('div')
    head.className = 'thread-head'
    const openThisThread = () => openThread(thread.id)
    const title = document.createElement('span')
    title.className = 'thread-title'
    title.textContent = thread.title
    title.title = thread.title
    title.onclick = openThisThread
    makeKeyboardButton(title, openThisThread)
    head.append(title)

    if (thread.interrupted) {
      const flag = document.createElement('span')
      flag.className = 'thread-flag'
      flag.textContent = 'Interrupted'
      flag.title = 'The last turn did not finish. Open this conversation to continue.'
      flag.onclick = openThisThread
      makeKeyboardButton(flag, openThisThread)
      head.append(flag)
    }
    const meta = document.createElement('small')
    meta.className = 'thread-meta'
    const metaBits = []
    const when = formatWhen(thread.updatedAt)
    if (when) metaBits.push(when)
    if (typeof thread.messageCount === 'number') {
      metaBits.push(messageCountLabel(thread.messageCount))
    }
    meta.textContent = metaBits.join(' · ')
    info.append(head, meta)
    item.append(info)

    const actions = document.createElement('div')
    actions.className = 'thread-actions'

    const exportButton = document.createElement('button')
    exportButton.textContent = '⤓'
    exportButton.title = 'Export conversation'
    exportButton.onclick = (event) => {
      event.stopPropagation()
      void exportThreadById(thread.id)
    }

    const copyButton = document.createElement('button')
    copyButton.textContent = '⧉'
    copyButton.title = 'Copy conversation as Markdown'
    copyButton.onclick = (event) => {
      event.stopPropagation()
      void copyThreadById(thread.id)
    }

    const rename = document.createElement('button')
    rename.textContent = '✎'
    rename.title = 'Rename'
    rename.onclick = (event) => {
      event.stopPropagation()
      openActionDialog({
        title: 'Rename conversation',
        value: thread.title ?? '',
        inputLabel: 'Conversation title',
        placeholder: 'Conversation title',
        confirmLabel: 'Rename',
        busyLabel: 'Renaming…',
        emptyError: 'Enter a title for this conversation.',
        onConfirm: async (value) => {
          if (value === thread.title) return
          await api.renameThread({ threadId: thread.id, title: value })
          await refreshThreads()
        },
      })
    }

    const remove = document.createElement('button')
    remove.textContent = '✕'
    remove.title = 'Delete'
    remove.onclick = (event) => {
      event.stopPropagation()
      if (state.running && state.threadId === thread.id) {
        notice('Stop the turn before deleting this conversation.')
        return
      }
      openActionDialog({
        title: 'Delete conversation',
        message: `Delete "${thread.title}"? This removes its saved messages and cannot be undone.`,
        confirmLabel: 'Delete',
        busyLabel: 'Deleting…',
        danger: true,
        onConfirm: async () => {
          await api.removeThread({ threadId: thread.id })
          if (state.threadId === thread.id) startThread()
          await refreshThreads()
        },
      })
    }

    actions.append(rename, remove, exportButton, copyButton)
    item.append(actions)
    list.append(item)
  }
}

/* ------------------------------------------------------------- checkpoints */

const CHANGE_LABELS = { created: 'new', deleted: 'deleted', modified: 'edited' }

const setCheckpoints = (checkpoints) => {
  state.checkpoints = Array.isArray(checkpoints) ? checkpoints : []
  renderCheckpoints()
}

const renderCheckpoints = () => {
  const section = el('checkpoints-section')
  const list = el('checkpoint-list')
  if (!section || !list) return
  list.innerHTML = ''
  if (!state.threadId || !state.checkpoints.length) {
    section.hidden = true
    return
  }
  section.hidden = false
  const busy = state.running || state.reverting

  for (const checkpoint of state.checkpoints) {
    const item = document.createElement('li')
    item.className = 'checkpoint'

    const head = document.createElement('div')
    head.className = 'checkpoint-head'

    const label = document.createElement('span')
    label.className = 'checkpoint-label'
    const prompt = (checkpoint.prompt ?? '').trim() || 'Turn changes'
    label.textContent = prompt.length > 36 ? `${prompt.slice(0, 36)}…` : prompt
    label.title = `${prompt}\n${new Date(checkpoint.createdAt).toLocaleString()}`

    const undoAll = document.createElement('button')
    undoAll.type = 'button'
    undoAll.className = 'checkpoint-action'
    undoAll.textContent = 'Undo turn'
    undoAll.title = 'Revert every file changed by this turn'
    undoAll.disabled = busy
    undoAll.onclick = () => void revertTurn(checkpoint)

    head.append(label, undoAll)

    const files = document.createElement('ul')
    files.className = 'checkpoint-files'
    for (const file of checkpoint.files) {
      const row = document.createElement('li')
      row.className = 'checkpoint-file'

      const filePath = document.createElement('span')
      filePath.className = 'checkpoint-path'
      filePath.textContent = file.path
      filePath.title = file.path

      const change = document.createElement('span')
      change.className = `checkpoint-change ${file.change}`
      change.textContent = CHANGE_LABELS[file.change] ?? file.change

      const undo = document.createElement('button')
      undo.type = 'button'
      undo.className = 'checkpoint-action'
      undo.textContent = 'Undo'
      undo.title = `Revert ${file.path}`
      undo.disabled = busy
      undo.onclick = () => void revertFile(checkpoint, file)

      row.append(filePath, change, undo)
      files.append(row)
    }

    item.append(head, files)
    list.append(item)
  }
}

const refreshCheckpoints = async () => {
  const threadId = state.threadId
  if (!threadId) {
    setCheckpoints([])
    return
  }
  const checkpoints = await api.listCheckpoints({ threadId }).catch(() => [])
  if (state.threadId !== threadId) return
  setCheckpoints(checkpoints)
}

const applyRevert = async (request, statusText) => {
  if (state.running) {
    notice('Stop the turn before reverting files.')
    return
  }
  if (state.reverting) return
  state.reverting = true
  renderCheckpoints()
  try {
    const checkpoints = await request()
    setCheckpoints(checkpoints)
    if (!el('explorer').hidden) void refreshFiles()
    setStatus(statusText)
  } catch (error) {
    notice(String(error?.message ?? error))
  } finally {
    state.reverting = false
    renderCheckpoints()
  }
}

const revertFile = (checkpoint, file) =>
  applyRevert(
    () => api.revertCheckpointFile({ checkpointId: checkpoint.id, path: file.path }),
    `Reverted ${file.path}`,
  )

const revertTurn = (checkpoint) =>
  applyRevert(
    () => api.revertCheckpoint({ checkpointId: checkpoint.id }),
    `Reverted ${checkpoint.files.length} file${checkpoint.files.length === 1 ? '' : 's'}`,
  )

/* ---------------------------------------------------------------- history */

const partsText = (content) => {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .filter((part) => part && part.type === 'text' && typeof part.text === 'string')
    .map((part) => part.text)
    .join('\n')
}

const partsImages = (content) => {
  if (!Array.isArray(content)) return []
  return content
    .filter(
      (part) => part && part.type === 'image' && typeof part.image === 'string' && part.image,
    )
    .map((part, index) => ({
      data: String(part.image).replace(/^data:[^;,]+;base64,/i, ''),
      mediaType:
        typeof part.mediaType === 'string' && part.mediaType
          ? part.mediaType
          : 'image/png',
      name: `Attached image ${index + 1}`,
    }))
}

const clearCompactionPending = () => {
  if (!state.compactionNote) return
  state.compactionNote.remove()
  state.compactionNote = null
}

const finishTurn = () => {
  if (state.live) {
    if (state.live.textNode) {
      paintText(state.live)
      state.live.cursor?.remove()
    }
    endTextBlock()
  }
  state.live = null
  state.reasoningBody = null
  clearCompactionPending()
}

const showCompactionPending = () => {
  finishTurn()
  const turn = document.createElement('div')
  turn.className = 'turn system'
  const note = document.createElement('div')
  note.className = 'system-note'
  note.textContent = 'Shortening older history to stay inside the context window…'
  turn.append(note)
  transcript().append(turn)
  scrollToEnd(true)
  state.compactionNote = turn
}

const appendCompactionNotice = (data) => {
  finishTurn()
  const trigger = String(data?.trigger ?? '')
  let reason = 'Earlier messages were replaced with a summary to free space.'
  if (trigger === 'context_limit' || trigger === 'context_limit_and_cache_expiry') {
    reason =
      'The conversation reached the context limit, so earlier messages were replaced with a summary.'
  } else if (trigger === 'cache_expiry') {
    reason = 'After a pause, earlier messages were shortened to keep the next request smaller.'
  } else if (trigger === 'manual') {
    reason = 'Earlier messages were replaced with a summary.'
  }
  const before =
    typeof data?.preTokens === 'number' && data.preTokens > 0
      ? ` About ${formatTokens(data.preTokens)} tokens were in use before.`
      : ''

  const turn = document.createElement('div')
  turn.className = 'turn context-shortened'
  const card = document.createElement('div')
  card.className = 'context-card'
  const title = document.createElement('div')
  title.className = 'context-card-title'
  title.textContent = 'Older history shortened'
  const detail = document.createElement('div')
  detail.className = 'context-card-detail'
  detail.textContent = `${reason}${before}`
  card.append(title, detail)
  turn.append(card)
  transcript().append(turn)
  scrollToEnd(true)
}

/** Text inside a `<system>` user note, or null for a normal user message. */
const systemNoteText = (content) => {
  const text = partsText(content).trim()
  const match = /^<system>([\s\S]*?)<\/system>$/.exec(text)
  return match ? match[1].trim() : null
}

const addSystemNote = (text) => {
  const turn = document.createElement('div')
  turn.className = 'turn system'
  const note = document.createElement('div')
  note.className = 'system-note'
  note.textContent = text
  turn.append(note)
  transcript().append(turn)
  scrollToEnd(true)
}

const addInterruptedNotice = () => {
  const turn = document.createElement('div')
  turn.className = 'turn interrupted'

  const card = document.createElement('div')
  card.className = 'interrupted-card'

  const title = document.createElement('div')
  title.className = 'interrupted-title'
  title.textContent = 'Turn interrupted'

  const detail = document.createElement('div')
  detail.className = 'interrupted-detail'
  detail.textContent =
    'The app closed or restarted before this turn finished. The progress above was saved. Send a message, or continue from here.'

  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'continue-button'
  button.textContent = 'Continue'
  button.title = 'Put a continuation message in the box'
  button.onclick = () => {
    const box = el('prompt')
    if (!box.value.trim()) box.value = 'Continue from where you left off.'
    autosize()
    focusPrompt()
  }

  card.append(title, detail, button)
  turn.append(card)
  transcript().append(turn)
  scrollToEnd(true)
}

const branchFromPrompt = async (sourceThreadId, messageIndex, prompt, images) => {
  if (state.running) {
    notice('Stop the turn before branching.')
    return
  }
  try {
    const branch = await api.branchThread({
      threadId: sourceThreadId,
      messageIndex,
      includeMessage: false,
    })
    await refreshThreads()
    await openThread(branch.threadId)
    el('prompt').value = prompt
    state.pendingImages = (images ?? []).map((image, index) => ({
      id: `branch-${Date.now()}-${index}`,
      name: image.name || `Attached image ${index + 1}`,
      mediaType: image.mediaType || 'image/png',
      data: image.data,
      bytes: base64ByteLength(image.data),
    }))
    renderImagePreviews()
    autosize()
    focusPrompt()
    setStatus('Branched — edit the prompt or press Send')
    el('status').title = ''
  } catch (error) {
    notice(String(error?.message ?? error))
  }
}

const branchFromAnswer = async (sourceThreadId, messageIndex) => {
  if (state.running) {
    notice('Stop the turn before branching.')
    return
  }
  try {
    const branch = await api.branchThread({
      threadId: sourceThreadId,
      messageIndex,
      includeMessage: true,
    })
    await refreshThreads()
    await openThread(branch.threadId)
    setStatus('Branched — continue from here')
    el('status').title = ''
  } catch (error) {
    notice(String(error?.message ?? error))
  }
}

const renderSaved = (runState, interrupted = false) => {
  const sourceThreadId = state.threadId
  const messages = runState?.sessionState?.mainAgentState?.messageHistory ?? []
  const toolResults = new Map()
  for (const message of messages) {
    if (message?.role === 'tool' && typeof message.toolCallId === 'string') {
      toolResults.set(message.toolCallId, message)
    }
  }
  let drawn = 0
  let interruptionShown = false

  for (let index = 0; index < messages.length; index += 1) {
    const message = messages[index]

    if (message.role === 'user') {
      const system = systemNoteText(message.content)
      if (system !== null) {
        const isLast = index === messages.length - 1
        if (interrupted && isLast) {
          addInterruptedNotice()
          interruptionShown = true
        } else {
          addSystemNote(system)
        }
        drawn += 1
        continue
      }

      const fullText = partsText(message.content)
      const split = splitAttachedText(fullText)
      const text = split.text
      const images = partsImages(message.content)
      if (text.trim() || images.length || split.attachments.length) {
        addUserMessage(text, images, {
          attachments: split.attachments,
          onBranch: sourceThreadId
            ? () => branchFromPrompt(sourceThreadId, index, text, images)
            : undefined,
        })
        drawn += 1
      }
      continue
    }

    if (message.role !== 'assistant') continue

    const text = partsText(message.content)
    const hasToolCall =
      Array.isArray(message.content) &&
      message.content.some((part) => part?.type === 'tool-call')
    const next = messages[index + 1]
    const canBranch = !hasToolCall && (!next || next.role === 'user')
    if (text.trim()) {
      const live = ensureLive()
      appendText(text)
      paintText(live)
      const turn = live.turn
      finishTurn()
      drawn += 1
      if (canBranch && sourceThreadId) {
        addMessageAction(turn, 'Branch from this reply', () =>
          void branchFromAnswer(sourceThreadId, index),
        )
      }
    }

    if (!Array.isArray(message.content)) continue
    for (const part of message.content) {
      if (part?.type !== 'tool-call') continue
      let input = part.input ?? part.args ?? {}
      if (typeof input === 'string') {
        try {
          input = JSON.parse(input)
        } catch {
          input = { input }
        }
      }
      const toolName = part.toolName ?? part.name ?? 'tool'
      const result = toolResults.get(part.toolCallId)
      if (toolName === 'write_todos') {
        upsertTodoPanel(input)
        finishTurn()
        drawn += 1
        continue
      }
      if (toolName === 'suggest_followups') {
        addFollowupChips(input)
        finishTurn()
        drawn += 1
        continue
      }
      if (toolName === 'ask_user') {
        renderAskUserStatic(input, result?.content)
        finishTurn()
        drawn += 1
        continue
      }
      const card = addToolCard(toolName, input)
      if (result) applyToolResult(card, toolName, result.content)
      finishTurn()
      drawn += 1
    }
  }

  if (interrupted && !interruptionShown) {
    addInterruptedNotice()
    interruptionShown = true
    drawn += 1
  }

  if (drawn === 0) {
    const output = runState?.output
    if (output?.type === 'lastMessage' || output?.type === 'text') {
      const value = output.value ?? output.message ?? ''
      if (value) {
        ensureLive()
        appendText(String(value))
        if (state.live) paintText(state.live)
        finishTurn()
      }
    } else if (output?.type === 'error') {
      notice(output.message ?? 'The last turn ended with an error.')
    }
  }
}

/* ------------------------------------------------------------ empty state */

const renderEmptyState = () => {
  const empty = document.createElement('div')
  empty.className = 'empty'

  const title = document.createElement('h1')
  title.textContent = 'What should we build?'

  const hint = document.createElement('p')
  hint.textContent = state.cwd
    ? 'Describe a change, paste an error, or ask how something works.'
    : 'Choose a folder first, then describe a change, paste an error, or ask how something works.'

  const grid = document.createElement('div')
  grid.className = 'suggestions'
  const prompts = [
    'Explain this codebase and where to start.',
    'Find and fix the failing tests.',
    'Add a feature, with tests and a commit.',
    'Review my last change for bugs.',
  ]
  for (const text of prompts) {
    const button = document.createElement('button')
    button.className = 'suggestion'
    button.textContent = text
    button.onclick = () => {
      el('prompt').value = text
      autosize()
      focusPrompt()
    }
    grid.append(button)
  }

  empty.append(title, hint, grid)
  transcript().append(empty)
  setStatus('Ready')
}

const startThread = () => {
  if (stopTurnFirst('starting a new conversation')) return false
  resetThreadSearchState()
  state.threadId = null
  state.live = null
  state.todoPanel = null
  state.askCards = new Map()
  state.checkpoints = []
  resetUsage()
  hideComposerMenus()
  transcript().innerHTML = ''
  renderThreads()
  renderCheckpoints()
  renderEmptyState()
  return true
}

const openThread = async (threadId) => {
  if (stopTurnFirst('opening another conversation')) return false
  resetThreadSearchState()
  let loaded
  try {
    loaded = await api.loadThread({ threadId })
  } catch (error) {
    notice(String(error?.message ?? error))
    return false
  }
  if (state.running) {
    notice('Stop the turn before opening another conversation.')
    return false
  }
  const saved =
    loaded && typeof loaded === 'object' && 'runState' in loaded
      ? loaded.runState
      : loaded
  const interrupted = loaded?.interrupted === true
  const folder =
    typeof loaded?.cwd === 'string' && loaded.cwd.trim()
      ? loaded.cwd.trim()
      : (state.threads.find((entry) => entry.id === threadId)?.cwd ?? '')
  state.threadId = threadId
  if (folder) await applyFolder(folder)
  state.live = null
  state.todoPanel = null
  state.askCards = new Map()
  state.checkpoints = []
  resetUsage()
  state.contextTokens =
    typeof loaded?.contextTokens === 'number' && loaded.contextTokens > 0
      ? loaded.contextTokens
      : null
  paintContext()
  transcript().innerHTML = ''
  await refreshCheckpoints()
  renderSaved(saved, interrupted)
  renderThreads()
  if (!transcript().childElementCount) {
    if (saved) renderEmptyState()
    else startThread()
  } else {
    setStatus('Ready')
  }
  return true
}

/* ------------------------------------------------------------------ send */

const openSettings = () => el('settings').showModal()

const savePromptHistory = (text) => {
  const entry = String(text ?? '').trim()
  if (!entry) return
  const history = state.promptHistory
  if (history[history.length - 1] !== entry) history.push(entry)
  if (history.length > 100) history.splice(0, history.length - 100)
  try {
    localStorage.setItem('turbocode.promptHistory', JSON.stringify(history))
  } catch {
    // History is a convenience; storage failures must not block sending.
  }
  resetPromptHistoryNav()
}

const resetPromptHistoryNav = () => {
  state.historyIndex = -1
  state.historyDraft = ''
}

const moveCaretEnd = (box) => {
  if (typeof box?.setSelectionRange === 'function') {
    try {
      box.setSelectionRange(box.value.length, box.value.length)
    } catch {
      // Ignore a box that cannot select text.
    }
  }
}

const recallPromptHistory = (direction) => {
  const box = el('prompt')
  const history = state.promptHistory
  if (direction === 'up') {
    if (!history.length) return false
    if (state.historyIndex === -1) {
      state.historyDraft = box.value
      state.historyIndex = history.length - 1
    } else if (state.historyIndex > 0) {
      state.historyIndex -= 1
    }
    box.value = history[state.historyIndex] ?? ''
    autosize()
    moveCaretEnd(box)
    return true
  }
  if (state.historyIndex === -1) return false
  if (state.historyIndex < history.length - 1) {
    state.historyIndex += 1
    box.value = history[state.historyIndex] ?? ''
  } else {
    state.historyIndex = -1
    box.value = state.historyDraft
  }
  autosize()
  moveCaretEnd(box)
  return true
}

const renderQueue = () => {
  const panel = el('queue-panel')
  if (!panel) return
  panel.innerHTML = ''
  panel.hidden = state.queue.length === 0
  if (!state.queue.length) return
  const head = document.createElement('div')
  head.className = 'queue-head'
  head.textContent = `Queued (${state.queue.length})`
  panel.append(head)
  for (const item of state.queue) {
    const row = document.createElement('div')
    row.className = 'queue-item'
    const text = document.createElement('span')
    text.className = 'queue-text'
    const parts = []
    if (item.typed) parts.push(item.typed)
    if (item.images?.length) {
      parts.push(`${item.images.length} image${item.images.length === 1 ? '' : 's'}`)
    }
    if (item.texts?.length) {
      parts.push(`${item.texts.length} pasted text${item.texts.length === 1 ? '' : 's'}`)
    }
    text.textContent = parts.join(' · ') || 'Empty message'
    text.title = text.textContent
    const edit = document.createElement('button')
    edit.type = 'button'
    edit.className = 'queue-edit'
    edit.textContent = 'Edit'
    edit.title = 'Move this queued message back into the composer'
    edit.onclick = () => editQueued(item.id)
    const remove = document.createElement('button')
    remove.type = 'button'
    remove.className = 'queue-remove'
    remove.textContent = 'Remove'
    remove.title = 'Remove this queued message'
    remove.onclick = () => removeQueued(item.id)
    row.append(text, edit, remove)
    panel.append(row)
  }
}

const queueStatus = () => {
  if (state.running) {
    setStatus(state.queue.length ? `Queued (${state.queue.length})` : 'Working…')
  } else if (!state.queue.length) {
    setStatus('Ready')
  }
}

const editQueued = (id) => {
  const index = state.queue.findIndex((item) => item.id === id)
  if (index < 0) return
  const [item] = state.queue.splice(index, 1)
  renderQueue()
  el('prompt').value = item.typed || ''
  state.pendingImages = [...item.images, ...state.pendingImages]
  state.pendingTexts = [...item.texts, ...state.pendingTexts]
  renderImagePreviews()
  renderTextPreviews()
  autosize()
  resetPromptHistoryNav()
  focusPrompt()
  queueStatus()
}

const removeQueued = (id) => {
  state.queue = state.queue.filter((item) => item.id !== id)
  renderQueue()
  queueStatus()
}

const drainQueue = () => {
  if (state.running || !state.queue.length) return
  const next = state.queue.shift()
  renderQueue()
  void startTurn({
    typed: next.typed,
    images: next.images,
    texts: next.texts,
    clearDraft: false,
  })
}

const startTurn = async ({ typed = '', images = [], texts = [], clearDraft = true }) => {
  const cleanTyped = String(typed ?? '').trim()
  const pending = [...images]
  const pendingTexts = [...texts]
  if (!cleanTyped && !pending.length && !pendingTexts.length) return false

  if (!state.cwd) {
    notice('Choose a folder to work in first.')
    return false
  }

  const connectionId = el('connection-select').value
  if (!connectionId) {
    openSettings()
    notice('Add a provider connection first.')
    return false
  }

  const fallback = pendingTexts.length
    ? pending.length
      ? 'See attached text and images'
      : 'See attached text'
    : 'See attached image(s)'
  const displayPrompt = cleanTyped || fallback
  const prompt = pendingTexts.length
    ? composePromptWithAttachments(displayPrompt, pendingTexts)
    : displayPrompt

  state.retrying = false
  el('status').title = ''
  el('status').classList.remove('retrying')
  clearRetryActions()
  closeAllAskCards()
  hideComposerMenus()
  if (transcript().querySelector('.empty')) transcript().innerHTML = ''
  // The interrupted notice is history once the user sends the next turn.
  for (const button of transcript().querySelectorAll('.interrupted .continue-button')) {
    button.remove()
  }
  addUserMessage(displayPrompt, pending, { attachments: pendingTexts })
  savePromptHistory(cleanTyped)
  if (clearDraft) {
    el('prompt').value = ''
    state.pendingImages = []
    state.pendingTexts = []
    renderImagePreviews()
    renderTextPreviews()
    autosize()
    resetPromptHistoryNav()
  }

  state.live = null
  state.reasoningBody = null
  state.sawDelta = false
  state.turnThreadId = state.threadId ?? null
  setRunning(true)
  setStatus('Starting…')

  try {
    const result = await api.runTurn({
      threadId: state.threadId ?? undefined,
      prompt,
      images: pending.length
        ? pending.map((image) => ({
            data: image.data,
            mediaType: image.mediaType,
            name: image.name,
          }))
        : undefined,
      connectionId,
      cwd: state.cwd,
      reasoningEffort: el('effort-select').value || undefined,
    })
    state.threadId = result.threadId
    if (typeof result.contextTokens === 'number' && result.contextTokens > 0) {
      state.contextTokens = result.contextTokens
      paintContext()
    }
    finishTurn()
    setRunning(false)
    setStatus('Ready')
    await refreshCheckpoints()
    await refreshThreads()
    if (result?.output?.type !== 'error') drainQueue()
    return result?.output?.type !== 'error'
  } catch (error) {
    notice(String(error?.message ?? error))
    if (clearDraft) {
      if (!el('prompt').value.trim() && cleanTyped) {
        el('prompt').value = cleanTyped
        autosize()
      }
      if (!state.pendingImages.length && pending.length) {
        state.pendingImages = pending
        renderImagePreviews()
      }
      if (!state.pendingTexts.length && pendingTexts.length) {
        state.pendingTexts = pendingTexts
        renderTextPreviews()
      }
    }
    setRunning(false)
    setStatus('Ready')
    return false
  }
}

const queueMessage = ({ typed = '', images = [], texts = [] }) => {
  state.queue.push({
    id: `queue-${++queueSequence}`,
    typed,
    images: [...images],
    texts: [...texts],
  })
  renderQueue()
}

const sendSuggestion = async (prompt) => {
  const text = String(prompt ?? '').trim()
  if (!text) return
  if (state.running) {
    queueMessage({ typed: text, images: [], texts: [] })
    setStatus(`Queued (${state.queue.length})`)
    return
  }
  await startTurn({ typed: text, images: [], texts: [], clearDraft: false })
}

const sendPrompt = async (event) => {
  event.preventDefault()
  const typed = el('prompt').value.trim()
  const pending = [...state.pendingImages]
  const pendingTexts = [...state.pendingTexts]
  if (!typed && !pending.length && !pendingTexts.length) return

  const exact = /^\/([a-zA-Z-]+)$/.exec(typed)
  if (
    exact &&
    !pending.length &&
    !pendingTexts.length &&
    SLASH_COMMANDS.some((command) => command.name === exact[1].toLowerCase())
  ) {
    const name = exact[1].toLowerCase()
    el('prompt').value = ''
    hideComposerMenus()
    resetPromptHistoryNav()
    autosize()
    executeSlashCommand(name)
    return
  }

  if (state.running) {
    queueMessage({ typed, images: pending, texts: pendingTexts })
    el('prompt').value = ''
    state.pendingImages = []
    state.pendingTexts = []
    renderImagePreviews()
    renderTextPreviews()
    autosize()
    resetPromptHistoryNav()
    hideComposerMenus()
    setStatus(`Queued (${state.queue.length})`)
    return
  }

  await startTurn({ typed, images: pending, texts: pendingTexts, clearDraft: true })
}

/* ---------------------------------------------------------------- events */

const handleHarnessEvent = (event) => {
  switch (event.type) {
    case 'tool_call': {
      clearRetrying()
      if (event.toolName === 'write_todos') {
        upsertTodoPanel(event.input)
        break
      }
      if (event.toolName === 'suggest_followups') {
        addFollowupChips(event.input)
        break
      }
      if (event.toolName === 'ask_user') {
        // The interactive form arrives in the ask-user event with a request id.
        break
      }
      const card = addToolCard(event.toolName, event.input)
      if (state.live) state.live.tools.set(event.toolCallId, card)
      break
    }
    case 'tool_result': {
      if (
        event.toolName === 'write_todos' ||
        event.toolName === 'suggest_followups' ||
        event.toolName === 'ask_user'
      ) {
        break
      }
      const card = state.live?.tools.get(event.toolCallId)
      if (!card) break
      applyToolResult(card, event.toolName, event.output)
      break
    }
    case 'text':
      clearRetrying()
      if (!state.sawDelta && event.text) {
        appendText(event.text)
        if (state.live) paintText(state.live)
      }
      break
    case 'error':
      if (!event.source) {
        notice(event.message)
      } else {
        state.retrying = true
        setStatus('Retrying…')
        el('status').title = event.message || ''
      }
      break
    case 'subagent_start': {
      clearRetrying()
      const block = ensureSubagentBlock(
        event.agentId,
        event.agentType,
        event.displayName,
        event.name,
      )
      block.status.textContent = 'running'
      setStatus(event.displayName ? `${event.displayName}…` : 'Working…')
      break
    }
    case 'subagent_finish': {
      const block = ensureSubagentBlock(
        event.agentId,
        event.agentType,
        event.displayName,
        event.name,
      )
      const status = event.status ?? 'completed'
      block.status.textContent = status
      block.details.classList.toggle('failed', status === 'failed')
      if (event.detail) block.details.title = event.detail
      if (state.running) setStatus('Working…')
      break
    }
    default:
      break
  }
}

api.onEvent((event) => {
  switch (event.type) {
    case 'turn-start':
      state.threadId = event.threadId
      state.turnThreadId = event.threadId
      state.retrying = false
      el('status').title = ''
      setStatus('Working…')
      break
    case 'text-delta':
      clearRetrying()
      state.sawDelta = true
      appendText(event.text)
      break
    case 'subagent-text-delta': {
      clearRetrying()
      const block = ensureSubagentBlock(event.agentId, event.agentType)
      block.text += event.text
      block.body.textContent = block.text
      scrollToEnd()
      setStatus(`${block.name || event.agentType}…`)
      break
    }
    case 'ask-user':
      renderAskUserForm(event)
      break
    case 'ask-user-closed': {
      const record = state.askCards.get(event.requestId)
      if (record) {
        if (!record.answering && !record.settled) closeAskCard(record)
        state.askCards.delete(event.requestId)
      }
      break
    }
    case 'reasoning-delta': {
      clearRetrying()
      if (!state.reasoningBody) state.reasoningBody = addReasoning()
      state.reasoningBody.textContent += event.text
      break
    }
    case 'tool-input-delta':
      clearRetrying()
      break
    case 'retry':
      state.retrying = true
      setStatus(`Retrying (${event.attempt}/${event.maxAttempts})…`)
      el('status').title = event.message || 'The provider did not answer. Retrying automatically.'
      break
    case 'usage':
      if (event.usage && typeof event.usage === 'object') {
        const usage = event.usage
        const input = typeof usage.inputTokens === 'number' ? usage.inputTokens : 0
        const output = typeof usage.outputTokens === 'number' ? usage.outputTokens : 0
        const total =
          typeof usage.totalTokens === 'number' ? usage.totalTokens : input + output
        if (total) {
          state.usage.input += input
          state.usage.output += output
          state.usage.total += total
          paintUsage()
          if (usage.isRoot !== false) {
            const contextUsed = input + output || total
            if (contextUsed > 0) {
              state.contextTokens = contextUsed
              paintContext()
            }
          }
        }
      }
      break
    case 'compaction-start':
      setStatus('Compacting…')
      showCompactionPending()
      break
    case 'compaction':
      clearCompactionPending()
      appendCompactionNotice(event.data)
      break
    case 'compaction-end':
      clearCompactionPending()
      setStatus(state.running ? 'Working…' : 'Ready')
      break
    case 'turn-error':
      state.retrying = false
      el('status').title = ''
      closeAllAskCards()
      notice(event.message, { canRetry: event.canRetry === true })
      finishTurn()
      setRunning(false)
      setStatus('Stopped')
      break
    case 'checkpoint':
      void refreshCheckpoints()
      break
    case 'files-changed':
      if (
        !el('explorer').hidden &&
        event.cwd &&
        state.cwd &&
        samePath(event.cwd, state.cwd)
      ) {
        void refreshFiles()
      }
      break
    case 'turn-end':
      state.retrying = false
      el('status').title = ''
      closeAllAskCards()
      finishTurn()
      setRunning(false)
      setStatus('Ready')
      // The turn may have created or edited files.
      if (!el('explorer').hidden) void refreshFiles()
      void refreshCheckpoints()
      break
    case 'terminal-output':
      appendTerminal(event.chunk)
      break
    case 'terminal-exit':
      setTerminalRunning(false)
      appendTerminal(`[exit ${event.exitCode ?? '?'}]\n`)
      break
    case 'event':
      handleHarnessEvent(event.event)
      break
    default:
      break
  }
})

/* ---------------------------------------------------------------- terminal */

const terminal = { id: 'main', buffer: '', history: [], index: 0, running: false }

const paintTerminal = () => {
  const node = el('terminal-output')
  node.textContent = terminal.buffer
  node.scrollTop = node.scrollHeight
}

const appendTerminal = (text) => {
  terminal.buffer += text
  if (terminal.buffer.length > 200_000) {
    terminal.buffer = terminal.buffer.slice(-200_000)
  }
  paintTerminal()
}

const setTerminalRunning = (running) => {
  terminal.running = running
  el('terminal-status').textContent = running ? 'running…' : ''
}

const toggleTerminal = async (force) => {
  const panel = el('terminal')
  const open = typeof force === 'boolean' ? force : panel.hidden
  panel.hidden = !open
  el('toggle-terminal').classList.toggle('active', open)
  if (open) el('terminal-input').focus()
}

const submitTerminal = async (event) => {
  event.preventDefault()
  const input = el('terminal-input')
  const command = input.value.trim()
  if (!command) return

  if (!state.cwd) {
    appendTerminal('Choose a folder before running a command.\n')
    return
  }
  if (terminal.running) {
    appendTerminal('A command is still running.\n')
    return
  }

  input.value = ''
  terminal.history.push(command)
  terminal.index = terminal.history.length
  appendTerminal(`$ ${command}\n`)
  setTerminalRunning(true)

  try {
    await api.runCommand({ id: terminal.id, cwd: state.cwd, command })
  } catch (error) {
    setTerminalRunning(false)
    appendTerminal(`${String(error?.message ?? error)}\n`)
  }
}

/* ---------------------------------------------------------------- explorer */

let explorerFiles = []

const openInSystemEditor = async () => {
  if (!state.cwd || !state.viewerPath) return
  const path = state.viewerPath
  try {
    await api.openFileExternal({ cwd: state.cwd, path })
    setStatus(`Opened ${path} in the system editor`)
    el('status').title = ''
  } catch (error) {
    notice(String(error?.message ?? error))
  }
}

const openFile = async (relative) => {
  if (!state.cwd) return
  try {
    const file = await api.readFile({ cwd: state.cwd, path: relative })
    state.viewerPath = relative
    el('viewer-title').textContent = relative
    el('viewer-body').textContent = file.text
    const note = el('viewer-note')
    note.hidden = !file.truncated
    note.textContent = file.truncated ? 'Showing the first 512 KB of this file.' : ''
    el('viewer').showModal()
  } catch (error) {
    notice(String(error?.message ?? error))
  }
}

const renderFiles = () => {
  const list = el('file-list')
  list.innerHTML = ''

  if (!state.cwd) {
    const empty = document.createElement('li')
    empty.className = 'notice'
    empty.textContent = 'Choose a folder to see its files.'
    list.append(empty)
    return
  }

  if (!explorerFiles.length) {
    const empty = document.createElement('li')
    empty.className = 'notice'
    empty.textContent = 'Nothing to show in this folder.'
    list.append(empty)
    return
  }

  for (const entry of explorerFiles) {
    const item = document.createElement('li')
    item.className = entry.type === 'dir' ? 'file-row dir' : 'file-row'
    item.style.paddingLeft = `${10 + entry.depth * 12}px`
    const name = entry.path.split('/').pop()
    item.textContent = entry.type === 'dir' ? `▸ ${name}` : name
    item.title = entry.path
    if (entry.type === 'file') {
      const openEntry = () => void openFile(entry.path)
      item.onclick = openEntry
      makeKeyboardButton(item, openEntry)
    }
    list.append(item)
  }
}

const refreshFiles = async () => {
  if (!state.cwd) {
    explorerFiles = []
    renderFiles()
    return
  }
  try {
    explorerFiles = await api.listFiles({ cwd: state.cwd })
  } catch (error) {
    explorerFiles = []
    notice(String(error?.message ?? error))
  }
  el('explorer-title').textContent = el('project-name').textContent
  renderFiles()
}

const toggleExplorer = async (force) => {
  const panel = el('explorer')
  const open = typeof force === 'boolean' ? force : panel.hidden
  panel.hidden = !open
  document.querySelector('.app').classList.toggle('exploring', open)
  el('toggle-files').classList.toggle('active', open)
  if (open) {
    await api.watchFiles?.({ cwd: state.cwd || null }).catch(() => {})
    await refreshFiles()
  } else {
    await api.watchFiles?.({ cwd: null }).catch(() => {})
  }
}

/* ------------------------------------------------------- composer menus */

let projectFilesLoading = false

const hideSlashMenu = () => {
  state.slashOpen = false
  state.slashItems = []
  state.slashIndex = 0
  const list = el('slash-menu')
  if (list) {
    list.innerHTML = ''
    list.hidden = true
  }
}

const hideFileMenu = () => {
  state.fileOpen = false
  state.fileItems = []
  state.fileIndex = 0
  state.fileMatch = null
  const list = el('file-menu')
  if (list) {
    list.innerHTML = ''
    list.hidden = true
  }
}

const hideComposerMenus = () => {
  hideSlashMenu()
  hideFileMenu()
}

const renderSlashMenu = () => {
  const list = el('slash-menu')
  if (!list) return
  list.innerHTML = ''
  if (!state.slashOpen || !state.slashItems.length) {
    list.hidden = true
    return
  }
  list.hidden = false
  state.slashItems.forEach((command, index) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = `composer-menu-item${index === state.slashIndex ? ' active' : ''}`
    button.setAttribute('role', 'option')
    const name = document.createElement('span')
    name.className = 'composer-menu-command'
    name.textContent = `/${command.name}`
    const description = document.createElement('span')
    description.className = 'composer-menu-desc'
    description.textContent = command.description
    button.append(name, description)
    button.onclick = () => selectSlashCommand(command)
    list.append(button)
  })
}

const updateSlashMenu = () => {
  const value = el('prompt').value
  const match = /^\/([a-zA-Z-]*)$/.exec(value)
  if (!match) {
    hideSlashMenu()
    return
  }
  const query = match[1].toLowerCase()
  const items = SLASH_COMMANDS.filter((command) =>
    command.name.startsWith(query),
  )
  state.slashItems = items
  state.slashIndex = 0
  state.slashOpen = items.length > 0
  renderSlashMenu()
}

const selectSlashCommand = (command) => {
  el('prompt').value = ''
  hideComposerMenus()
  resetPromptHistoryNav()
  autosize()
  executeSlashCommand(command.name)
}

const fileTriggerAt = (value, caret) => {
  const before = value.slice(0, caret)
  const match = /(^|\s)@([^\s@]*)$/.exec(before)
  if (!match) return null
  return {
    query: match[2],
    start: before.length - match[2].length - 1,
    end: caret,
  }
}

const loadProjectFiles = async (cwd) => {
  projectFilesLoading = true
  let entries = []
  try {
    const result = await api.listFiles({ cwd })
    if (Array.isArray(result)) entries = result
  } catch {
    entries = []
  }
  if (state.cwd !== cwd) {
    projectFilesLoading = false
    return
  }
  projectFilesLoading = false
  state.projectFiles = { cwd, entries }
  if (state.fileMatch) updateFileMenu()
}

const renderFileMenu = () => {
  const list = el('file-menu')
  if (!list) return
  list.innerHTML = ''
  if (!state.fileOpen) {
    list.hidden = true
    return
  }
  list.hidden = false
  if (!state.fileItems.length) {
    const note = document.createElement('div')
    note.className = 'composer-menu-note'
    note.textContent = projectFilesLoading
      ? 'Loading project files…'
      : 'No project files match.'
    list.append(note)
    return
  }
  state.fileItems.forEach((path, index) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = `composer-menu-item file-item${index === state.fileIndex ? ' active' : ''}`
    button.setAttribute('role', 'option')
    button.textContent = path
    button.title = path
    button.onclick = () => selectFileSuggestion(path)
    list.append(button)
  })
}

function updateFileMenu() {
  const box = el('prompt')
  if (!box) return
  const value = box.value
  const caret =
    typeof box.selectionStart === 'number' ? box.selectionStart : value.length
  const trigger = fileTriggerAt(value, caret)
  if (!trigger || !state.cwd) {
    hideFileMenu()
    return
  }
  state.fileMatch = trigger
  if (!state.projectFiles || state.projectFiles.cwd !== state.cwd) {
    void loadProjectFiles(state.cwd)
  }
  const entries =
    state.projectFiles?.cwd === state.cwd ? state.projectFiles.entries : []
  const query = trigger.query.toLowerCase()
  const items = entries
    .filter((entry) => entry && entry.type === 'file' && typeof entry.path === 'string')
    .map((entry) => entry.path)
    .filter((path) => !query || path.toLowerCase().includes(query))
    .sort((a, b) => a.length - b.length || a.localeCompare(b))
    .slice(0, 30)
  state.fileItems = items
  state.fileIndex = Math.min(state.fileIndex, Math.max(0, items.length - 1))
  state.fileOpen = true
  renderFileMenu()
}

const selectFileSuggestion = (path) => {
  const box = el('prompt')
  const match = state.fileMatch
  const value = box.value
  if (match) {
    const inserted = `@${path} `
    box.value = `${value.slice(0, match.start)}${inserted}${value.slice(match.end)}`
    const caret = match.start + inserted.length
    if (typeof box.setSelectionRange === 'function') {
      try {
        box.setSelectionRange(caret, caret)
      } catch {
        // Selection is cosmetic here.
      }
    }
  }
  hideFileMenu()
  autosize()
  resetPromptHistoryNav()
  focusPrompt()
}

/* ------------------------------------------------------------------ wire */

const refreshConnections = async () => {
  state.connections = await api.listConnections()
  renderConnections()
}

const refreshThreads = async () => {
  state.threads = await api.listThreads()
  if (state.searchQuery.trim()) await runThreadSearch(state.searchQuery)
  else renderThreads()
}

const renderProject = () => {
  const name = state.cwd ? state.cwd.split(/[\/]/).filter(Boolean).pop() : ''
  el('project-name').textContent = name || 'Choose a folder'
  el('project-chip').title = state.cwd || 'Choose the folder to work in'
}

const applyFolder = async (folder) => {
  const next = String(folder ?? '').trim()
  if (!next) return false
  const previous = state.cwd
  state.cwd = next
  try {
    localStorage.setItem('turbocode.cwd', next)
  } catch {
    // Remembering the folder is a convenience; a storage failure must not block it.
  }
  state.projectFiles = null
  hideComposerMenus()
  renderProject()
  if (!el('explorer').hidden) {
    if (!samePath(previous, next)) {
      await api.watchFiles?.({ cwd: next }).catch(() => {})
    }
    await refreshFiles()
  }
  return true
}

el('composer').addEventListener('submit', (event) => {
  void sendPrompt(event)
})

el('prompt').addEventListener('input', () => {
  autosize()
  resetPromptHistoryNav()
  updateSlashMenu()
  if (state.slashOpen) hideFileMenu()
  else updateFileMenu()
})

el('prompt').addEventListener('keydown', (event) => {
  if (state.slashOpen && state.slashItems.length) {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      state.slashIndex = (state.slashIndex + 1) % state.slashItems.length
      renderSlashMenu()
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      state.slashIndex =
        (state.slashIndex - 1 + state.slashItems.length) % state.slashItems.length
      renderSlashMenu()
      return
    }
    if ((event.key === 'Enter' && !event.shiftKey) || event.key === 'Tab') {
      event.preventDefault()
      selectSlashCommand(state.slashItems[state.slashIndex])
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation?.()
      hideSlashMenu()
      return
    }
  }

  if (state.fileOpen && state.fileItems.length) {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      state.fileIndex = (state.fileIndex + 1) % state.fileItems.length
      renderFileMenu()
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      state.fileIndex =
        (state.fileIndex - 1 + state.fileItems.length) % state.fileItems.length
      renderFileMenu()
      return
    }
    if (event.key === 'Enter' || event.key === 'Tab') {
      event.preventDefault()
      selectFileSuggestion(state.fileItems[state.fileIndex])
      return
    }
  }
  if (state.fileOpen && event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation?.()
    hideFileMenu()
    return
  }

  if (
    event.key === 'ArrowUp' &&
    !event.shiftKey &&
    !state.slashOpen &&
    !(state.fileOpen && state.fileItems.length)
  ) {
    if (recallPromptHistory('up')) {
      event.preventDefault()
      return
    }
  }
  if (
    event.key === 'ArrowDown' &&
    !event.shiftKey &&
    !state.slashOpen &&
    !(state.fileOpen && state.fileItems.length)
  ) {
    if (recallPromptHistory('down')) {
      event.preventDefault()
      return
    }
  }

  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault()
    el('composer').requestSubmit()
  }
})

el('prompt').addEventListener('paste', (event) => {
  const files = imagesFromClipboard(event.clipboardData)
  if (files.length) {
    event.preventDefault()
    return addImageFiles(files)
  }
  const text =
    typeof event.clipboardData?.getData === 'function'
      ? event.clipboardData.getData('text/plain')
      : ''
  if (
    typeof text === 'string' &&
    (text.length >= PASTED_TEXT_THRESHOLD ||
      (text.length >= 300 && text.split(/\r?\n/).length >= 12))
  ) {
    event.preventDefault()
    addTextAttachment(text)
    focusPrompt()
  }
})

el('attach-image').onclick = () => {
  el('image-picker').click()
}

el('image-picker').addEventListener('change', () => {
  const files = imagesFromPicker(el('image-picker'))
  if (!files.length) return
  return addImageFiles(files)
})

document.addEventListener('dragenter', (event) => {
  if (!dragHasFiles(event)) return
  event.preventDefault()
  dragDepth += 1
  setDropOverlay(true)
})

document.addEventListener('dragover', (event) => {
  if (!dragHasFiles(event)) return
  event.preventDefault()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
  setDropOverlay(true)
})

document.addEventListener('dragleave', (event) => {
  if (!dragHasFiles(event) && !dragDepth) return
  dragDepth = Math.max(0, dragDepth - 1)
  if (!dragDepth) setDropOverlay(false)
})

document.addEventListener('drop', (event) => {
  const data = event.dataTransfer
  const files =
    data?.files && typeof data.files.length === 'number' ? Array.from(data.files) : []
  if (!dragHasFiles(event) && !files.length) return
  event.preventDefault()
  dragDepth = 0
  setDropOverlay(false)
  const images = files.filter((file) => imageMediaTypeFor(file))
  if (files.length && !images.length) {
    notice('Only PNG, JPEG, GIF and WebP images can be attached.')
    return
  }
  if (images.length) return addImageFiles(images)
})

el('thread-search-form').addEventListener('submit', (event) => {
  event.preventDefault()
  void runThreadSearch(el('thread-search').value)
})

el('thread-search').addEventListener('input', () => {
  if (state.searchTimer) {
    clearTimeout(state.searchTimer)
    state.searchTimer = null
  }
  const query = el('thread-search').value
  state.searchQuery = query
  state.searchResults = []
  state.searchError = ''
  state.searching = Boolean(query.trim())
  state.searchSeq += 1
  el('clear-thread-search').hidden = !query.trim()
  renderThreads()
  if (!query.trim()) return
  state.searchTimer = setTimeout(() => {
    state.searchTimer = null
    void runThreadSearch(el('thread-search').value)
  }, 180)
})

el('clear-thread-search').onclick = () => clearThreadSearch(true)

el('new-thread').onclick = () => {
  if (startThread()) focusPrompt()
}

el('stop').onclick = async () => {
  const target = state.turnThreadId ?? state.threadId
  if (target) await api.abort(target)
}

el('copy-thread').onclick = () => void copyThreadById(state.threadId)

el('open-settings').onclick = openSettings

const runWindowControl = (action) => {
  try {
    const result = action()
    if (result && typeof result.catch === 'function') result.catch(() => {})
  } catch {
    // A window control must not break the interface.
  }
}

el('window-minimize').onclick = () => runWindowControl(() => api.minimizeWindow?.())

el('window-maximize').onclick = () => {
  runWindowControl(async () => {
    const maximized = await api.toggleMaximizeWindow?.()
    const button = el('window-maximize')
    button.title = maximized ? 'Restore' : 'Maximize'
    button.setAttribute('aria-label', maximized ? 'Restore' : 'Maximize')
  })
}

el('window-close').onclick = () => runWindowControl(() => api.closeWindow?.())

el('toggle-terminal').onclick = () => void toggleTerminal()

el('close-terminal').onclick = () => void toggleTerminal(false)

el('clear-terminal').onclick = () => {
  terminal.buffer = ''
  paintTerminal()
}

el('terminal-form').addEventListener('submit', submitTerminal)

el('terminal-input').addEventListener('keydown', (event) => {
  if (event.key === 'ArrowUp' && terminal.history.length) {
    event.preventDefault()
    terminal.index = Math.max(0, terminal.index - 1)
    el('terminal-input').value = terminal.history[terminal.index] ?? ''
    return
  }
  if (event.key === 'ArrowDown' && terminal.history.length) {
    event.preventDefault()
    terminal.index = Math.min(terminal.history.length, terminal.index + 1)
    el('terminal-input').value = terminal.history[terminal.index] ?? ''
    return
  }
  if (event.ctrlKey && event.key.toLowerCase() === 'c' && terminal.running) {
    event.preventDefault()
    void api.killCommand(terminal.id)
  }
})

el('toggle-files').onclick = () => void toggleExplorer()

el('close-files').onclick = () => void toggleExplorer(false)

el('refresh-files').onclick = () => void refreshFiles()

el('open-external').onclick = () => void openInSystemEditor()

el('close-viewer').onclick = () => el('viewer').close()

el('viewer').addEventListener('click', (event) => {
  if (event.target === el('viewer')) el('viewer').close()
})

el('close-settings').onclick = () => el('settings').close()

el('settings').addEventListener('click', (event) => {
  if (event.target === el('settings')) el('settings').close()
})

el('action-close').onclick = () => closeActionDialog()

el('action-cancel').onclick = () => closeActionDialog()

el('action-confirm').onclick = () => submitActionDialog()

el('action-dialog').addEventListener('click', (event) => {
  if (event.target === el('action-dialog')) closeActionDialog()
})

el('action-dialog').addEventListener('cancel', (event) => {
  if (actionPending?.busy) event.preventDefault()
})

el('action-dialog').addEventListener('close', () => resetActionDialog())

el('action-input').addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return
  event.preventDefault()
  void submitActionDialog()
})

el('project-chip').onclick = async () => {
  if (stopTurnFirst('changing the folder')) return
  const selected = await api.chooseDirectory()
  if (!selected) return
  if (stopTurnFirst('changing the folder')) return
  const wasEmpty = Boolean(transcript().querySelector('.empty'))
  await applyFolder(selected)
  if (wasEmpty) startThread()
}

document.addEventListener('keydown', (event) => {
  // Keep shortcuts behind the modal action dialog; Escape closes that dialog.
  if (el('action-dialog')?.open) return
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'n') {
    event.preventDefault()
    if (startThread()) focusPrompt()
  }
  if (event.key === 'Escape' && (state.slashOpen || state.fileOpen)) {
    hideComposerMenus()
    return
  }
  if (event.key === 'Escape' && state.running) el('stop').click()
})

if (typeof window.addEventListener === 'function') {
  window.addEventListener('focus', () => {
    if (!el('explorer').hidden && state.cwd) void refreshFiles()
  })
}

el('connection-form').addEventListener('submit', async (event) => {
  event.preventDefault()
  const errorLine = el('connection-error')
  errorLine.hidden = true

  const provider = el('field-provider').value
  const baseUrl = el('field-base-url').value.trim()
  const name = el('field-name').value.trim() || 'My provider'
  const model = el('field-model').value.trim()
  const typedKey = el('field-key').value.trim()
  // Local OpenAI-compatible servers often need no key; reuse the placeholder
  // that scanned local models use so the saved connection still has a secret.
  const apiKey =
    typedKey || (provider === 'openai-compatible' && !state.editing ? 'local' : '')
  const contextWindow = Number(el('field-context').value) || undefined
  const maxOutputTokens = Number(el('field-max-output').value) || undefined

  if (provider === 'openai-compatible' && !baseUrl) {
    errorLine.textContent = 'An OpenAI-compatible endpoint needs a base URL.'
    errorLine.hidden = false
    return
  }

  try {
    if (state.editing) {
      // A blank key keeps the stored one; an explicit key rotates it.
      const patch = { name, model, contextWindow, maxOutputTokens }
      if (baseUrl) patch.baseUrl = baseUrl
      if (apiKey) patch.apiKey = apiKey
      await api.updateConnection({ ...state.editing, patch })
    } else {
      await api.addConnection({
        name,
        provider,
        model,
        baseUrl: baseUrl || undefined,
        apiKey,
        contextWindow,
        maxOutputTokens,
      })
    }
    fillForm(null)
    await refreshConnections()
    el('settings').close()
  } catch (error) {
    errorLine.textContent = String(error?.message ?? error)
    errorLine.hidden = false
  }
})

const parseKeyValueLines = (text) => {
  const values = {}
  for (const rawLine of String(text ?? '').split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    const match = /^([^=:]+)[=:](.*)$/.exec(line)
    if (!match) throw new Error(`Each line needs NAME=value: ${line}`)
    const key = match[1].trim()
    if (!key) throw new Error('Each line needs a name before = or :.')
    values[key] = match[2].trim()
  }
  return values
}

el('mcp-form').addEventListener('submit', async (event) => {
  event.preventDefault()
  const errorLine = el('mcp-error')
  errorLine.hidden = true

  const type = el('mcp-type').value
  try {
    const input = { name: el('mcp-name').value.trim(), type }
    if (type === 'stdio') {
      // One field for the whole command line: the first word is the program and
      // the rest are its arguments.
      const parts = el('mcp-command').value.trim().split(/\s+/).filter(Boolean)
      if (!parts.length) throw new Error('A local server needs a command to run.')
      input.command = parts[0]
      input.args = parts.slice(1)
      const env = parseKeyValueLines(el('mcp-env').value)
      if (Object.keys(env).length) input.env = env
    } else {
      input.url = el('mcp-url').value.trim()
      const headers = parseKeyValueLines(el('mcp-headers').value)
      if (Object.keys(headers).length) input.headers = headers
    }

    state.mcp = await api.addMcpServer(input)
    renderMcp()
    el('mcp-name').value = ''
    el('mcp-command').value = ''
    el('mcp-env').value = ''
    el('mcp-url').value = ''
    el('mcp-headers').value = ''
    void checkUncheckedMcp()
  } catch (error) {
    errorLine.textContent = String(error?.message ?? error)
    errorLine.hidden = false
  }
})

el('mcp-type').addEventListener('change', () => {
  const stdio = el('mcp-type').value === 'stdio'
  el('mcp-command-field').hidden = !stdio
  el('mcp-env-field').hidden = !stdio
  el('mcp-url-field').hidden = stdio
  el('mcp-headers-field').hidden = stdio
})

el('field-provider').addEventListener('change', syncProviderFields)

el('scan-local-models').onclick = () => void scanLocalModels()
el('scan-setup-import').onclick = () => void scanSetupImport()
el('apply-setup-import').onclick = () => void applySetupImport()

el('cancel-edit').onclick = () => fillForm(null)

el('settings').addEventListener('close', () => fillForm(null))

el('connection-select').addEventListener('change', () => {
  rememberConnection()
  paintContext()
  void refreshEfforts()
})

el('effort-select').addEventListener('change', () => {
  const connectionId = el('connection-select').value
  if (!connectionId) return
  const effort = el('effort-select').value
  if (effort) localStorage.setItem(effortKey(connectionId), effort)
  else localStorage.removeItem(effortKey(connectionId))
})

const boot = async () => {
  renderProject()
  syncProviderFields()
  // A damaged store or failed read must not leave the interface half-started.
  await refreshMcp().catch(() => {})
  await refreshConnections().catch(() => {})
  await refreshThreads().catch(() => {})
  startThread()
  setRunning(false)
  if (!state.connections.length) openSettings()
}

void boot()
