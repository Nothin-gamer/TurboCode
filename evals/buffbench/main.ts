import path from 'path'

import { runBuffBench } from './run-buffbench'

async function main() {
  const saveTraces = process.argv.includes('--save-traces')

  // Compare TurboCode agents against external CLI agents
  // Use 'external:claude' for Claude Code CLI
  // Use 'external:codex' for OpenAI Codex CLI
  // Use 'external:opencode' for OpenCode CLI
  await runBuffBench({
    sandbox: process.argv.includes('--freestyle') ? 'freestyle' : 'local',
    evalDataPaths: [path.join(__dirname, 'eval-turbocode.json')],
    agents: ['base2-free-evals'],
    taskConcurrency: 6,
    saveTraces,
  })

  process.exit(0)
}

if (import.meta.main) {
  main().catch((error) => {
    console.error('Error running example:', error)
    process.exit(1)
  })
}
