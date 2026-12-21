/**
 * Desktop imports instructions and MCP servers only. Setup scanning still reads
 * skill files from other tools, but this app has no hosted skill library, so the
 * hosted skill schema is replaced with a pass-through during the desktop build.
 */
export const cloudSkillSchema = {
  parse: (value: unknown) => value,
}
