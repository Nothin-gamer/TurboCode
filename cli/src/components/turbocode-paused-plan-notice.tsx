import { turbocodeSubscriptionTier } from '@turbocode/common/constants/turbocode-subscriptions'
import { getSubscriptionInfo } from '@turbocode/common/types/turbocode-session'

import { TerminalLink } from './terminal-link'
import { useTheme } from '../hooks/use-theme'
import { safeOpen } from '../utils/open-url'

import type { TurboCodeSessionResponse } from '../types/turbocode-session'

/** The account page's subscription tab, where Pay now settles the open invoice. */
export const TURBOCODE_SUBSCRIPTION_ACCOUNT_URL =
  'https://turbocode.com/account?tab=subscription'

/**
 * The sentence for a plan the server paused because its renewal payment
 * failed, or null when nothing is paused. Absent `paymentFailedTierId` (paid,
 * cancelled, or a server older than the field) means no notice.
 */
export function turbocodePausedPlanMessage(
  session: TurboCodeSessionResponse | null,
): string | null {
  const tierId = getSubscriptionInfo(session)?.paymentFailedTierId
  if (!tierId) return null
  const name = turbocodeSubscriptionTier(tierId)?.displayName ?? tierId
  return `Your ${name} plan is paused: the renewal payment failed.`
}

/**
 * Shown in the launch panel on every launch while the plan stays paused, and
 * deliberately not dismissible: it goes away once the invoice is paid.
 */
export function TurboCodePausedPlanNotice({
  session,
}: {
  session: TurboCodeSessionResponse | null
}) {
  const theme = useTheme()
  const message = turbocodePausedPlanMessage(session)
  if (!message) return null
  return (
    <box style={{ flexDirection: 'column' }}>
      <text style={{ fg: theme.warning, wrapMode: 'word' }}>{message}</text>
      <box style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        <text style={{ fg: theme.foreground }}>Update your card at </text>
        <TerminalLink
          text={TURBOCODE_SUBSCRIPTION_ACCOUNT_URL}
          onActivate={() => safeOpen(TURBOCODE_SUBSCRIPTION_ACCOUNT_URL)}
          underlineOnHover={true}
          lineWrap={true}
          containerStyle={{ width: 'auto', flexShrink: 1 }}
        />
      </box>
    </box>
  )
}
