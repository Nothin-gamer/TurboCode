import { promises as fs } from 'node:fs'
import path from 'node:path'

import type { RunState } from '../../sdk/src/run-state'

/**
 * Conversations on disk.
 *
 * One index file lists the threads; each thread's run state lives in its own
 * file because a state carries the whole message history and can run to
 * megabytes. Writes go through a temporary file and a rename so a crash never
 * leaves a thread half-written.
 */

export type ThreadRecord = {
  id: string
  title: string
  cwd: string
  createdAt: string
  updatedAt: string
}

const INDEX_FILE = 'threads.json'

const now = () => new Date().toISOString()

const isMissing = (error: unknown) =>
  (error as NodeJS.ErrnoException)?.code === 'ENOENT'

export class ThreadStore {
  private readonly root: string
  private readonly index: string
  private readonly states: string

  constructor(dataDir: string) {
    this.root = dataDir
    this.index = path.join(dataDir, INDEX_FILE)
    this.states = path.join(dataDir, 'threads')
  }

  private async writeAtomic(file: string, contents: string) {
    await fs.mkdir(path.dirname(file), { recursive: true })
    const temporary = `${file}.${process.pid}.tmp`
    await fs.writeFile(temporary, contents)
    await fs.rename(temporary, file)
  }

  async list(): Promise<ThreadRecord[]> {
    try {
      const raw = await fs.readFile(this.index, 'utf8')
      const parsed = JSON.parse(raw)
      if (!Array.isArray(parsed)) return []
      return (parsed as ThreadRecord[]).sort((a, b) =>
        b.updatedAt.localeCompare(a.updatedAt),
      )
    } catch (error) {
      if (isMissing(error)) return []
      throw error
    }
  }

  private async writeIndex(records: ThreadRecord[]) {
    await this.writeAtomic(this.index, JSON.stringify(records, null, 2))
  }

  private statePath(threadId: string) {
    if (!/^[a-zA-Z0-9_-]+$/.test(threadId)) {
      throw new Error('Invalid conversation id.')
    }
    return path.join(this.states, `${threadId}.json`)
  }

  async create(input: { title: string; cwd: string }): Promise<ThreadRecord> {
    const records = await this.list()
    const record: ThreadRecord = {
      id: `t_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`,
      title: input.title.slice(0, 120) || 'New conversation',
      cwd: input.cwd,
      createdAt: now(),
      updatedAt: now(),
    }
    records.unshift(record)
    await this.writeIndex(records)
    return record
  }

  async get(threadId: string): Promise<RunState | null> {
    try {
      const raw = await fs.readFile(this.statePath(threadId), 'utf8')
      return JSON.parse(raw) as RunState
    } catch (error) {
      if (isMissing(error)) return null
      throw error
    }
  }

  async save(
    threadId: string,
    state: RunState,
    patch: { cwd?: string; title?: string } = {},
  ): Promise<void> {
    // A run state is persisted and re-read as JSON, never as live objects.
    const serialized = JSON.stringify(state)
    await this.writeAtomic(this.statePath(threadId), serialized)

    const records = await this.list()
    const index = records.findIndex((record) => record.id === threadId)
    const updated: ThreadRecord =
      index === -1
        ? {
            id: threadId,
            title: patch.title ?? 'New conversation',
            cwd: patch.cwd ?? process.cwd(),
            createdAt: now(),
            updatedAt: now(),
          }
        : {
            ...records[index]!,
            cwd: patch.cwd ?? records[index]!.cwd,
            title: patch.title ?? records[index]!.title,
            updatedAt: now(),
          }
    if (index === -1) records.unshift(updated)
    else records[index] = updated
    await this.writeIndex(records)
  }

  async rename(threadId: string, title: string): Promise<void> {
    const records = await this.list()
    const index = records.findIndex((record) => record.id === threadId)
    if (index === -1) return
    records[index] = {
      ...records[index]!,
      title: title.slice(0, 120) || records[index]!.title,
      updatedAt: now(),
    }
    await this.writeIndex(records)
  }

  async remove(threadId: string): Promise<void> {
    const records = await this.list()
    await this.writeIndex(records.filter((record) => record.id !== threadId))
    await fs.rm(this.statePath(threadId), { force: true })
  }

  /** Messages in the stored history, for the conversation list. */
  static messageCount(state: RunState | null): number {
    const history = state?.sessionState?.mainAgentState?.messageHistory
    return Array.isArray(history) ? history.length : 0
  }
}
