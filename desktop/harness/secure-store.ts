import { randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'

import type { ByokSecretStore } from '../../sdk/src/byok'

type VaultCipher = Pick<
  typeof import('electron').safeStorage,
  'isEncryptionAvailable' | 'encryptString' | 'decryptString'
>

// Resolved on use, not on load: harness checks run outside a window where the
// keychain module is absent.
const platformKeychain = () =>
  (require('electron') as typeof import('electron')).safeStorage

const vaultDamagedMessage =
  'The saved credentials file is damaged or unreadable. Fix or move credentials.vault, then try again.'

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
export function createVaultSecretStore(
  vaultDir: string,
  options: { cipher?: VaultCipher } = {},
): ByokSecretStore {
  const vaultPath = path.join(vaultDir, 'credentials.vault')
  const keychain = () => options.cipher ?? platformKeychain()
  let loaded = false
  let loading: Promise<void> | null = null
  let entries: Record<string, string> = {}
  let queue: Promise<unknown> = Promise.resolve()

  const assertAvailable = () => {
    if (!keychain().isEncryptionAvailable()) {
      throw new Error(
        'This computer cannot encrypt stored keys. Sign in to the desktop session, then try again.',
      )
    }
  }

  const readVault = async () => {
    let raw: string
    try {
      raw = await fs.readFile(vaultPath, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        entries = {}
        return
      }
      throw new Error(vaultDamagedMessage)
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      throw new Error(vaultDamagedMessage)
    }
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      Array.isArray(parsed) ||
      Object.values(parsed as Record<string, unknown>).some(
        (value) => typeof value !== 'string',
      )
    ) {
      throw new Error(vaultDamagedMessage)
    }
    entries = { ...(parsed as Record<string, string>) }
  }

  // `loaded` turns true only after a successful read. A failed read leaves the
  // store unloaded, so later calls retry instead of writing an empty vault.
  const load = async () => {
    if (loaded) return
    if (!loading) {
      loading = readVault()
        .then(() => {
          loaded = true
        })
        .finally(() => {
          loading = null
        })
    }
    await loading
  }

  // Writes are serialized and atomic: a crash mid-write must never leave a
  // half-rewritten vault behind.
  const persist = async () => {
    await fs.mkdir(vaultDir, { recursive: true })
    const temporary = `${vaultPath}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`
    try {
      await fs.writeFile(temporary, JSON.stringify(entries), { mode: 0o600 })
      await fs.rename(temporary, vaultPath)
    } catch (error) {
      await fs.rm(temporary, { force: true }).catch(() => {})
      throw error
    }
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
