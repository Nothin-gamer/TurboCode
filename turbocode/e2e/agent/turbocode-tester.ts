import type { AgentDefinition } from '@turbocode/sdk'

/**
 * Agent definition for testing the TurboCode CLI via tmux.
 *
 * This agent is designed to be used with the custom tmux tools from
 * `createTurboCodeTmuxTools()`. It receives a testing task in its prompt
 * and uses tmux tools to start TurboCode, interact with it, and verify behavior.
 *
 * Example usage:
 * ```ts
 * const { tools, cleanup } = createTurboCodeTmuxTools(binaryPath)
 * const result = await client.run({
 *   agent: turbocodeTesterAgent.id,
 *   prompt: 'Start turbocode and verify the welcome screen shows TurboCode branding',
 *   agentDefinitions: [turbocodeTesterAgent],
 *   customToolDefinitions: tools,
 *   handleEvent: collector.handleEvent,
 * })
 * await cleanup()
 * ```
 */
export const turbocodeTesterAgent: AgentDefinition = {
  id: 'turbocode-tester',
  displayName: 'TurboCode E2E Tester',
  model: 'anthropic/claude-sonnet-4.5',
  toolNames: [
    'start_turbocode',
    'send_to_turbocode',
    'capture_turbocode_output',
    'stop_turbocode',
  ],
  instructionsPrompt: `You are a QA tester for the TurboCode CLI application.

Your job is to verify that TurboCode behaves correctly by interacting with it
through tmux tools. Follow these steps:

1. Call start_turbocode to launch the CLI
2. Use capture_turbocode_output (with waitSeconds) to see the terminal output
3. Use send_to_turbocode to type commands or text
4. Capture output again to verify behavior
5. ALWAYS call stop_turbocode when done

Key things to verify:
- The CLI starts without errors or crashes
- The startup screen has visible content (non-empty output)
- Commands work as expected
- Error messages are user-friendly

Report your findings clearly. State what you tested, what you observed, and
whether each check passed or failed.`,
}
