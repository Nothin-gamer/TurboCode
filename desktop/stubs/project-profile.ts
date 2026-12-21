/**
 * Project profiles are sent to the hosted service. Desktop runs with a direct
 * provider and report no project profile, so this path is replaced with no-ops.
 */
export async function resolveProjectKey(_params: {
  projectKey?: string
  cwd?: string
  readFile: (filePath: string) => Promise<string>
}): Promise<string | undefined> {
  return undefined
}

export function projectProfileSurface(_metadata: Record<string, string> | undefined): string {
  return 'desktop'
}

export function createProjectProfileClient(_params: {
  apiKey: string
  userId?: string
  projectKey: string
  surface: string
}): {
  getProjectProfile: () => Promise<null>
  reportProjectProfile: () => Promise<boolean>
} {
  return {
    getProjectProfile: async () => null,
    reportProjectProfile: async () => false,
  }
}
