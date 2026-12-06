import { useQuery } from '@tanstack/react-query'

import { getAuthToken } from '../utils/auth'
import { getApiClient, setApiClientAuthToken } from '../utils/turbocode-api'
import { logger as defaultLogger } from '../utils/logger'

import type { TurboCodeStreakResponse } from '@turbocode/common/types/turbocode-streak'
import type { Logger } from '@turbocode/common/types/contracts/logger'

export const turbocodeStreakQueryKeys = {
  all: ['turbocodeStreak'] as const,
  current: () => [...turbocodeStreakQueryKeys.all, 'current'] as const,
}

export async function fetchTurboCodeStreak(params: {
  authToken: string
  logger?: Logger
}): Promise<TurboCodeStreakResponse> {
  const { authToken, logger = defaultLogger } = params
  setApiClientAuthToken(authToken)
  const response = await getApiClient().get<TurboCodeStreakResponse>(
    '/api/v1/turbocode/streak',
    { retry: false },
  )

  if (!response.ok) {
    logger.error(
      { status: response.status, error: response.error },
      'Failed to fetch turbocode streak',
    )
    throw new Error(`Failed to fetch turbocode streak (HTTP ${response.status})`)
  }

  if (!response.data) {
    throw new Error('Failed to fetch turbocode streak: empty response')
  }

  return response.data
}

export function useTurboCodeStreakQuery(
  params: {
    enabled?: boolean
    logger?: Logger
  } = {},
) {
  const { enabled = true, logger = defaultLogger } = params
  const authToken = getAuthToken()

  return useQuery({
    queryKey: turbocodeStreakQueryKeys.current(),
    queryFn: () => fetchTurboCodeStreak({ authToken: authToken!, logger }),
    enabled: enabled && !!authToken,
    staleTime: 60_000,
    gcTime: 10 * 60_000,
    retry: false,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
}
