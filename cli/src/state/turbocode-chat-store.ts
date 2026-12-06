import { create } from 'zustand'

import {
  getSelectedTurboCodeModel,
  persistTurboCodeModelPick,
} from './turbocode-model-store'
import { useTurboCodeSessionStore } from './turbocode-session-store'

import type {
  TurboCodeBackgroundWakes,
  TurboCodeSessionResponse,
} from '../types/turbocode-session'

export type ChatAdmission = {
  phase: 'requested' | 'confirm' | 'starting' | 'failed'
  model: string
  message?: string
  previousSession?: TurboCodeSessionResponse | null
  metadataChecked?: boolean
  /** A refusal whose way out is another model (too few hours, a spent
   *  session limit): Enter opens the picker instead of retrying it. */
  chooseModel?: boolean
  /** `failed`: what refused it, for `admission:failed`'s `admission_status`
   *  (the session's refusing status, or the client step that failed). */
  status?: string
}

/** Choosing a model is a preference. Only submitting a message admits it. */
export const useTurboCodeChatStore = create<{
  pickerOpen: boolean
  pickerInitialView: 'model' | 'reasoning'
  nextModel: string | null
  admission: ChatAdmission | null
}>(() => ({
  pickerOpen: false,
  pickerInitialView: 'model',
  nextModel: null,
  admission: null,
}))

/** Only an admission POST in flight holds the model. One waiting on a busy
 *  queue, a confirmation or a refusal can still change it. */
function admissionInFlight() {
  return useTurboCodeChatStore.getState().admission?.phase === 'starting'
}

function openTurboCodePicker(initialView: 'model' | 'reasoning') {
  if (admissionInFlight()) return
  useTurboCodeChatStore.setState({
    pickerOpen: true,
    pickerInitialView: initialView,
  })
}

export function openTurboCodeModelPicker() {
  openTurboCodePicker('model')
}

export function openTurboCodeReasoningPicker() {
  openTurboCodePicker('reasoning')
}

export function selectTurboCodeChatModel(model: string) {
  if (admissionInFlight()) return
  persistTurboCodeModelPick(model)
  const waiting = useTurboCodeChatStore.getState().admission !== null
  useTurboCodeChatStore.setState({
    nextModel: model,
    pickerOpen: false,
    // The held message goes out on the new pick, asked about afresh.
    ...(waiting ? { admission: { phase: 'requested', model } } : {}),
  })
}

export function turbocodeChatModel() {
  return useTurboCodeChatStore.getState().nextModel ?? getSelectedTurboCodeModel()
}

export function turbocodeChatNeedsAdmission() {
  const { session } = useTurboCodeSessionStore.getState()
  return (
    session?.status !== 'active' ||
    (session?.status === 'active' && session.model !== turbocodeChatModel())
  )
}

/** Whether the server lets this account's background commands wake its agent, as it last said. */
export function turbocodeBackgroundWakes(): boolean {
  const { session } = useTurboCodeSessionStore.getState()
  return (
    session?.status === 'active' &&
    (session as TurboCodeBackgroundWakes).backgroundWakes === true
  )
}

/**
 * The live session an event turn would run in. `key` is null when there is
 * none, and changes with every admission. `ready` is false while a model pick
 * is pending: sending then would admit a new session.
 */
export function turbocodeWakeSession(): { key: string | null; ready: boolean } {
  const { session } = useTurboCodeSessionStore.getState()
  if (session?.status !== 'active' || !turbocodeBackgroundWakes())
    return { key: null, ready: false }
  return {
    key: `${session.instanceId}|${session.admittedAt}`,
    ready: !turbocodeChatNeedsAdmission(),
  }
}

export function requestTurboCodeChatAdmission() {
  const { admission } = useTurboCodeChatStore.getState()
  if (admission && admission.phase !== 'failed') return
  useTurboCodeChatStore.setState({
    admission: { phase: 'requested', model: turbocodeChatModel() },
  })
}
