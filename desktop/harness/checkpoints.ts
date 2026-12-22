import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import { promises as fsp } from 'node:fs'
import path from 'node:path'

import type {
  CheckpointFileChange,
  CheckpointView,
} from './protocol'

/**
 * Pre-write file snapshots for undo.
 *
 * Before an editing tool touches a file, the current bytes are read into the
 * turn's checkpoint. When the turn ends, only files whose content actually
 * changed are kept, so a turn that writes the same content saves nothing. A
 * checkpoint can be reverted as a whole turn or one file at a time, and a
 * revert is refused when the file has changed since the snapshot was taken.
 */

/** Files larger than this are left out of checkpoints rather than loaded whole. */
const MAX_FILE_BYTES = 5 * 1024 * 1024
const MAX_FILES_PER_TURN = 200
const MAX_TOTAL_BYTES = 32 * 1024 * 1024
const META_FILE = 'meta.json'
const SAFE_ID = /^[a-zA-Z0-9_-]+$/

type StoredFile = {
  /** Workspace-relative POSIX path when inside the folder, else absolute. */
  path: string
  /** Absolute native path on disk. Never sent to the renderer. */
  fullPath: string
  change: CheckpointFileChange
  /** True when the file existed before the turn and has a backup blob. */
  existed: boolean
  /** Backup file name inside the checkpoint's own folder, if any. */
  blob: string | null
  beforeHash: string | null
  afterHash: string | null
}

type CheckpointRecord = {
  version: 1
  id: string
  threadId: string
  cwd: string
  prompt: string
  createdAt: string
  files: StoredFile[]
}

type CapturedFile = {
  path: string
  fullPath: string
  existed: boolean
  before: Buffer | null
  beforeHash: string | null
}

type ChangedFile = CapturedFile & {
  change: CheckpointFileChange
  afterHash: string | null
}

const sha256 = (buffer: Buffer): string =>
  createHash('sha256').update(buffer).digest('hex')

const isMissing = (error: unknown) =>
  (error as NodeJS.ErrnoException)?.code === 'ENOENT'

const toDisplayPath = (cwd: string, fullPath: string): string => {
  const relative = path.relative(path.resolve(cwd), fullPath)
  if (relative && !relative.startsWith('..') && !path.isAbsolute(relative)) {
    return relative.split(path.sep).join('/')
  }
  return fullPath
}

/** Hashes a file without loading large files into memory; null when absent. */
async function hashFile(file: string): Promise<string | null> {
  try {
    const stat = await fsp.stat(file)
    if (!stat.isFile()) return 'not-a-file'
    const hash = createHash('sha256')
    for await (const chunk of fs.createReadStream(file)) {
      hash.update(chunk as Buffer)
    }
    return hash.digest('hex')
  } catch (error) {
    if (isMissing(error)) return null
    throw error
  }
}

const writeAtomic = async (file: string, contents: string | Buffer) => {
  await fsp.mkdir(path.dirname(file), { recursive: true })
  const temporary = `${file}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`
  await fsp.writeFile(temporary, contents)
  await fsp.rename(temporary, file)
}

/**
 * The paths a mutating tool call is about to write. Only tools that change
 * files on disk are listed; proposal tools keep their content in memory.
 */
export function checkpointTargets(
  toolName: string,
  input: unknown,
): string[] {
  if (!input || typeof input !== 'object') return []
  const fields = input as Record<string, unknown>
  if (toolName === 'write_file' || toolName === 'str_replace') {
    return typeof fields.path === 'string' && fields.path.trim()
      ? [fields.path]
      : []
  }
  if (toolName === 'apply_patch') {
    const operation = fields.operation
    if (operation && typeof operation === 'object') {
      const target = (operation as Record<string, unknown>).path
      return typeof target === 'string' && target.trim() ? [target] : []
    }
  }
  return []
}

/**
 * Collects the pre-turn bytes of every file a turn's editing tools touch.
 * The first capture of a path wins, so later edits in the same turn still
 * restore the content from before the turn began.
 */
export class TurnCheckpoint {
  private readonly cwd: string
  private readonly captured = new Map<string, CapturedFile>()
  private totalBytes = 0

  constructor(cwd: string) {
    this.cwd = path.resolve(cwd)
  }

