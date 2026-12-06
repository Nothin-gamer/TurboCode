import { create } from 'zustand'

import { getAuthTokenDetails } from '../utils/auth'
import { turbocodeCliAttemptId } from '../utils/turbocode-session-identity'
import {
  forgetLiveTurboCodeSession,
  saveTurboCodeSessionForRelaunch,
} from '../utils/turbocode-session-relaunch'
import {
  callTurboCodeSession,
  holdsLiveTurboCodeSlot,
  TurboCodeSessionRequestError,
} from '../utils/turbocode-session-api'

import type { TurboCodeSessionResponse } from '../types/turbocode-session'

export interface TurboCodeSessionRetry {
  /** One-based number of the request that will be made next. */
  attempt: number
  /** Absolute client timestamp when the poll loop will retry. */
  retryAtMs: number
}

interface TurboCodeSessionFailureBase {
  message: string
  retry: TurboCodeSessionRetry | null
  /** The server may have committed a mutating request before its result was lost. */
  outcomeUnknown: boolean
}

export type TurboCodeSessionFailure =
  | (TurboCodeSessionFailureBase & {
      type: 'http'
      statusCode: number
    })
  | (TurboCodeSessionFailureBase & {
      type: 'timeout' | 'other'
    })

/**
 * Shared state for the turbocode free session.
 *
 * The hook in `use-turbocode-session.ts` owns the poll loop and writes into
 * this store; React components subscribe via selectors, and non-React code
 * reads via `useTurboCodeSessionStore.getState()`.
 *
 * Navigation controls (force re-POST, mark superseded/ended) live on
 * the module exports of `use-turbocode-session.ts` rather than on this store —
 * that way callers don't need to null-check a "driver" slot whose lifetime
 * is tied to the React tree.
 */
interface TurboCodeSessionStore {
  session: TurboCodeSessionResponse | null
  /** A POST may commit without a reply. Exit must cancel that exact attempt. */
  pendingAdmission: { instanceId: string; token: string } | null
  setPendingAdmission: (
    admission: { instanceId: string; token: string } | null,
  ) => void
  lastRefund: number | null
  pendingRefund: { instanceId: string; token: string } | null
  refreshRefund: () => Promise<void>
  releaseSlot: (
    session?: TurboCodeSessionResponse,
    signal?: AbortSignal,
  ) => Promise<void>
  /**
   * This process is being replaced by the launcher's update restart: keep the
   * held slot instead of ending it on the way out. Every later `releaseSlot`
   * is a no-op, which covers both exit paths — `exitCliCleanly` and the
   * session hook's unmount cleanup that renderer teardown triggers.
   *
   * A multi-session CLI writes a launcher-scoped handoff and reclaims its exact
   * instance. Legacy trials find a dead local owner and take over its row.
   * Thus the user keeps the hour they just bought and never sees
   * the model picker again. Ending it instead dropped them on the picker with
   * the full price showing: the hour was still reusable server-side, but
   * nothing said so, and some bought a different model or left.
   */
  keepSlotForRelaunch: () => void
  /**
   * The process is exiting for a reason outside the app (terminal closed,
   * killed, launcher gone): keep an ACTIVE hour the way a crash does, so the
   * next launch resumes it from the live record (multi-session) or the dead
   * legacy owner record, instead of ending it. Anything not active (ended,
   * nothing held, an admission still in flight) is released as before.
   */
  keepSlotForResume: () => void
  slotKeptForRelaunch: boolean
  failure: TurboCodeSessionFailure | null

  setSession: (session: TurboCodeSessionResponse | null) => void
  setFailure: (failure: TurboCodeSessionFailure | null) => void
}

function instanceOf(
  session: TurboCodeSessionResponse | null | undefined,
): string | undefined {
  return session && 'instanceId' in session ? session.instanceId : undefined
}

