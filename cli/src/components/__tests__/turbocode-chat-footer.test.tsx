import { beforeAll, expect, test } from 'bun:test'
import { createTestRenderer } from '@opentui/core/testing'
import { createRoot, flushSync } from '@opentui/react'
import { TURBOCODE_GLM_V53_FLASH_MODEL_ID } from '@turbocode/common/constants/turbocode-models'
import { TurboCodeChatFooter } from '../turbocode-chat-footer'
import { initializeThemeStore } from '../../hooks/use-theme'
import { useChatStore } from '../../state/chat-store'
import { useTurboCodeModelStore } from '../../state/turbocode-model-store'
import { useTurboCodeChatStore } from '../../state/turbocode-chat-store'

beforeAll(initializeThemeStore)

test.each([120, 42])(
  'footer reflects model, reasoning and chat name at %s columns',
  async (width) => {
    const previousModel = useTurboCodeModelStore.getState()
    const previousNext = useTurboCodeChatStore.getState().nextModel
    const previousMessages = useChatStore.getState().messages
    const setup = await createTestRenderer({ width, height: 5 })
    const root = createRoot(setup.renderer)
    try {
      useTurboCodeModelStore.setState({
        selectedModel: TURBOCODE_GLM_V53_FLASH_MODEL_ID,
        reasoningEffortByModel: {},
      })
      useTurboCodeChatStore.setState({ nextModel: null })
      useChatStore.setState({ messages: [] })
      flushSync(() =>
        root.render(<TurboCodeChatFooter projectRoot="/tmp/project" />),
      )
      await setup.renderOnce()
      expect(setup.captureCharFrame().replace(/\s+/g, ' ')).toContain('Chat: New chat')
      flushSync(() => {
        useTurboCodeModelStore.setState({
          reasoningEffortByModel: { [TURBOCODE_GLM_V53_FLASH_MODEL_ID]: 'low' },
        })
        useChatStore.setState({
          messages: [
            {
              id: 'first',
              variant: 'user',
              content: 'Build a game',
              timestamp: new Date().toISOString(),
            },
          ],
        })
      })
      await setup.renderOnce()
      const frame = setup.captureCharFrame().replace(/\s+/g, ' ')
      expect(frame).toContain('GLM 5.3 Flash • Low')
      expect(frame).toContain('/tmp/project')
      expect(frame).toContain('Chat: Build a game')
    } finally {
      flushSync(() => root.unmount())
      setup.renderer.destroy()
      useTurboCodeModelStore.setState(previousModel)
      useTurboCodeChatStore.setState({ nextModel: previousNext })
      useChatStore.setState({ messages: previousMessages })
    }
  },
)
