import { describe, expect, test } from 'bun:test'

describe('turbocode command aliases', () => {
  test.each(['true', 'false'])('model, reasoning and ads commands respect TURBOCODE_MODE=%s', (turbocodeMode) => {
    const slashCommandsUrl = new URL(
      '../../data/slash-commands.ts',
      import.meta.url,
    ).href
    const commandRegistryUrl = new URL(
      '../command-registry.ts',
      import.meta.url,
    ).href

    const result = Bun.spawnSync({
      cmd: [
        'bun',
        '--eval',
        `
          import { SLASH_COMMANDS } from ${JSON.stringify(slashCommandsUrl)}
          import { findCommand } from ${JSON.stringify(commandRegistryUrl)}
          import { useTurboCodeChatStore, openTurboCodeModelPicker } from ${JSON.stringify(new URL('../../state/turbocode-chat-store.ts', import.meta.url).href)}
          import { useTurboCodeModelStore } from ${JSON.stringify(new URL('../../state/turbocode-model-store.ts', import.meta.url).href)}
          import { useTurboCodeSessionStore } from ${JSON.stringify(new URL('../../state/turbocode-session-store.ts', import.meta.url).href)}
          import { getTurboCodeModelDirectory } from ${JSON.stringify(new URL('../../state/turbocode-catalog-store.ts', import.meta.url).href)}
          import assert from 'node:assert/strict'

          // These write adsEnabled to the settings file TurboCode shares
          // (~/.config/manicode). TurboCode always shows ads, so it must not
          // offer a switch it ignores and TurboCode would honour.
          for (const name of ['ads:enable', 'ads:disable']) {
            const isFree = process.env.TURBOCODE_MODE === 'true'
            assert.equal(findCommand(name) === undefined, isFree)
            assert.equal(SLASH_COMMANDS.some(cmd => cmd.id === name), !isFree)
          }

          if (process.env.TURBOCODE_MODE !== 'true') {
            for (const name of ['reasoning', 'effort', 'think']) {
              assert.equal(findCommand(name), undefined)
              assert.equal(SLASH_COMMANDS.some(cmd => cmd.id === name || cmd.aliases?.includes(name)), false)
            }
            process.exit(0)
          }

          const endSession = SLASH_COMMANDS.find((cmd) => cmd.id === 'end-session')
          if (!endSession) throw new Error('end-session slash command missing')
          if (endSession.aliases?.includes('model')) {
            throw new Error('model must not end the session')
          }

          const modelCommand = findCommand('model')
          if (!modelCommand) throw new Error('model command alias missing')
          if (modelCommand.name !== 'model') {
            throw new Error('model must resolve to its own command')
          }

          const model = 'z-ai/glm-5.3-flash'
          const activeModel = 'mimo/mimo-v2.5'
          useTurboCodeModelStore.setState({ selectedModel: activeModel })
          useTurboCodeChatStore.setState({ nextModel: model })
          const directory = getTurboCodeModelDirectory()
          const effortsBefore = useTurboCodeModelStore.getState().reasoningEffortByModel
          const sessionBefore = useTurboCodeSessionStore.getState().session
          let messages = []
          let history = []
          let input
          const params = {
            inputValue: '/reasoning',
            saveToHistory: value => history.push(value),
            setInputValue: value => { input = value },
            setMessages: update => { messages = update(messages) },
            sendMessage: () => { throw new Error('must not send a prompt') },
          }
          const menu = SLASH_COMMANDS.find(cmd => cmd.id === 'reasoning')
          assert.ok(menu)
          assert.deepEqual(menu.aliases, ['effort', 'think'])
          for (const name of ['reasoning', 'effort', 'think']) {
            useTurboCodeChatStore.setState({ pickerOpen: false, pickerInitialView: 'model' })
            const command = findCommand(name)
            assert.equal(command?.name, 'reasoning')
            await command.handler(params, '')
            assert.equal(useTurboCodeChatStore.getState().pickerOpen, true)
            assert.equal(useTurboCodeChatStore.getState().pickerInitialView, 'reasoning')
            assert.equal(useTurboCodeChatStore.getState().nextModel, model)
            assert.equal(useTurboCodeChatStore.getState().admission, null)
            assert.equal(useTurboCodeModelStore.getState().selectedModel, activeModel)
            assert.equal(useTurboCodeModelStore.getState().reasoningEffortByModel, effortsBefore)
            assert.equal(useTurboCodeSessionStore.getState().session, sessionBefore)
          }
          assert.deepEqual(messages, [])
          assert.equal(history.length, 3)
          assert.equal(input.text, '')

          openTurboCodeModelPicker()
          assert.equal(useTurboCodeChatStore.getState().pickerInitialView, 'model')
          useTurboCodeChatStore.setState({ pickerOpen: false, admission: { phase: 'starting', model } })
          await findCommand('reasoning').handler(params, '')
          assert.equal(useTurboCodeChatStore.getState().pickerOpen, false)

          const fixedModel = directory.pickerModels('full', true).find(row => !directory.efforts(row.id)?.length)
          assert.ok(fixedModel, 'fixture needs a model without an effort ladder')
          useTurboCodeChatStore.setState({ admission: null, nextModel: fixedModel.id })
          await findCommand('reasoning').handler(params, '')
          assert.equal(useTurboCodeChatStore.getState().pickerOpen, false)
          assert.ok(JSON.stringify(messages).includes('does not offer adjustable reasoning'))
        `,
      ],
      cwd: process.cwd(),
      env: {
        ...process.env,
        TURBOCODE_MODE: turbocodeMode,
        NODE_ENV: 'test',
        NEXT_PUBLIC_CB_ENVIRONMENT: 'test',
        NEXT_PUBLIC_TURBOCODE_APP_URL: 'https://app.turbocode.test',
        NEXT_PUBLIC_SUPPORT_EMAIL: 'support@turbocode.test',
        NEXT_PUBLIC_POSTHOG_API_KEY: 'phc_test_key',
        NEXT_PUBLIC_POSTHOG_HOST_URL: 'https://posthog.turbocode.test',
        NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: 'pk_test_123',
        NEXT_PUBLIC_STRIPE_CUSTOMER_PORTAL: 'https://stripe.turbocode.test',
        NEXT_PUBLIC_WEB_PORT: '3000',
      },
      stderr: 'pipe',
      stdout: 'pipe',
    })

    const stderr = new TextDecoder().decode(result.stderr)
    expect(result.exitCode, stderr).toBe(0)
  }, 15_000)
})
