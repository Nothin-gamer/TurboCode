import {
  TURBOCODE_DEEPSEEK_V4_FLASH_MODEL_ID,
  TURBOCODE_MIMO_V25_MODEL_ID,
} from '@turbocode/common/constants/turbocode-models'
import { createTestRenderer } from '@opentui/core/testing'
import { createRoot, flushSync } from '@opentui/react'
import { describe, expect, test } from 'bun:test'
import React from 'react'

import { useTurboCodeChatStore } from '../../state/turbocode-chat-store'
import { useTurboCodeModelStore } from '../../state/turbocode-model-store'
import { useTurboCodeSessionStore } from '../../state/turbocode-session-store'
import {
  turbocodeChatAdmissionMayStart,
  turbocodeTurnRunning,
  useTurboCodeChatAdmission,
} from '../use-turbocode-chat-admission'

describe('turbocodeChatAdmissionMayStart', () => {
  const ready = { turnRunning: false, queuedCount: 1, queuePaused: false }

  test('admits for an idle queue that holds a message', () => {
    expect(turbocodeChatAdmissionMayStart(ready)).toBe(true)
  })

  // A paused queue sends nothing, so the hour it bought went unused and was
  // refunded five minutes later.
  test('waits while the user has paused the queue', () => {
    expect(turbocodeChatAdmissionMayStart({ ...ready, queuePaused: true })).toBe(
      false,
    )
  })

  test('waits for an empty queue or a running turn', () => {
    expect(turbocodeChatAdmissionMayStart({ ...ready, queuedCount: 0 })).toBe(
      false,
    )
    expect(turbocodeChatAdmissionMayStart({ ...ready, turnRunning: true })).toBe(
      false,
    )
  })

  test('a running chain or a live stream is a running turn', () => {
    const idle = { chainInProgress: false, streamStatus: 'idle' as const }
    expect(turbocodeTurnRunning(idle)).toBe(false)
    expect(turbocodeTurnRunning({ ...idle, chainInProgress: true })).toBe(true)
    expect(turbocodeTurnRunning({ ...idle, streamStatus: 'streaming' })).toBe(
      true,
    )
  })
})

test('a send before the first session response runs the default it resolved', async () => {
  // The send captured the launch seed (MiMo); the response moved the selection
  // to Flash. `freebucks: null` stops admission at confirm, before the network.
  useTurboCodeModelStore.setState({
    hasExplicitPick: false,
    selectedModel: TURBOCODE_DEEPSEEK_V4_FLASH_MODEL_ID,
  })
  useTurboCodeSessionStore.getState().setSession({
    status: 'none',
    accessTier: 'full',
    freebucks: null,
  } as never)
  useTurboCodeChatStore.setState({
    admission: {
      phase: 'requested',
      model: TURBOCODE_MIMO_V25_MODEL_ID,
      metadataChecked: true,
    },
  })
  const setup = await createTestRenderer({ width: 20, height: 2 })
  const root = createRoot(setup.renderer)
  const Harness = () => {
    useTurboCodeChatAdmission(true)
    return React.createElement('text', null, 'x')
  }
  flushSync(() => root.render(React.createElement(Harness)))
  await setup.renderOnce()
  expect(useTurboCodeChatStore.getState().admission).toMatchObject({
    phase: 'confirm',
    model: TURBOCODE_DEEPSEEK_V4_FLASH_MODEL_ID,
  })
  flushSync(() => root.unmount())
  setup.renderer.destroy()
})

// Full access is never asked (2026-10-16), not even to end the live session.
test.each([true, false])(
  'a model switch asks only an account the server asks (spendWithoutAsking=%s)',
  async (spendWithoutAsking) => {
    const realFetch = globalThis.fetch
    globalThis.fetch = (async () =>
      Response.json({ status: 'none' })) as unknown as typeof fetch
    useTurboCodeModelStore.setState({ hasExplicitPick: true })
    useTurboCodeSessionStore.getState().setSession({
      status: 'active',
      accessTier: 'full',
      model: TURBOCODE_MIMO_V25_MODEL_ID,
      instanceId: 'cli',
      admittedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
      freebucks: {
        balance: 100,
        daily: { limit: 150, spent: 50, remaining: 100, resetAt: '' },
        wallet: { balance: 0, monthlyBonus: 0 },
        planId: null,
        prices: {
          [TURBOCODE_MIMO_V25_MODEL_ID]: 10,
          [TURBOCODE_DEEPSEEK_V4_FLASH_MODEL_ID]: 15,
        },
        ...(spendWithoutAsking ? { spendWithoutAsking: true } : {}),
      },
    } as never)
    useTurboCodeChatStore.setState({
      admission: {
        phase: 'requested',
        model: TURBOCODE_DEEPSEEK_V4_FLASH_MODEL_ID,
        metadataChecked: true,
      },
    })
    const setup = await createTestRenderer({ width: 20, height: 2 })
    const root = createRoot(setup.renderer)
    const Harness = () => {
      useTurboCodeChatAdmission(true)
      return React.createElement('text', null, 'x')
    }
    try {
      flushSync(() => root.render(React.createElement(Harness)))
      await setup.renderOnce()
      const phase = useTurboCodeChatStore.getState().admission?.phase
      if (spendWithoutAsking) expect(phase).not.toBe('confirm')
      else expect(phase).toBe('confirm')
    } finally {
      useTurboCodeChatStore.setState({ admission: undefined } as never)
      flushSync(() => root.unmount())
      setup.renderer.destroy()
      globalThis.fetch = realFetch
    }
  },
)
