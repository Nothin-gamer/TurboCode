/**
 * CLI environment helper for dependency injection.
 *
 * This module provides CLI-specific env helpers that extend the base
 * process env with CLI-specific vars for terminal/IDE detection.
 */

import { getBaseEnv } from '@turbocode/common/env-process'

import type { CliEnv } from '../types/env'

/**
 * Get CLI environment values.
 * Composes from getBaseEnv() + CLI-specific vars.
 */
export const getCliEnv = (): CliEnv => ({
  ...getBaseEnv(),

  // Windows system paths
  SystemRoot: process.env.SystemRoot,

  // Display server detection (Linux headless check)
  DISPLAY: process.env.DISPLAY,
  WAYLAND_DISPLAY: process.env.WAYLAND_DISPLAY,

  // Terminal detection (for tmux/screen passthrough)
  TERM: process.env.TERM,
  TMUX: process.env.TMUX,
  STY: process.env.STY,
  // Per-terminal theme fallbacks (terminal-color-detection.ts)
  TERM_PROGRAM_VERSION: process.env.TERM_PROGRAM_VERSION,
  XTERM_VERSION: process.env.XTERM_VERSION,

  // SSH/remote session detection
  SSH_CLIENT: process.env.SSH_CLIENT,
  SSH_TTY: process.env.SSH_TTY,
  SSH_CONNECTION: process.env.SSH_CONNECTION,
  CODESPACES: process.env.CODESPACES,
  GITPOD_WORKSPACE_ID: process.env.GITPOD_WORKSPACE_ID,
  CLOUD_SHELL: process.env.CLOUD_SHELL,
  CODER: process.env.CODER,
  WSL_DISTRO_NAME: process.env.WSL_DISTRO_NAME,

  // Where Bun extracts embedded native libraries (the terminal renderer)
  BUN_TMPDIR: process.env.BUN_TMPDIR,

  // Terminal detection
  KITTY_WINDOW_ID: process.env.KITTY_WINDOW_ID,
  SIXEL_SUPPORT: process.env.SIXEL_SUPPORT,
  ZED_NODE_ENV: process.env.ZED_NODE_ENV,
  ZED_TERM: process.env.ZED_TERM,
  ZED_SHELL: process.env.ZED_SHELL,
  COLORTERM: process.env.COLORTERM,

  // VS Code family detection
  VSCODE_THEME_KIND: process.env.VSCODE_THEME_KIND,
  VSCODE_COLOR_THEME_KIND: process.env.VSCODE_COLOR_THEME_KIND,
  VSCODE_GIT_IPC_HANDLE: process.env.VSCODE_GIT_IPC_HANDLE,
  VSCODE_PID: process.env.VSCODE_PID,
  VSCODE_CWD: process.env.VSCODE_CWD,
  VSCODE_NLS_CONFIG: process.env.VSCODE_NLS_CONFIG,

  // Cursor editor detection
  CURSOR_PORT: process.env.CURSOR_PORT,
  CURSOR: process.env.CURSOR,

  // JetBrains IDE detection
  JETBRAINS_REMOTE_RUN: process.env.JETBRAINS_REMOTE_RUN,
  IDEA_INITIAL_DIRECTORY: process.env.IDEA_INITIAL_DIRECTORY,
  IDE_CONFIG_DIR: process.env.IDE_CONFIG_DIR,
  JB_IDE_CONFIG_DIR: process.env.JB_IDE_CONFIG_DIR,

  // Editor preferences
  VISUAL: process.env.VISUAL,
  EDITOR: process.env.EDITOR,
  TURBOCODE_CLI_EDITOR: process.env.TURBOCODE_CLI_EDITOR,
  TURBOCODE_EDITOR: process.env.TURBOCODE_EDITOR,

  // Theme preferences
  OPEN_TUI_THEME: process.env.OPEN_TUI_THEME,
  OPENTUI_THEME: process.env.OPENTUI_THEME,

  // Binary build configuration
  TURBOCODE_IS_BINARY: process.env.TURBOCODE_IS_BINARY,
  TURBOCODE_CLI_VERSION: process.env.TURBOCODE_CLI_VERSION,
  TURBOCODE_CLI_TARGET: process.env.TURBOCODE_CLI_TARGET,
  TURBOCODE_LOCAL_BUILD: process.env.TURBOCODE_LOCAL_BUILD,
  TURBOCODE_RG_PATH: process.env.TURBOCODE_RG_PATH,
  TURBOCODE_TRUSTED_AGENT_PUBLISHERS:
    process.env.TURBOCODE_TRUSTED_AGENT_PUBLISHERS,
  TURBOCODE_SCROLL_MULTIPLIER: process.env.TURBOCODE_SCROLL_MULTIPLIER,
  TURBOCODE_PERF_TEST: process.env.TURBOCODE_PERF_TEST,
  TURBOCODE_TRACE: process.env.TURBOCODE_TRACE,
  TURBOCODE_LAUNCHER_PID: process.env.TURBOCODE_LAUNCHER_PID,
  TURBOCODE_LAUNCHER_VERSION: process.env.TURBOCODE_LAUNCHER_VERSION,
  TURBOCODE_SHIP_LOGS: process.env.TURBOCODE_SHIP_LOGS,
  TURBOCODE_NO_TERMINAL_WATCHDOG: process.env.TURBOCODE_NO_TERMINAL_WATCHDOG,
  TURBOCODE_TRUST_AGENT_DIRS: process.env.TURBOCODE_TRUST_AGENT_DIRS,
  TURBOCODE_MODE: process.env.TURBOCODE_MODE,
  TURBOCODE_CONFIG_DIR: process.env.TURBOCODE_CONFIG_DIR,
  // `bun run dev:agentic-ads cli` only: force one LOCAL campaign on the offer
  // route. Honoured only by a backend whose own environment names the same
  // campaign (`common/src/ads/local-agentic-test.ts`).
  TEST_AGENTIC_ADS: process.env.TEST_AGENTIC_ADS,
  TEST_AGENTIC_ADS_CAMPAIGN: process.env.TEST_AGENTIC_ADS_CAMPAIGN,

  TZ: process.env.TZ,
  HTTPS_PROXY: process.env.HTTPS_PROXY,
  https_proxy: process.env.https_proxy,
  HTTP_PROXY: process.env.HTTP_PROXY,
  http_proxy: process.env.http_proxy,
  ALL_PROXY: process.env.ALL_PROXY,
  all_proxy: process.env.all_proxy,
  NODE_TLS_REJECT_UNAUTHORIZED: process.env.NODE_TLS_REJECT_UNAUTHORIZED,
  NODE_EXTRA_CA_CERTS: process.env.NODE_EXTRA_CA_CERTS,
})

/**
 * Get the raw system process.env object.
 * Use this when you need to pass the full environment to subprocesses
 * or when you need to set environment variables at runtime.
 */
export const getSystemProcessEnv = (): NodeJS.ProcessEnv => process.env
