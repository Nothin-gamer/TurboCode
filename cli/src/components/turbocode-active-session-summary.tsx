import React from 'react'
import { getFreebucksInfo } from '@turbocode/common/types/turbocode-session'
import { getTurboCodeModelMeter } from '@turbocode/common/util/turbocode-session-pools'

import { useTurboCodeSessionProgress } from '../hooks/use-turbocode-session-progress'
import { useNow } from '../hooks/use-now'
import { useTheme } from '../hooks/use-theme'
import { formatTurboCodePremiumResetCountdown } from '../utils/turbocode-premium-reset'
import { formatSessionUnits } from '../utils/format-session-units'

import type { TurboCodeSessionResponse } from '../types/turbocode-session'

interface TurboCodeActiveSessionSummaryProps {
  session: TurboCodeSessionResponse | null
}

export const TurboCodeActiveSessionSummary: React.FC<
  TurboCodeActiveSessionSummaryProps
> = ({ session }) => {
  const theme = useTheme()
  const now = useNow(60_000, session?.status === 'active')
  const progress = useTurboCodeSessionProgress(session)
  if (session?.status !== 'active' || !progress) return null

  const { quota } = getTurboCodeModelMeter({
    model: session.model,
    freebucks: getFreebucksInfo(session),
    quota: session.rateLimit,
  })

  if (!quota) {
    return null
  }

  const resetCountdown = formatTurboCodePremiumResetCountdown(
    new Date(quota.resetAt),
    now,
  )
  const label =
    'accessTier' in session && session.accessTier === 'limited'
      ? 'sessions'
      : 'premium sessions'
  // recentCount already includes the active session's 1.0-unit reservation
  // (written as an admit row at promotion), so it reflects everything counted
  // against the quota — spent plus in-flight. Show it as the total used to match
  // the model selection menu and the other session-status screens.
  return (
    <box
      style={{
        paddingLeft: 1,
        paddingRight: 1,
        marginBottom: 1,
        flexShrink: 0,
      }}
    >
      <text style={{ wrapMode: 'word', fg: theme.muted }}>
        <span fg={theme.foreground}>
          {formatSessionUnits(quota.recentCount)} of {quota.limit}
        </span>
        <span fg={theme.muted}>
          {' '}
          {label} used · resets in {resetCountdown}
        </span>
      </text>
    </box>
  )
}
