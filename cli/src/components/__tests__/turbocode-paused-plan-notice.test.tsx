import { afterEach, beforeAll, expect, spyOn, test } from 'bun:test'
import { createTestRenderer } from '@opentui/core/testing'
import { createRoot, flushSync } from '@opentui/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { freebucksFixture } from '@turbocode/common/testing/turbocode'

import { TurboCodeChatHeader } from '../turbocode-chat-header'
import { turbocodePausedPlanMessage } from '../turbocode-paused-plan-notice'
import { initializeThemeStore } from '../../hooks/use-theme'
import * as auth from '../../utils/auth'

import type { TurboCodeSubscriptionInfo } from '@turbocode/common/types/turbocode-session'
import type { TurboCodeSessionResponse } from '../../types/turbocode-session'

let cleanup: (() => void) | undefined
beforeAll(initializeThemeStore)
afterEach(() => {
  cleanup?.()
  cleanup = undefined
})

const sessionWith = (
  subscription: Partial<TurboCodeSubscriptionInfo> | undefined,
): TurboCodeSessionResponse => ({
  status: 'none',
  accessTier: 'full',
  freebucks: freebucksFixture(25),
  ...(subscription && {
    subscription: { tierId: null, tiers: [], ...subscription },
  }),
})

test('names the paused plan, falling back to the raw id', () => {
  expect(
    turbocodePausedPlanMessage(sessionWith({ paymentFailedTierId: 'starter' })),
  ).toBe(
    'Your Starter plan is paused: the renewal payment failed.',
  )
  expect(
    turbocodePausedPlanMessage(sessionWith({ paymentFailedTierId: 'legacy' })),
  ).toStartWith('Your legacy plan is paused')
})

test('no notice when nothing is paused or the server predates the field', () => {
  expect(turbocodePausedPlanMessage(null)).toBeNull()
  expect(turbocodePausedPlanMessage(sessionWith(undefined))).toBeNull()
  expect(turbocodePausedPlanMessage(sessionWith({ tierId: 'pro' }))).toBeNull()
  expect(
    turbocodePausedPlanMessage(
      sessionWith({ tierId: 'pro', cancelAtPeriodEnd: true }),
    ),
  ).toBeNull()
})

test('the launch panel shows the paused-plan notice with the account link', async () => {
  const token = spyOn(auth, 'getAuthToken').mockReturnValue(undefined)
  const setup = await createTestRenderer({ width: 100, height: 32 })
  const root = createRoot(setup.renderer)
  const queries = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  cleanup = () => {
    flushSync(() => root.unmount())
    queries.clear()
    setup.renderer.destroy()
    token.mockRestore()
  }
  const render = (session: TurboCodeSessionResponse) =>
    flushSync(() =>
      root.render(
        <QueryClientProvider client={queries}>
          <TurboCodeChatHeader projectRoot="/tmp/project" session={session} />
        </QueryClientProvider>,
      ),
    )

  render(sessionWith({ paymentFailedTierId: 'plus' }))
  await setup.renderOnce()
  const paused = setup.captureCharFrame().replace(/\s+/g, ' ')
  expect(paused).toContain(
    'Your Plus plan is paused: the renewal payment failed.',
  )
  expect(paused).toContain(
    'Update your card at turbocode.com/account?tab=subscription',
  )

  render(sessionWith({ tierId: 'plus' }))
  await setup.renderOnce()
  const paid = setup.captureCharFrame()
  expect(paid).not.toContain('is paused')
  expect(paid).not.toContain('tab=subscription')
})
