import { MAX_AGENT_STEPS_DEFAULT } from '../../common/src/constants/agents'
import type { Message } from '../../common/src/types/messages/turbocode-message'
import type { RunState } from '../../sdk/src/run-state'
import type { ThreadRecord } from './sessions'

/**
 * Conversation helpers that read saved history without touching a provider.
 *
 * Search, export and branch all read the stored message list, so none of them
 * can start a run or change a conversation behind the user's back.
 */

export type ExportFormat = 'markdown' | 'json'

export type ThreadSearchResult = {
  threadId: string
  title: string
  updatedAt: string
  messageCount: number
  /** Number of messages with a text match (title matches are separate). */
  matchedMessages: number
  /** Index of the first matching message, or null for a title-only match. */
  messageIndex: number | null
  role?: 'user' | 'assistant'
  snippet: string
  titleMatch: boolean
}

type SearchMatch = {
  matchedMessages: number
  messageIndex: number | null
  role?: 'user' | 'assistant'
  snippet: string
  titleMatch: boolean
}

const SYSTEM_NOTE = /^<system>[\s\S]*<\/system>$/

const partsText = (content: unknown): string => {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .filter(
      (part): part is { type: 'text'; text: string } =>
        Boolean(part) && part.type === 'text' && typeof part.text === 'string',
    )
    .map((part) => part.text)
    .join('\n')
}

const userText = (message: Message): string => {
  if (message.role !== 'user') return ''
  const text = partsText(message.content)
  return SYSTEM_NOTE.test(text.trim()) ? '' : text
}

const assistantText = (message: Message): string => {
  if (message.role !== 'assistant') return ''
  return partsText(message.content)
}

/** Visible text of a message for search. System notes and tool results are skipped. */
export function searchableMessageText(message: Message): string {
  if (message.role === 'user') return userText(message)
  if (message.role === 'assistant') return assistantText(message)
  return ''
}

const normalizeText = (value: string): string => value.replace(/\s+/g, ' ').trim()

const truncate = (value: string, max: number): string =>
  value.length > max ? `${value.slice(0, Math.max(0, max - 1))}…` : value

const snippetAround = (text: string, needle: string): string => {
  const normalized = normalizeText(text)
  const index = normalized.toLowerCase().indexOf(needle)
  if (index < 0) return truncate(normalized, 160)
  const start = Math.max(0, index - 56)
  const end = Math.min(normalized.length, index + needle.length + 96)
  return `${start > 0 ? '…' : ''}${normalized.slice(start, end)}${end < normalized.length ? '…' : ''}`
}

/** Find the first text or title match in one saved conversation. */
export function matchThread(
  state: RunState | null,
  title: string,
  query: string,
): SearchMatch | null {
  const needle = normalizeText(query).toLowerCase()
  if (!needle) return null

  const titleMatch = normalizeText(title).toLowerCase().includes(needle)
  const messages = state?.sessionState?.mainAgentState?.messageHistory ?? []
  let matchedMessages = 0
  let messageIndex: number | null = null
  let role: 'user' | 'assistant' | undefined
  let snippet = ''

  for (let index = 0; index < messages.length; index += 1) {
    const text = normalizeText(searchableMessageText(messages[index]))
    if (!text || !text.toLowerCase().includes(needle)) continue
    matchedMessages += 1
    if (messageIndex === null) {
      messageIndex = index
      role = messages[index].role === 'assistant' ? 'assistant' : 'user'
      snippet = snippetAround(text, needle)
    }
  }

  if (!titleMatch && matchedMessages === 0) return null

  if (!snippet) {
    const first = messages.find((message) => normalizeText(searchableMessageText(message)))
    snippet = first ? truncate(normalizeText(searchableMessageText(first)), 160) : ''
  }

  return {
    matchedMessages,
    messageIndex,
    ...(role ? { role } : {}),
    snippet,
    titleMatch,
  }
}

