import os from 'node:os'
import path from 'node:path'

/**
 * The shared runtime keeps its symbol index cache under the same config folder
 * as the command-line client. Reading a hosted account's credentials file is
 * not part of the desktop app, so those helpers return nothing.
 */
export const getConfigDir = (): string => path.join(os.homedir(), '.config', 'manicode')

export const getCredentialsPath = (): string => path.join(getConfigDir(), 'credentials.json')

export const getUserCredentials = (): null => null

export const userFromJson = (_json: string): null => null
