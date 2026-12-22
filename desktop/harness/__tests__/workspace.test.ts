import { expect, test } from 'bun:test'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { listWorkspaceFiles, readWorkspaceFile } from '../workspace'

const project = async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'turbocode-files-'))
  await mkdir(path.join(root, 'src'))
  await mkdir(path.join(root, 'node_modules'))
  await writeFile(path.join(root, 'src', 'app.ts'), 'export const value = 1\n')
  await writeFile(path.join(root, 'README.md'), '# Project\n')
  await writeFile(path.join(root, 'node_modules', 'ignored.js'), 'nope\n')
  return root
}

test('lists the project without noise folders', async () => {
  const root = await project()
  const entries = await listWorkspaceFiles(root)
  const paths = entries.map((entry) => entry.path)

  expect(paths).toContain('src')
  expect(paths).toContain('src/app.ts')
  expect(paths).toContain('README.md')
  expect(paths).not.toContain('node_modules')
  expect(paths).not.toContain('node_modules/ignored.js')

  const nested = entries.find((entry) => entry.path === 'src/app.ts')
  expect(nested?.type).toBe('file')
  expect(nested?.depth).toBe(1)
})

test('lists dotfiles and dotfolders except noise folders', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'turbocode-dotfiles-'))
  await writeFile(path.join(root, '.env'), 'TOKEN=local\n')
  await mkdir(path.join(root, '.github'))
  await writeFile(path.join(root, '.github', 'ci.yml'), 'name: ci\n')
  await mkdir(path.join(root, '.git'))
  await writeFile(path.join(root, '.git', 'config'), '[core]\n')

  const paths = (await listWorkspaceFiles(root)).map((entry) => entry.path)
  expect(paths).toContain('.env')
  expect(paths).toContain('.github')
  expect(paths).toContain('.github/ci.yml')
  expect(paths).not.toContain('.git')
  expect(paths).not.toContain('.git/config')
})

test('reads a file and refuses to leave the folder', async () => {
  const root = await project()
  const file = await readWorkspaceFile(root, 'src/app.ts')
  expect(file.text).toBe('export const value = 1\n')
  expect(file.truncated).toBe(false)

  await expect(readWorkspaceFile(root, '../escape.txt')).rejects.toThrow(/outside/)
  await expect(readWorkspaceFile(root, 'src')).rejects.toThrow()
  await expect(readWorkspaceFile(root, 'missing.txt')).rejects.toThrow()
})
