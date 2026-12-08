/** At most this many rows in `SchedulingDemo`: the block has to fit a phone screen. */
export const MAX_DEMO_ROWS = 5;

export const ROW_GAP = 280;
export const FLIP_GAP = 300;

/**
 * When each beat of `SchedulingDemo` happens, in ms from the moment it scrolls
 * in: the agent reads the account, drafts, the rows fill in as drafts one by
 * one, then each turns "Scheduled".
 */
export function demoTimeline(rowCount: number) {
  const read = 250;
  const drafted = 650;
  const rowsFrom = 900;
  const scheduling = rowsFrom + rowCount * ROW_GAP + 300;
  const flipsFrom = scheduling + 250;
  const scheduled = flipsFrom + rowCount * FLIP_GAP + 150;
  return { read, drafted, rowsFrom, scheduling, flipsFrom, scheduled, end: scheduled + 200 };
}
