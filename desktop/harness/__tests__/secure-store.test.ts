import { expect, test } from 'bun:test'
import { mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { createVaultSecretStore } from '../secure-store'

const cipher = {
  isEncryptionAvailable: () => true,
  encryptString: (value: string) => Buffer.from(`v1:${value}`, 'utf8'),
  decryptString: (value: Buffer) => value.toString('utf8').replace(/^v1:/, ''),
}

test('keeps a damaged vault untouched and retries loading after a bad read', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'turbocode-vault-'))
  const file = path.join(dir, 'credentials.vault')
  await writeFile(file, '{ not json', 'utf8')
  const store = createVaultSecretStore(dir, { cipher })

  await expect(store.get('key:a')).rejects.toThrow(/damaged/)
  await expect(store.set('key:b', 'new-secret')).rejects.toThrow(/damaged/)
  await expect(store.delete('key:a')).rejects.toThrow(/damaged/)
  expect(await readFile(file, 'utf8')).toBe('{ not json')

  // Repairing the file lets the next call load it again and keep the old key.
  await writeFile(
    file,
    JSON.stringify({ 'key:a': Buffer.from('v1:old-secret').toString('base64') }),
    'utf8',
  )
  await store.set('key:b', 'new-secret')
  const saved = JSON.parse(await readFile(file, 'utf8'))
  expect(saved['key:a']).toBe(Buffer.from('v1:old-secret').toString('base64'))
  expect(saved['key:b']).toBe(Buffer.from('v1:new-secret').toString('base64'))
  expect(await store.get('key:a')).toBe('old-secret')
  expect(await store.get('key:b')).toBe('new-secret')
  expect(await readdir(dir)).toEqual(['credentials.vault'])
})