  /**
   * Synchronous by design: it runs while the `tool_call` event is delivered,
   * before the tool handler starts writing.
   */
  capture(rawPath: string): void {
    if (typeof rawPath !== 'string' || !rawPath.trim()) return
    if (this.captured.size >= MAX_FILES_PER_TURN) return

    const fullPath = path.isAbsolute(rawPath)
      ? path.resolve(rawPath)
      : path.resolve(this.cwd, rawPath)
    if (this.captured.has(fullPath)) return

    const display = toDisplayPath(this.cwd, fullPath)
    try {
      const stat = fs.statSync(fullPath)
      if (!stat.isFile()) return
      if (stat.size > MAX_FILE_BYTES) return
      if (this.totalBytes + stat.size > MAX_TOTAL_BYTES) return
      const before = fs.readFileSync(fullPath)
      this.totalBytes += before.byteLength
      this.captured.set(fullPath, {
        path: display,
        fullPath,
        existed: true,
        before,
        beforeHash: sha256(before),
      })
    } catch (error) {
      if (isMissing(error)) {
        this.captured.set(fullPath, {
          path: display,
          fullPath,
          existed: false,
          before: null,
          beforeHash: null,
        })
      }
      // Anything else cannot be snapshotted safely, so this path is skipped.
    }
  }

  /** Returns only the paths whose content differs from before the turn. */
  async finish(): Promise<ChangedFile[]> {
    const changed: ChangedFile[] = []
    for (const item of this.captured.values()) {
      const afterHash = await hashFile(item.fullPath)
      if (afterHash === item.beforeHash) continue
      const change: CheckpointFileChange = !item.existed
        ? 'created'
        : afterHash === null
          ? 'deleted'
          : 'modified'
      changed.push({ ...item, change, afterHash })
    }
    return changed
  }
}

const toView = (record: CheckpointRecord): CheckpointView => ({
  id: record.id,
  threadId: record.threadId,
  createdAt: record.createdAt,
  prompt: record.prompt,
  files: record.files.map((file) => ({
    path: file.path,
    change: file.change,
  })),
})

export class CheckpointStore {
  private readonly root: string

  constructor(dataDir: string) {
    this.root = path.join(dataDir, 'checkpoints')
  }

  private dirFor(checkpointId: string): string {
    if (!SAFE_ID.test(checkpointId)) {
      throw new Error('Invalid checkpoint id.')
    }
    return path.join(this.root, checkpointId)
  }

  private async pruneBlobs(dir: string, keep: Set<string>): Promise<void> {
    let entries: string[]
    try {
      entries = await fsp.readdir(dir)
    } catch (error) {
      if (isMissing(error)) return
      throw error
    }
    for (const name of entries) {
      if (name === META_FILE || keep.has(name) || !name.endsWith('.bin')) continue
      await fsp.rm(path.join(dir, name), { force: true }).catch(() => {})
    }
  }

  private async readRecord(checkpointId: string): Promise<CheckpointRecord | null> {
    const dir = this.dirFor(checkpointId)
    try {
      const raw = await fsp.readFile(path.join(dir, META_FILE), 'utf8')
      const record = JSON.parse(raw) as CheckpointRecord
      if (!record || record.id !== checkpointId || !Array.isArray(record.files)) {
        return null
      }
      return record
    } catch (error) {
      if (isMissing(error)) return null
      return null
    }
  }

