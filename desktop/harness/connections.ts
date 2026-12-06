import { createBunByokConnectionStore } from '../../sdk/src/index'
import type { ByokConnectionStore, ByokSecretStore } from '../../sdk/src/byok'

/**
 * Provider connections for this machine.
 *
 * The factory is named for the Bun runtime upstream, but only its *default*
 * secret backend is runtime-specific. Passing `secretStore` makes the metadata
 * layer (a plain JSON file plus a cross-process lock) the only thing it uses,
 * which runs unchanged here.
 *
 * Keeping the same service name and directory as the command-line client means
 * a connection saved in one is the same connection in the other.
 */
export function createConnectionStore(options: {
  directory: string
  secretStore: ByokSecretStore
}): ByokConnectionStore {
  return createBunByokConnectionStore({
    directory: options.directory,
    secretStore: options.secretStore,
    environment: process.env,
  })
}
