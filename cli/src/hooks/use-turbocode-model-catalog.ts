import { useEffect } from 'react'

import { getAuthTokenDetails } from '../utils/auth'
import { IS_TURBOCODE } from '../utils/constants'
import { startTurboCodeModelCatalog } from '../utils/turbocode-model-catalog'

/**
 * Keeps the server model catalog (docs/turbocode-model-catalog.md) for the
 * signed-in account while mounted. Must be called BEFORE `useTurboCodeSession`
 * in the same component: effects run in order, and the session's first
 * request waits for the first catalog only if the fetch has already started.
 */
export function useTurboCodeModelCatalog({
  enabled = true,
}: { enabled?: boolean } = {}): void {
  useEffect(() => {
    if (!IS_TURBOCODE || !enabled) return
    const { token } = getAuthTokenDetails()
    if (!token) return
    return startTurboCodeModelCatalog(token)
  }, [enabled])
}