export const useTurboCodeSessionStore = create<TurboCodeSessionStore>(
  (set, get) => {
    // Coalesce exit, unmount and explicit end for the same authenticated instance.
    const releases = new Map<string, Promise<void>>()
    return {
      session: null,
      pendingAdmission: null,
      setPendingAdmission: (pendingAdmission) => set({ pendingAdmission }),
      lastRefund: null,
      pendingRefund: null,
      refreshRefund: async () => {
        const pending = get().pendingRefund
        if (!pending || getAuthTokenDetails().token !== pending.token) return
        const receipt = await callTurboCodeSession('DELETE', pending.token, {
          instanceId: pending.instanceId,
        })
        if (
          get().pendingRefund !== pending ||
          getAuthTokenDetails().token !== pending.token
        )
          return
        if (receipt.status === 'ended' && !receipt.freebucksRefundPending)
          // A settled receipt that names no amount is an abandoned settlement,
          // not a zero: stop polling, but never claim the hour spent its price.
          set({
            lastRefund: receipt.freebucksRefund ?? null,
            pendingRefund: null,
          })
      },
      slotKeptForRelaunch: false,
      keepSlotForRelaunch: () => {
        const session = get().session
        if (
          turbocodeCliAttemptId(
            instanceOf(session) ?? get().pendingAdmission?.instanceId,
          )
        ) {
          const token = getAuthTokenDetails().token
          if (
            session?.status !== 'active' ||
            !token ||
            !saveTurboCodeSessionForRelaunch(
              {
                instanceId: session.instanceId,
                model: session.model,
              },
              token,
            )
          )
            return
        }
        set({ slotKeptForRelaunch: true })
      },
      keepSlotForResume: () => {
        if (get().session?.status !== 'active') return
        set({ slotKeptForRelaunch: true })
      },
      releaseSlot: (target = get().session ?? undefined, signal) => {
        if (get().slotKeptForRelaunch) return Promise.resolve()
        const pending = get().pendingAdmission
        const instanceId = holdsLiveTurboCodeSlot(target ?? null)
          ? instanceOf(target)
          : pending?.instanceId
        if (!instanceId) {
          forgetLiveTurboCodeSession()
          return Promise.resolve()
        }
        const token =
          pending?.instanceId === instanceId
            ? pending.token
            : getAuthTokenDetails().token
        if (!token || !instanceId) {
          return Promise.reject(
            new Error(
              'Cannot end the session without authentication and its instance id.',
            ),
          )
        }
        const key = JSON.stringify([token, instanceId])
        const existing = releases.get(key)
        if (existing) return existing
        const owner = get().session
        const stillOwned = () =>
          (get().session === owner ||
            (instanceOf(owner) !== undefined &&
              instanceOf(get().session) === instanceOf(owner))) &&
          getAuthTokenDetails().token === token
        const release = (async () => {
          try {
            const result = await callTurboCodeSession('DELETE', token, {
              instanceId,
              signal,
            })
            if (result.status !== 'ended') {
              throw new Error(
                'The server did not confirm that the session ended.',
              )
            }
            // Released on purpose: nothing is left for a later launch to
            // resume. Only now: a quit exits a second after sending this
            // DELETE, and one that never landed left the hour held on the
            // server with no record, so the next launch bought another.
            forgetLiveTurboCodeSession(instanceId)
            if (get().pendingAdmission === pending)
              set({ pendingAdmission: null })
            if (stillOwned())
              set({
                lastRefund: result.freebucksRefund ?? null,
                pendingRefund: result.freebucksRefundPending
                  ? { instanceId, token }
                  : null,
                failure: null,
              })
          } catch (error) {
            if (stillOwned())
              set({
                failure: {
                  type: 'other',
                  message:
                    error instanceof Error ? error.message : String(error),
                  retry: null,
                  outcomeUnknown:
                    !(error instanceof TurboCodeSessionRequestError) ||
                    error.statusCode >= 500,
                },
              })
            throw error
          } finally {
            releases.delete(key)
          }
        })()
        releases.set(key, release)
        return release
      },
      failure: null,
      setSession: (session) =>
        set({
          session,
          ...(session === null ? { pendingAdmission: null } : {}),
          ...(session === null || session.status === 'active'
            ? { lastRefund: null, pendingRefund: null }
            : {}),
        }),
      setFailure: (failure) => set({ failure }),
    }
  },
)
