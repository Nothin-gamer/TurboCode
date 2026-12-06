import { promises as fs } from 'node:fs'
import path from 'node:path'

import type { ByokSecretStore } from '../../sdk/src/byok'

// Resolved on use, not on load: harness checks run outside a window where the
// keychain module is absent.
const keychain = () =>
  (require('electron') as typeof import('electron')).safeStorage

/**
 * Provider keys at rest, protected by the operating system.
 *
 * `safeStorage` is the platform keychain: DPAPI on Windows, Keychain on macOS,
 * libsecret on Linux. Only the resulting ciphertext is written to disk, so a
 * copied vault file is useless on another machine or another user account.
 *
 * There is deliberately no plaintext fallback. If the OS cannot encrypt, the
 * app refuses to store a key rather than writing one in the clear.
 */
export function createVaultSecretStore(vaultDir: string): ByokSecretStore {
  const vaultPath = path.join(vaultDir, 'credentials.vault')
  let loaded = false
  let entries: Record<string, string> = {}
  let queue: Promise<unknown> = Promise.resolve()

  const assertAvailable = () => {
    if (!keychain().isEncryptionAvailable()) {
      throw new Error(
        'This computer cannot encrypt stored keys. Sign in to the desktop session, then try again.',
      )
    }
  }

  const load = async () => {
    if (loaded) return
    loaded = true
    try {
      const raw = await fs.readFile(vaultPath, 'utf8')
      const parsed = JSON.parse(raw)
      entries =
        parsed && typeof parsed === 'object'
          ? (parsed as Record<string, string>)
          : {}
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code !== 'ENOENT') throw error
      entries = {}
    }
  }

  // Writes are serialized and atomic: a crash mid-write must never leave a
  // half-rewritten vault behind.
  const persist = async () => {
    await fs.mkdir(vaultDir, { recursive: true })
    const temporary = `${vaultPath}.${process.pid}.tmp`
    await fs.writeFile(temporary, JSON.stringify(entries), { mode: 0o600 })
    await fs.rename(temporary, vaultPath)
  }

  const serialized = <T>(operation: () => Promise<T>): Promise<T> => {
    const next = queue.then(operation, operation)
    queue = next.catch(() => {})
    return next
  }

  return {
    async get(reference) {
      await load()
      const stored = entries[reference]
      if (!stored) return undefined
      try {
        return keychain().decryptString(Buffer.from(stored, 'base64'))
      } catch {
        // A key that cannot be decrypted belongs to another machine or user.
        return undefined
      }
    },
    async set(reference, value) {
      assertAvailable()
      await load()
      await serialized(async () => {
        entries[reference] = keychain()
          .encryptString(value)
          .toString('base64')
        await persist()
      })
    },
    async delete(reference) {
      await load()
      await serialized(async () => {
        if (!(reference in entries)) return
        delete entries[reference]
        await persist()
      })
    },
  }
}
