/**
 * Members plus pending invites, per workspace. Its own module so the Settings
 * page can print "3 of 10 seats" without importing the server-side invites
 * code (`invites.ts` enforces it).
 */
export const MAX_WORKSPACE_SEATS = 10
