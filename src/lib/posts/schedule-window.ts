/**
 * Cloud Tasks will not accept a task more than 30 days out, so neither can we.
 *
 * Its own module, with no imports, so pages that only state the window (the
 * socials landing pages) can read it without pulling `create-posts.ts` and
 * the Firebase admin SDK into their bundle.
 */
export const MAX_SCHEDULE_DAYS = 30;
