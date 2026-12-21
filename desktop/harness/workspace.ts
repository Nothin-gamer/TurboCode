import type { Dirent } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'

/**
 * Read-only access to the folder a conversation is working in.
 *
 * The renderer sees a flat list of relative paths and the text of one file at a
 * time. Every path is resolved and checked against the folder before anything is
 * touched, so a crafted `..` cannot walk out of the workspace, and the listing is
 * bounded so opening a huge tree cannot stall the window.
 */

export type FileEntry = {
  /** POSIX-style path relative to the working folder. */
  path: string
  type: 'file' | 'dir'
  depth: number
}

const MAX_ENTRIES = 600
const MAX_DEPTH = 6
const MAX_FILE_BYTES = 512 * 1024

/** Noise that is never worth showing in a project tree. */
const SKIP = new Set([
  'node_modules',
  '.git',
  '.svn',
  '.hg',
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  '.turbo',
  '.cache',
  '.parcel-cache',
  'coverage',
  '.venv',
  'venv',
  '__pycache__',
  '.pytest_cache',
  'target',
  '.idea',
  '.DS_Store',
])

const within = (root: string, target: string): boolean => {
  const relative = path.relative(root, target)
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))
}

export async function listWorkspaceFiles(rootInput: string): Promise<FileEntry[]> {
  const root = path.resolve(rootInput)
  const entries: FileEntry[] = []

  const walk = async (directory: string, depth: number): Promise<void> => {
    if (entries.length >= MAX_ENTRIES) return

    let dirents: Dirent[]
    try {
      dirents = await fs.readdir(directory, { withFileTypes: true })
    } catch {
      return
    }

    dirents.sort((a, b) => {
      const aDir = a.isDirectory() ? 0 : 1
      const bDir = b.isDirectory() ? 0 : 1
      if (aDir !== bDir) return aDir - bDir
      return a.name.localeCompare(b.name, undefined, { numeric: true })
    })

    for (const dirent of dirents) {
      if (entries.length >= MAX_ENTRIES) return
      if (SKIP.has(dirent.name)) continue
      // Dotfiles are editor and tool state, not project source.
      if (dirent.name.startsWith('.')) continue

      const full = path.join(directory, dirent.name)
      const relative = path.relative(root, full).split(path.sep).join('/')

      if (dirent.isDirectory()) {
        entries.push({ path: relative, type: 'dir', depth })
        if (depth + 1 < MAX_DEPTH) await walk(full, depth + 1)
      } else if (dirent.isFile()) {
        entries.push({ path: relative, type: 'file', depth })
      }
    }
  }

  await walk(root, 0)
  return entries
}

export async function resolveWorkspaceFile(
  rootInput: string,
  target: string,
): Promise<string> {
  const root = path.resolve(rootInput)
  const full = path.resolve(root, target)

  if (full === root || !within(root, full)) {
    throw new Error('That file is outside the working folder.')
  }

  const stat = await fs.stat(full).catch(() => null)
  if (!stat || !stat.isFile()) throw new Error('That file no longer exists.')
  return full
}

export async function readWorkspaceFile(
  rootInput: string,
  target: string,
): Promise<{ path: string; text: string; truncated: boolean }> {
  const full = await resolveWorkspaceFile(rootInput, target)
  const stat = await fs.stat(full)

  const size = Math.min(stat.size, MAX_FILE_BYTES)
  const handle = await fs.open(full, 'r')
  try {
    const buffer = Buffer.alloc(size)
    const { bytesRead } = await handle.read(buffer, 0, size, 0)
    const slice = buffer.subarray(0, bytesRead)
    if (slice.includes(0)) throw new Error('That file is binary and cannot be shown here.')
    return {
      path: target,
      text: slice.toString('utf8'),
      truncated: stat.size > MAX_FILE_BYTES,
    }
  } finally {
    await handle.close()
  }
}
