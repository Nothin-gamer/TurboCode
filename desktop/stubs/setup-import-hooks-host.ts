/**
 * Desktop has no hosted hooks store. Setup scanning reads hook files only to list
 * them as unavailable, so the hosted hook schema is replaced with a pass-through
 * during the desktop build.
 */
export const hookAddInput = {
  parse: (value: unknown) => value,
}
