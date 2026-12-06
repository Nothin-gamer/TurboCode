import { useEffect, useRef } from 'react'
import {
  formatHoursWithUnit,
  freebucksShortfallLine,
} from '@turbocode/common/util/turbocode-hours'
import { formatTurboCodeHardBlockedPrivacySignals } from '@turbocode/common/util/turbocode-privacy'

import {
  resolveTurboCodeModelPickForSession,
  refreshTurboCodeSessionMetadata,
  startTurboCodeSession,
} from './use-turbocode-session'
import {
  useTurboCodeChatStore,
  type ChatAdmission,
} from '../state/turbocode-chat-store'
import { getTurboCodeModelDirectory } from '../state/turbocode-catalog-store'
import { useTurboCodeModelStore } from '../state/turbocode-model-store'
import {
  useTurboCodeSessionStore,
  type TurboCodeSessionFailure,
} from '../state/turbocode-session-store'
import { freebucksOf, freebucksRowIntent } from '../utils/freebucks'
import type { TurboCodeSessionResponse } from '../types/turbocode-session'
import type { StreamStatus } from './use-message-queue'

export function turbocodeAdmissionNotice(
  session: TurboCodeSessionResponse | null,
): string | null {
  if (!session) return null
  switch (session.status) {
    case 'banned':
      return 'This account is suspended. To appeal, visit https://turbocode.com/account?tab=standing. If this is a mistake, contact support@turbocode.com.'
    case 'country_blocked':
      return session.countryBlockReason === 'anonymous_network'
        ? `TurboCode detected ${formatTurboCodeHardBlockedPrivacySignals(session.ipPrivacySignals)} traffic. Disable VPN, proxy or Tor traffic and try again.`
        : session.countryCode === 'UNKNOWN'
          ? 'TurboCode could not verify your location. Check your VPN or proxy settings and try again.'
          : `TurboCode is unavailable in ${session.countryCode}. Use /byok to use your own API key.`
    case 'rate_limited':
      return session.freebucksShortfall
        ? `${
            freebucksShortfallLine({
              ...session.freebucksShortfall,
              modelName: getTurboCodeModelDirectory().get(session.model)
                .displayName,
            }).line
          } Choose another model or visit https://turbocode.com/plans.`
        : 'Session limit reached. Choose another model or visit https://turbocode.com/plans.'
    case 'spend_limited':
      return session.message
    case 'ip_capped':
      return 'Too many TurboCode sessions on this network. Try again after another session finishes.'
    case 'superseded':
      return 'This session was taken over elsewhere. Send again to start a new session.'
    default:
      return null
  }
}

/** Identity-check every continuation: a cancelled send must never restart itself. */
export async function beginTurboCodeChatAdmission(admission: ChatAdmission) {
  if (useTurboCodeChatStore.getState().admission !== admission) return
  if (admission.phase === 'confirm') {
    const intentFor = (session: TurboCodeSessionResponse | null | undefined) =>
      freebucksRowIntent(
        freebucksOf(session),
        admission.model,
        session?.status === 'active' ? session.model : undefined,
      )
    // A price/balance change must update the question before its answer can
    // authorize spending. This re-check is the only guard: the server takes
    // no wallet ceiling, so a stale answer would spend unasked.
    if (
      JSON.stringify(intentFor(admission.previousSession)) !==
      JSON.stringify(intentFor(useTurboCodeSessionStore.getState().session))
    ) {
      useTurboCodeChatStore.setState({
        admission: { phase: 'requested', model: admission.model },
      })
      return
    }
  }
  const starting: ChatAdmission = {
    ...admission,
    phase: 'starting',
    message: undefined,
    previousSession: useTurboCodeSessionStore.getState().session,
  }
  useTurboCodeSessionStore.getState().setFailure(null)
  useTurboCodeChatStore.setState({ admission: starting })
  try {
    await startTurboCodeSession(starting.model, {
      preserveQueue: true,
      persistSelection: false,
    })
  } catch (error) {
    if (useTurboCodeChatStore.getState().admission !== starting) return
    useTurboCodeChatStore.setState({
      admission: {
        ...starting,
        phase: 'failed',
        message: error instanceof Error ? error.message : String(error),
        status: 'start_error',
      },
    })
  }
}

/** A session request's failure as `admission_status` (`^[a-z_]+$`, no HTTP code). */
function sessionFailureStatus(failure: TurboCodeSessionFailure): string {
  if (failure.type === 'timeout') return 'request_timeout'
  if (failure.type === 'http')
    return failure.statusCode >= 500 ? 'server_error' : 'request_refused'
  return 'request_failed'
}

/** A turn is running: its stream is live or its chain is still in progress. */
export function turbocodeTurnRunning(queue: {
  chainInProgress: boolean
  streamStatus: StreamStatus
}): boolean {
  return queue.chainInProgress || queue.streamStatus !== 'idle'
}

/**
 * Admission buys an hour for the queue to spend, so it waits until the queue
 * can spend it. A user-paused queue sends nothing: admitting for one bought
 * an hour no turn started, which the server refunds after five minutes.
 */