  private async allRecords(): Promise<CheckpointRecord[]> {
    let entries: fs.Dirent[]
    try {
      entries = await fsp.readdir(this.root, { withFileTypes: true })
    } catch (error) {
      if (isMissing(error)) return []
      throw error
    }
    const records: CheckpointRecord[] = []
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const record = await this.readRecord(entry.name)
      if (record) records.push(record)
    }
    return records
  }

  /**
   * Writes a checkpoint record, or updates the record already created for the
   * same turn when `id` is given. Each update uses fresh blob names, so a crash
   * before the metadata swap leaves the previous record and its blobs readable.
   */
  async save(input: {
    id?: string
    createdAt?: string
    threadId: string
    cwd: string
    prompt: string
    files: ChangedFile[]
  }): Promise<CheckpointView> {
    const id = input.id ?? `cp_${randomUUID().replace(/-/g, '').slice(0, 16)}`
    const existing = input.id ? await this.readRecord(input.id) : null
    const dir = this.dirFor(id)
    await fsp.mkdir(dir, { recursive: true })

    const files: StoredFile[] = []
    const keep = new Set<string>()
    for (let index = 0; index < input.files.length; index += 1) {
      const file = input.files[index]!
      let blob: string | null = null
      if (file.existed && file.before) {
        blob = `${index}-${randomUUID().slice(0, 8)}.bin`
        await writeAtomic(path.join(dir, blob), file.before)
        keep.add(blob)
      }
      files.push({
        path: file.path,
        fullPath: file.fullPath,
        change: file.change,
        existed: file.existed,
        blob,
        beforeHash: file.beforeHash,
        afterHash: file.afterHash,
      })
    }

    const record: CheckpointRecord = {
      version: 1,
      id,
      threadId: input.threadId,
      cwd: path.resolve(input.cwd),
      prompt: input.prompt.trim().slice(0, 160),
      createdAt: existing?.createdAt ?? input.createdAt ?? new Date().toISOString(),
      files,
    }
    await writeAtomic(path.join(dir, META_FILE), JSON.stringify(record, null, 2))
    await this.pruneBlobs(dir, keep)
    return toView(record)
  }

  async remove(checkpointId: string): Promise<void> {
    await fsp.rm(this.dirFor(checkpointId), { recursive: true, force: true })
  }

  /** Checkpoints for one conversation, newest first. */
  async list(threadId: string): Promise<CheckpointView[]> {
    const records = await this.allRecords()
    return records
      .filter((record) => record.threadId === threadId)
      .sort((a, b) =>
        b.createdAt === a.createdAt
          ? b.id.localeCompare(a.id)
          : b.createdAt.localeCompare(a.createdAt),
      )
      .map(toView)
  }

  async removeThread(threadId: string): Promise<void> {
    const records = await this.allRecords()
    for (const record of records) {
      if (record.threadId === threadId) {
        await fsp.rm(this.dirFor(record.id), { recursive: true, force: true })
      }
    }
  }

  private async assertUnchanged(record: CheckpointRecord, file: StoredFile) {
    const current = await hashFile(file.fullPath)
    if (current !== file.afterHash) {
      throw new Error(
        `${file.path} changed after this checkpoint was saved. Undo newer changes first.`,
      )
    }
  }

  private async restoreFile(record: CheckpointRecord, file: StoredFile) {
    if (!file.existed) {
      await fsp.rm(file.fullPath, { force: true })
      return
    }
    if (!file.blob) {
      throw new Error(`The saved copy of ${file.path} is missing.`)
    }
    const blobPath = path.join(this.dirFor(record.id), file.blob)
    const contents = await fsp.readFile(blobPath)
    await writeAtomic(file.fullPath, contents)
  }

  private async afterRevert(record: CheckpointRecord, removedPath: string) {
    const remaining = record.files.filter((file) => file.path !== removedPath)
    if (remaining.length === 0) {
      await fsp.rm(this.dirFor(record.id), { recursive: true, force: true })
      return
    }
    const updated: CheckpointRecord = { ...record, files: remaining }
    await writeAtomic(
      path.join(this.dirFor(record.id), META_FILE),
      JSON.stringify(updated, null, 2),
    )
  }

  /** Restores one file and returns the conversation's remaining checkpoints. */
  async revertFile(checkpointId: string, target: string): Promise<CheckpointView[]> {
    const record = await this.readRecord(checkpointId)
    if (!record) throw new Error('That checkpoint no longer exists.')
    const file = record.files.find((entry) => entry.path === target)
    if (!file) throw new Error('That file is not in this checkpoint.')
    await this.assertUnchanged(record, file)
    await this.restoreFile(record, file)
    await this.afterRevert(record, file.path)
    return this.list(record.threadId)
  }

  /** Restores every file in one turn, refusing if any file has since changed. */
  async revertTurn(checkpointId: string): Promise<CheckpointView[]> {
    const record = await this.readRecord(checkpointId)
    if (!record) throw new Error('That checkpoint no longer exists.')
    // Check every file before touching any, so a conflict reverts nothing.
    for (const file of record.files) {
      await this.assertUnchanged(record, file)
    }
    for (const file of record.files) {
      await this.restoreFile(record, file)
    }
    await fsp.rm(this.dirFor(record.id), { recursive: true, force: true })
    return this.list(record.threadId)
  }
}
