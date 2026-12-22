import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

export type WindowState = {
  x?: number
  y?: number
  width: number
  height: number
  maximized: boolean
}

export type WorkArea = {
  x: number
  y: number
  width: number
  height: number
}

export const MIN_WINDOW_WIDTH = 880
export const MIN_WINDOW_HEIGHT = 600
export const DEFAULT_WINDOW_STATE: WindowState = {
  width: 1280,
  height: 860,
  maximized: false,
}

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

export const parseWindowState = (value: unknown): WindowState => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ...DEFAULT_WINDOW_STATE }
  }
  const record = value as Record<string, unknown>
  const width = isNumber(record.width)
    ? Math.max(MIN_WINDOW_WIDTH, Math.round(record.width))
    : DEFAULT_WINDOW_STATE.width
  const height = isNumber(record.height)
    ? Math.max(MIN_WINDOW_HEIGHT, Math.round(record.height))
    : DEFAULT_WINDOW_STATE.height
  const positioned = isNumber(record.x) && isNumber(record.y)
  return {
    ...(positioned
      ? { x: Math.round(record.x as number), y: Math.round(record.y as number) }
      : {}),
    width,
    height,
    maximized: record.maximized === true,
  }
}

export const loadWindowState = (filePath: string): WindowState => {
  try {
    return parseWindowState(JSON.parse(readFileSync(filePath, 'utf8')))
  } catch {
    return { ...DEFAULT_WINDOW_STATE }
  }
}

export const saveWindowState = (filePath: string, state: WindowState): void => {
  mkdirSync(path.dirname(filePath), { recursive: true })
  const temporary = `${filePath}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`
  try {
    writeFileSync(temporary, `${JSON.stringify(parseWindowState(state), null, 2)}\n`, 'utf8')
    renameSync(temporary, filePath)
  } catch (error) {
    try {
      rmSync(temporary, { force: true })
    } catch {
      // Best-effort cleanup; the original save error is thrown below.
    }
    throw error
  }
}

export const fitWindowState = (state: WindowState, workAreas: WorkArea[]): WindowState => {
  const x = state.x
  const y = state.y
  if (x === undefined || y === undefined || !workAreas.length) return state
  const readable = workAreas.some((area) => {
    const overlapX = Math.min(x + state.width, area.x + area.width) - Math.max(x, area.x)
    const overlapY = Math.min(y + state.height, area.y + area.height) - Math.max(y, area.y)
    return overlapX >= 120 && overlapY >= 80
  })
  if (readable) return state
  // Keep the saved size but drop an off-screen position so the OS places it on screen.
  return { width: state.width, height: state.height, maximized: state.maximized }
}
