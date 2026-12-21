/**
 * Desktop runs report no git identity to any host, so nothing is read from the
 * repository's git config or remotes.
 */
export const SEND_GIT_IDENTITY = false

export type GitIdentity = {
  remote_host?: string
  remote_owner?: string
  email_domain?: string
}

export function buildGitIdentity(_input: {
  remoteUrl?: string | null
  email?: string | null
}): GitIdentity | undefined {
  return undefined
}
