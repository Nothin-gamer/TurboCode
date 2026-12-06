import type { TurboCodeIpPrivacySignal } from '../types/turbocode-session'

export const TURBOCODE_HARD_BLOCKED_PRIVACY_SIGNALS = [
  'vpn',
  'proxy',
  'tor',
  'res_proxy',
] as const satisfies readonly TurboCodeIpPrivacySignal[]

type TurboCodeHardBlockedPrivacySignal =
  (typeof TURBOCODE_HARD_BLOCKED_PRIVACY_SIGNALS)[number]

const TURBOCODE_HARD_BLOCKED_PRIVACY_SIGNAL_SET =
  new Set<TurboCodeIpPrivacySignal>(TURBOCODE_HARD_BLOCKED_PRIVACY_SIGNALS)

const TURBOCODE_HARD_BLOCKED_PRIVACY_SIGNAL_LABELS: Record<
  TurboCodeHardBlockedPrivacySignal,
  string
> = {
  vpn: 'VPN',
  proxy: 'proxy',
  res_proxy: 'proxy',
  tor: 'Tor',
}

export function isTurboCodeHardBlockedPrivacySignal(
  signal: TurboCodeIpPrivacySignal,
): signal is TurboCodeHardBlockedPrivacySignal {
  return TURBOCODE_HARD_BLOCKED_PRIVACY_SIGNAL_SET.has(signal)
}

export function formatTurboCodeHardBlockedPrivacySignals(
  signals: readonly TurboCodeIpPrivacySignal[] | null | undefined,
): string {
  const labels = Array.from(
    new Set(
      (signals ?? []).flatMap((signal): string[] => {
        if (!isTurboCodeHardBlockedPrivacySignal(signal)) return []
        return [TURBOCODE_HARD_BLOCKED_PRIVACY_SIGNAL_LABELS[signal]]
      }),
    ),
  )

  if (labels.length === 0) return 'VPN, proxy, or Tor'
  if (labels.length === 1) return labels[0]
  return `${labels.slice(0, -1).join(', ')} or ${labels[labels.length - 1]}`
}

/** The Tor refusal. No plan lifts it: the block runs before plan admission. */
export const TURBOCODE_TOR_BLOCKED_MESSAGE =
  'TurboCode is not available over Tor. Connect without Tor and try again.'
