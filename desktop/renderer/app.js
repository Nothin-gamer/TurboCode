'use strict'

const api = window.turbocode
const el = (id) => document.getElementById(id)

const state = {
  connections: [],
  threads: [],
  threadId: null,
  cwd: localStorage.getItem('turbocode.cwd') || '',
  running: false,
  agentBlock: null,
  agentText: '',
  subagentBlocks: new Map(),
  tools: new Map(),
  sawDelta: false,
}

/* ---------------------------------------------------------------- helpers */

const scrollToEnd = () => {
  const transcript = el('transcript')
  transcript.scrollTop = transcript.scrollHeight
}

const setStatus = (text) => {
  el('status').textContent = text
}

const setRunning = (running) => {
  state.running = running
  el('send').disabled = running
  el('prompt').disabled = running
  el('stop').hidden = !running
}

const clearTranscript = () => {
  el('transcript').innerHTML = ''
  state.agentBlock = null
  state.agentText = ''
  state.subagentBlocks.clear()
  state.tools.clear()
  state.sawDelta = false
}

const appendAgentText = (text) => {
  if (!state.agentBlock) {
    state.agentBlock = document.createElement('div')
    state.agentBlock.className = 'agent-text'
    const turn = document.createElement('div')
    turn.className = 'turn assistant'
    turn.appendChild(state.agentBlock)
    el('transcript').appendChild(turn)
  }
  state.agentText += text
  state.agentBlock.textContent = state.agentText
  scrollToEnd()
}

const appendSubagentText = (agentId, agentType, text) => {
  let block = state.subagentBlocks.get(agentId)
  if (!block) {
    block = document.createElement('pre')
    block.className = 'tool-body'
    block.dataset.agent = agentType
    const turn = document.createElement('div')
    turn.className = 'turn'
    turn.appendChild(block)
    el('transcript').appendChild(turn)
    state.subagentBlocks.set(agentId, block)
  }
  block.textContent += text
  scrollToEnd()
}

const addToolCard = (toolName, input) => {
  const card = document.createElement('div')
  card.className = 'tool'

  const head = document.createElement('div')
  head.className = 'tool-head'
  head.textContent = toolName

  const body = document.createElement('pre')
  body.className = 'tool-body'
  body.textContent = JSON.stringify(input ?? {}, null, 2)

  card.appendChild(head)
  card.appendChild(body)

  const turn = document.createElement('div')
  turn.className = 'turn'
  turn.appendChild(card)
  el('transcript').appendChild(turn)
  scrollToEnd()
  return card
}

const addErrorLine = (message) => {
  const line = document.createElement('div')
  line.className = 'error-line'
  line.textContent = message
  const turn = document.createElement('div')
  turn.className = 'turn'
  turn.appendChild(line)
  el('transcript').appendChild(turn)
  scrollToEnd()
}

const addUserBubble = (text) => {
  const turn = document.createElement('div')
  turn.className = 'turn user'
  const bubble = document.createElement('div')
  bubble.className = 'bubble'
  bubble.textContent = text
  turn.appendChild(bubble)
  el('transcript').appendChild(turn)
  scrollToEnd()
}

/* -------------------------------------------------------------- rendering */

const renderFolder = () => {
  el('folder-label').textContent = state.cwd || 'No folder chosen'
}

const renderConnections = () => {
  const list = el('connection-list')
  list.innerHTML = ''
  if (state.connections.length === 0) {
    const empty = document.createElement('li')
    empty.textContent = 'No connections yet. Add one below.'
    list.appendChild(empty)
  }
  for (const connection of state.connections) {
    const item = document.createElement('li')

    const meta = document.createElement('div')
    meta.className = 'connection-meta'
    const name = document.createElement('span')
    name.textContent = connection.name
    const detail = document.createElement('small')
    detail.textContent = `${connection.provider} · ${connection.model}`
    meta.appendChild(name)
    meta.appendChild(detail)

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
        detail.textContent = result.message ?? detail.textContent
      } catch (error) {
        test.textContent = 'Failed'
        detail.textContent = String(error?.message ?? error)
      } finally {
        test.disabled = false
      }
    }

    const remove = document.createElement('button')
    remove.className = 'ghost'
    remove.textContent = 'Remove'
    remove.onclick = async () => {
      await api.removeConnection({
        id: connection.id,
        revision: connection.revision,
      })
      await refreshConnections()
    }

    item.appendChild(meta)
    item.appendChild(test)
    item.appendChild(remove)
    list.appendChild(item)
  }

  const select = el('connection-select')
  const previous = select.value
  select.innerHTML = ''
  for (const connection of state.connections) {
    const option = document.createElement('option')
    option.value = connection.id
    option.textContent = `${connection.name} — ${connection.model}`
    select.appendChild(option)
  }
  if (previous && state.connections.some((c) => c.id === previous)) {
    select.value = previous
  }
  select.disabled = state.connections.length === 0
}

const renderThreads = () => {
  const list = el('thread-list')
  list.innerHTML = ''
  for (const thread of state.threads) {
    const item = document.createElement('li')
    item.textContent = thread.title
    if (thread.id === state.threadId) item.classList.add('active')
    item.onclick = () => openThread(thread.id)
    list.appendChild(item)
  }
}

/* ------------------------------------------------------------------ data */

const refreshConnections = async () => {
  state.connections = await api.listConnections()
  renderConnections()
}

const refreshThreads = async () => {
  state.threads = await api.listThreads()
  renderThreads()
}

const openThread = async (threadId) => {
  const saved = await api.loadThread({ threadId })
  state.threadId = threadId
  clearTranscript()
  const thread = state.threads.find((entry) => entry.id === threadId)
  el('active-title').textContent = thread?.title ?? 'Conversation'

  if (saved?.output?.type === 'text' && saved.output.value) {
    appendAgentText(saved.output.value)
  } else if (saved?.output?.type === 'error') {
    addErrorLine(saved.output.message)
  }

  renderThreads()
}