const safeFilename = (title: string): string => {
  const cleaned = title
    .replace(/[^\p{L}\p{N}._-]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
  return cleaned || 'conversation'
}

const toolCallText = (message: Message): string[] => {
  if (message.role !== 'assistant' || !Array.isArray(message.content)) return []
  const blocks: string[] = []
  for (const part of message.content) {
    if (part?.type !== 'tool-call') continue
    const name = part.toolName ?? 'tool'
    const input = part.input ?? {}
    blocks.push(
      `**Tool call:** \`${name}\``,
      '',
      '```json',
      JSON.stringify(input, null, 2),
      '```',
      '',
    )
  }
  return blocks
}

const toolResultText = (content: unknown): string => {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map((part) => {
      if (!part || typeof part !== 'object') return String(part ?? '')
      if (part.type === 'json') return JSON.stringify(part.value, null, 2)
      if (part.type === 'media') {
        return `[media${typeof part.mediaType === 'string' ? ` ${part.mediaType}` : ''}]`
      }
      return JSON.stringify(part, null, 2)
    })
    .filter(Boolean)
    .join('\n')
}

const imageParts = (message: Message): Array<{ mediaType?: string }> => {
  if (message.role !== 'user' || !Array.isArray(message.content)) return []
  const content = message.content as Array<{ type?: string; mediaType?: string }>
  return content
    .filter((part) => part?.type === 'image')
    .map((part) => ({
      mediaType: typeof part.mediaType === 'string' ? part.mediaType : undefined,
    }))
}

const markdownForMessage = (message: Message): string => {
  if (message.role === 'user') {
    const text = userText(message)
    const images = imageParts(message)
    if (!text.trim() && !images.length) return ''
    const lines: string[] = []
    if (text.trim()) lines.push(text.trim(), '')
    images.forEach((image, index) => {
      lines.push(
        `- Attached image ${index + 1}${image.mediaType ? ` (${image.mediaType})` : ''}`,
      )
    })
    if (images.length) lines.push('')
    return `## User\n\n${lines.join('\n')}`
  }

  if (message.role === 'assistant') {
    const text = assistantText(message).trim()
    const tools = toolCallText(message)
    if (!text && !tools.length) return ''
    const chunks: string[] = ['## Assistant', '']
    if (text) chunks.push(text, '')
    if (tools.length) chunks.push(...tools)
    return chunks.join('\n')
  }

  if (message.role === 'tool') {
    const result = toolResultText(message.content).trim()
    if (!result) return ''
    return [
      `### Tool result: \`${message.toolName ?? 'tool'}\``,
      '',
      '```',
      result,
      '```',
      '',
    ].join('\n')
  }

  return ''
}

export function buildThreadExport(
  record: Pick<ThreadRecord, 'id' | 'title' | 'createdAt' | 'updatedAt'>,
  state: RunState | null,
  format: ExportFormat = 'markdown',
): { filename: string; content: string; format: ExportFormat } {
  const exportedAt = new Date().toISOString()
  const messages = state?.sessionState?.mainAgentState?.messageHistory ?? []
  const filename = `${safeFilename(record.title)}.${format === 'json' ? 'json' : 'md'}`

  if (format === 'json') {
    const content = JSON.stringify(
      {
        version: 1,
        title: record.title,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
        exportedAt,
        messageCount: messages.length,
        output: state?.output ?? null,
        messages,
      },
      null,
      2,
    )
    return { filename, content, format }
  }

  const chunks: string[] = [
    `# ${record.title}`,
    '',
    `Exported ${exportedAt}`,
    '',
  ]
  for (const message of messages) {
    const block = markdownForMessage(message).trim()
    if (!block) continue
    chunks.push(block, '')
  }

  if (messages.length === 0) {
    const output = state?.output as
      | { type?: string; value?: unknown; message?: string }
      | undefined
    if (output?.type === 'lastMessage' || output?.type === 'text') {
      const value = output.value ?? output.message ?? ''
      if (value) chunks.push(String(value), '')
    } else if (output?.type === 'error') {
      chunks.push(`> ${output.message ?? 'The last turn ended with an error.'}`, '')
    }
  }

  return { filename, content: `${chunks.join('\n').trimEnd()}\n`, format }
}

/**
 * Copy the saved state up to a safe message boundary for a new conversation.
 *
 * `includeMessage: false` keeps history before the selected prompt, so the
 * renderer can put that prompt back in the composer. `includeMessage: true`
 * keeps the selected finished reply. A cut that ends on an assistant tool call
 * is refused because resuming an unanswered call is not valid history.
 */
export function buildBranchState(
  source: RunState,
  messageIndex: number,
  includeMessage: boolean,
): RunState {
  const history = source.sessionState?.mainAgentState?.messageHistory
  if (!Array.isArray(history)) {
    throw new Error('This conversation has no saved messages to branch from.')
  }
  if (!Number.isInteger(messageIndex) || messageIndex < 0 || messageIndex >= history.length) {
    throw new Error('That message is not in this conversation.')
  }

  const end = includeMessage ? messageIndex + 1 : messageIndex
  const branchMessages = history.slice(0, end)
  const last = branchMessages.at(-1)
  const lastContent = last ? (last.content as Array<{ type?: string }>) : []
  if (
    last?.role === 'assistant' &&
    Array.isArray(lastContent) &&
    lastContent.some((part) => part?.type === 'tool-call')
  ) {
    throw new Error('That branch would end on an unfinished tool step. Pick a prompt or a finished reply.')
  }

  const cloned = JSON.parse(JSON.stringify(source)) as RunState
  const main = cloned.sessionState!.mainAgentState
  main.messageHistory = branchMessages
  main.contextTokenCount = 0
  delete main.contextTokenBaseline
  delete main.compactionSummary
  delete main.toolOutputs
  delete main.pendingCompactionTelemetry
  main.agentContext = {}
  main.subagents = []
  main.childRunIds = []
  main.stepsRemaining = MAX_AGENT_STEPS_DEFAULT
  main.lastActivityAt = Date.now()
  main.output = undefined
  cloned.output = { type: 'lastMessage', value: [] }
  cloned.traceSessionId = crypto.randomUUID()
  return cloned
}