export function turbocodeChatAdmissionMayStart(queue: {
  turnRunning: boolean
  queuedCount: number
  queuePaused: boolean
}): boolean {
  return !queue.turnRunning && queue.queuedCount > 0 && !queue.queuePaused
}

/** Shown while a requested admission waits on a paused queue. */
export const TURBOCODE_ADMISSION_QUEUE_PAUSED_MESSAGE =
  'Your queue is paused, so no session was started. Press Esc to put your message back in the draft and send it when you are ready.'

/** The queue holds the submitted text and attachments while admission runs. */
export function useTurboCodeChatAdmission(enabled: boolean) {
  const checking = useRef<ChatAdmission | null>(null)
  const admission = useTurboCodeChatStore((s) => s.admission)
  const pickerOpen = useTurboCodeChatStore((s) => s.pickerOpen)
  const session = useTurboCodeSessionStore((s) => s.session)
  const failure = useTurboCodeSessionStore((s) => s.failure)

  useEffect(() => {
    if (!enabled || !admission) return
    if (admission.phase === 'starting') {
      if (failure && !failure.retry) {
        useTurboCodeChatStore.setState({
          admission: {
            ...admission,
            phase: 'failed',
            message: failure.message,
            status: sessionFailureStatus(failure),
          },
        })
      } else if (session === admission.previousSession) {
        return
      } else if (session?.status === 'active') {
        useTurboCodeChatStore.setState({ admission: null, nextModel: null })
      } else {
        const message = turbocodeAdmissionNotice(session)
        if (message)
          useTurboCodeChatStore.setState({
            admission: {
              ...admission,
              phase: 'failed',
              message,
              chooseModel: session?.status === 'rate_limited',
              status: session?.status ?? 'no_session',
            },
          })
      }
      return
    }
    // A pick in progress replaces this request; don't price the old model.
    if (admission.phase !== 'requested' || pickerOpen) return
    if (!session) {
      if (failure && !failure.retry)
        useTurboCodeChatStore.setState({
          admission: {
            ...admission,
            phase: 'failed',
            message: failure.message,
            status: sessionFailureStatus(failure),
          },
        })
      return
    }
    if (!admission.metadataChecked) {
      if (checking.current === admission) return
      checking.current = admission
      void refreshTurboCodeSessionMetadata()
        .then(() => {
          if (useTurboCodeChatStore.getState().admission === admission)
            useTurboCodeChatStore.setState({
              admission: { ...admission, metadataChecked: true },
            })
        })
        .catch((error) => {
          if (useTurboCodeChatStore.getState().admission === admission)
            useTurboCodeChatStore.setState({
              admission: {
                ...admission,
                phase: 'failed',
                message: error instanceof Error ? error.message : String(error),
                status: 'metadata_error',
              },
            })
        })
      return
    }
    if (session.status === 'banned' || session.status === 'country_blocked') {
      useTurboCodeChatStore.setState({
        admission: {
          ...admission,
          phase: 'failed',
          message: turbocodeAdmissionNotice(session)!,
          status: session.status,
        },
      })
      return
    }
    // A send before the first session response captured the launch seed.
    const { hasExplicitPick, selectedModel } = useTurboCodeModelStore.getState()
    const model = resolveTurboCodeModelPickForSession(
      hasExplicitPick ? admission.model : selectedModel,
      session,
    )
    const freebucks = freebucksOf(session)
    const intent = freebucksRowIntent(
      freebucks,
      model,
      session.status === 'active' ? session.model : undefined,
    )
    const resolved = { ...admission, model }
    if (intent.kind === 'paywall') {
      useTurboCodeChatStore.setState({
        admission: {
          ...resolved,
          phase: 'failed',
          status: 'paywall',
          message: `Not enough hours for ${getTurboCodeModelDirectory().get(model).displayName}: an hour on it takes ${formatHoursWithUnit(intent.price)}. Choose another model or visit https://turbocode.com/plans.`,
          chooseModel: true,
        },
      })
    } else if (
      intent.kind === 'confirm' ||
      // Full access is never asked, not even to end the live session.
      (!freebucks?.spendWithoutAsking &&
        session.status === 'active' &&
        session.model !== model)
    ) {
      const cost =
        intent.price === undefined
          ? freebucksOf(session) === null
            ? 'may spend wallet hours'
            : 'starts a new session'
          : `takes ${formatHoursWithUnit(intent.price)} from your balance`
      const wallet =
        intent.kind === 'confirm' && intent.walletSpend
          ? ` Uses ${formatHoursWithUnit(intent.walletSpend)} from your wallet.`
          : ''
      useTurboCodeChatStore.setState({
        admission: {
          ...resolved,
          phase: 'confirm',
          previousSession: session,
          message: `${getTurboCodeModelDirectory().get(model).displayName} ${cost}.${wallet}${session.status === 'active' ? ' This ends your current model session; your conversation is kept.' : ''}${intent.kind === 'confirm' && 'claimEarned' in intent && intent.claimEarned ? ' Earned hours will be claimed on admission.' : ''}`,
        },
      })
    } else {
      // Keep the exact object used by the asynchronous admission continuation.
      useTurboCodeChatStore.setState({ admission: resolved })
      void beginTurboCodeChatAdmission(resolved)
    }
  }, [enabled, admission, pickerOpen, session, failure])
}
