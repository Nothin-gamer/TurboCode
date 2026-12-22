import { expect, test } from 'bun:test'
import { mkdtemp, readdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import {
  DEFAULT_WINDOW_STATE,
  fitWindowState,
  loadWindowState,
  parseWindowState,
  saveWindowState,
} from '../../window-state'

const display = { x: 0, y: 0, width: 1920, height: 1080 }

test('loads defaults for a missing or damaged window state file', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'turbocode-window-'))
  const file = path.join(dir, 'window-state.json')
  expect(loadWindowState(file)).toEqual(DEFAULT_WINDOW_STATE)

  await writeFile(file, '{ not json', 'utf8')
  expect(loadWindowState(file)).toEqual(DEFAULT_WINDOW_STATE)

  expect(parseWindowState({ width: 100, height: 50, x: 'bad', maximized: true })).toEqual({
    width: 880,
    height: 600,
    maximized: true,
  })
})

test('saves and restores the window bounds and maximized flag', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'turbocode-window-'))
  const file = path.join(dir, 'window-state.json')
  saveWindowState(file, { x: 140, y: 90, width: 1440, height: 900, maximized: true })

  expect(loadWindowState(file)).toEqual({
    x: 140,
    y: 90,
    width: 1440,
    height: 900,
    maximized: true,
  })
  expect(await readdir(dir)).toEqual(['window-state.json'])
})

test('drops an off-screen position but keeps the saved size', () => {
  const visible = fitWindowState(
    { x: 100, y: 100, width: 1280, height: 860, maximized: false },
    [display],
  )
  expect(visible).toEqual({ x: 100, y: 100, width: 1280, height: 860, maximized: false })

  const offScreen = fitWindowState(
    { x: 4000, y: -3000, width: 1280, height: 860, maximized: true },
    [display],
  )
  expect(offScreen).toEqual({ width: 1280, height: 860, maximized: true })
})
