/**
 * How far ahead a post can be scheduled.
 *
 * Free schedules up to `MAX_SCHEDULE_DAYS` ahead; every paid plan schedules
 * any time (`scheduleAheadDays: null` in `plans.json`, resolved per owner by
 * `ownerScheduleAheadDays`). This number is therefore Free's window, and the
 * one public pages quote for it.
 *
 * Cloud Tasks will not accept a task more than 30 days out, so a post further
 * away than `TASK_DEFER_DAYS` is stored as scheduled with no task yet
 * (`cloudTaskName` = `deferred:<postId>`), and the hourly cron mints its task
 * once it comes within range (`mintDueDeferredTasks`).
 *
 * Its own module, with no imports, so pages that only state the window (the
 * socials landing pages) can read it without pulling `create-posts.ts` and
 * the Firebase admin SDK into their bundle.
 */
export const MAX_SCHEDULE_DAYS = 30;

/**
 * A post further ahead than this gets its Cloud Task later. Two days short of
 * Cloud Tasks' 30-day limit, so an hourly cron that misses runs for a day
 * still mints every task in time.
 */
export const TASK_DEFER_DAYS = 28;

/** `cloudTaskName` of a scheduled post whose task is not created yet. */
export const DEFERRED_TASK_PREFIX = 'deferred:';

export function isDeferredTaskName(name: unknown): boolean {
  return typeof name === 'string' && name.startsWith(DEFERRED_TASK_PREFIX);
}

/**
 * Whether a date picker offers `day`: not before today and, with a known
 * window (`aheadDays`, the plan's `scheduleAheadDays`), not past it. `null`
 * is any time: a paid plan, or a plan the browser cannot read, which the
 * server still checks (#3591).
 */
export function isPickableDay(day: Date, aheadDays: number | null, now: Date = new Date()): boolean {
  const start = new Date(day);
  start.setHours(0, 0, 0, 0);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  if (start < today) return false;
  if (aheadDays === null) return true;
  const last = new Date(today);
  last.setDate(last.getDate() + aheadDays);
  return start <= last;
}

/** Whether a post at `at` is too far out for Cloud Tasks today. */
export function needsDeferredTask(at: Date, now: Date = new Date()): boolean {
  return at.getTime() - now.getTime() > TASK_DEFER_DAYS * 24 * 60 * 60 * 1000;
}
