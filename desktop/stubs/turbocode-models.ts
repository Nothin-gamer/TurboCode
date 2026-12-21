/**
 * The desktop app asks the user's own provider for models. The only hosted
 * catalog value the shared runtime still reads is this header name, used only
 * by code paths the desktop never takes.
 */
export const TURBOCODE_ACTING_USER_HEADER = 'x-turbocode-acting-user-id'