/* --------------------------------------------------------------- actions */

const startThread = () => {
  state.threadId = null
  el('active-title').textContent = 'New conversation'
  clearTranscript()
  const empty = document.createElement('div')
  empty.className = 'empty'
  empty.innerHTML =
    '<h1>TurboCode</h1><p>Choose a folder, pick a provider, then ask for a change.</p>'
  el('transcript').appendChild(empty)
  renderThreads()
}

const sendPrompt = async (event) => {
  event.preventDefault()
  if (state.running) return

  const prompt = el('prompt').value.trim()
  if (!prompt) return

  if (!state.cwd) {
    addErrorLine('Choose a folder to work in first.')
    return
  }
  const connectionId = el('connection-select').value
  if (!connectionId) {
    addErrorLine('Add a provider connection first.')
    el('settings').hidden = false
    return
  }

  const transcript = el('transcript')
  if (transcript.querySelector('.empty')) transcript.innerHTML = ''

  addUserBubble(prompt)
  el('prompt').value = ''
  state.agentBlock = null
  state.agentText = ''
  state.subagentBlocks.clear()
  state.sawDelta = false
  setRunning(true)
  setStatus('Working…')

  try {
    const result = await api.runTurn({
      threadId: state.threadId ?? undefined,
      prompt,
      connectionId,
      cwd: state.cwd,
    })
    state.threadId = result.threadId
    await refreshThreads()
    const thread = state.threads.find((entry) => entry.id === result.threadId)
    if (thread) el('active-title').textContent = thread.title
  } catch (error) {
    addErrorLine(String(error?.message ?? error))
    setRunning(false)
    setStatus('Ready')
  }
}

api.onEvent((event) => {
  switch (event.type) {
    case 'turn-start':
      state.threadId = event.threadId
      break
    case 'text-delta':
      state.sawDelta = true
      appendAgentText(event.text)
      break
    case 'subagent-text-delta':
      appendSubagentText(event.agentId, event.agentType, event.text)
      break
    case 'reasoning-delta':
      break
    case 'tool-input-delta':
      break
    case 'usage':
      setStatus('Working…')
      break
    case 'compaction-start':
      addErrorLine('Compacting the conversation to stay inside the context window…')
      break
    case 'compaction-end':
      break
    case 'turn-error':
      addErrorLine(event.message)
      setRunning(false)
      setStatus('Stopped')
      break
    case 'turn-end':
      setRunning(false)
      setStatus('Ready')
      break
    case 'event':
      handleHarnessEvent(event.event)
      break
  }
})

const handleHarnessEvent = (event) => {
  switch (event.type) {
    case 'tool_call': {
      const card = addToolCard(event.toolName, event.input)
      state.tools.set(event.toolCallId, card)
      break
    }
    case 'tool_result': {
      const card = state.tools.get(event.toolCallId)
      if (card) {
        card.classList.add('ok')
        const body = card.querySelector('.tool-body')
        const text = (event.output ?? [])
          .map((part) =>
            part.type === 'json'
              ? JSON.stringify(part.value, null, 2)
              : String(part.value ?? ''),
          )
          .join('\n')
        if (text) body.textContent = text.slice(0, 4000)
      }
      break
    }
    case 'text':
      if (!state.sawDelta && event.text) appendAgentText(event.text)
      break
    case 'error':
      if (!event.source) addErrorLine(event.message)
      break
    case 'finish':
      setStatus('Ready')
      break
    case 'subagent_start':
      setStatus(`${event.displayName}…`)
      break
    default:
      break
  }
}

/* ------------------------------------------------------------------- wire */

el('composer').addEventListener('submit', sendPrompt)

el('new-thread').onclick = () => {
  startThread()
  el('prompt').focus()
}

el('stop').onclick = async () => {
  if (state.threadId) await api.abort(state.threadId)
}

el('open-settings').onclick = () => {
  el('settings').hidden = false
}

el('close-settings').onclick = () => {
  el('settings').hidden = true
}

el('choose-folder').onclick = async () => {
  const selected = await api.chooseDirectory()
  if (!selected) return
  state.cwd = selected
  localStorage.setItem('turbocode.cwd', selected)
  renderFolder()
}

el('connection-form').addEventListener('submit', async (event) => {
  event.preventDefault()
  const errorLine = el('connection-error')
  errorLine.hidden = true

  const provider = el('field-provider').value
  const baseUrl = el('field-base-url').value.trim()

  if (provider === 'openai-compatible' && !baseUrl) {
    errorLine.textContent = 'An OpenAI-compatible endpoint needs a base URL.'
    errorLine.hidden = false
    return
  }

  try {
    await api.addConnection({
      name: el('field-name').value.trim() || 'My provider',
      provider,
      model: el('field-model').value.trim(),
      baseUrl: baseUrl || undefined,
      apiKey: el('field-key').value,
    })
    el('field-key').value = ''
    await refreshConnections()
    el('settings').hidden = true
  } catch (error) {
    errorLine.textContent = String(error?.message ?? error)
    errorLine.hidden = false
  }
})

el('field-provider').addEventListener('change', () => {
  const isOpenRouter = el('field-provider').value === 'openrouter'
  el('field-base-url').disabled = isOpenRouter
  if (isOpenRouter) el('field-base-url').value = ''
})

const boot = async () => {
  renderFolder()
  await refreshConnections()
  await refreshThreads()

  if (state.connections.length === 0) el('settings').hidden = false
  setRunning(false)
  setStatus('Ready')
}

void boot()
