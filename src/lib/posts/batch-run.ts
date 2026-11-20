import { judgeBatchLayout, type RefusedMove } from '@/lib/posts/batch-layout';

/**
 * The order a batch of schedule changes runs in, and which of its posts are on
 * the move: the REST batches' port of the agent service's `_BatchPlan` and
 * `_run_batch` (`agent-service/app/mcp/server.py`), so
 * `POST /api/v1/posts/schedule` and `PATCH /api/v1/posts` are held to the
 * same final layout as `schedule_post(schedules)` and `update_post(updates)`
 * (#3096). `batch-run.test.ts` pins the order to the agent's rules.
 *
 * Two parts. The posts that move off a scheduled time go in an order that
 * never crosses one still waiting: whatever leaves its account or its queue
 * first, then later moves latest-first, then earlier moves earliest-first,
 * then everything else (drafts being scheduled, text edits, `next_slot`) in
 * the order given. And each entry is told the posts still to move after it
 * (`movingPostIds`), whose current times the commit leaves out of its gap and
 * daily-cap checks; each of those is checked at its new time on its own turn.
 * That holds while every move goes through; for the one refused in the
 * middle, which stays where it was, the moves still to make are checked as
 * one final layout first (`judgeBatchLayout`), and one that would end up too
 * close to a post staying put is refused, not made.
 */

type Json = Record<string, unknown>;

/** One entry of a batch, as the plan needs it. */
export interface BatchEntry {
  postId: string;
  /** The post as stored, or undefined when the caller has no such post. */
  post: Json | undefined;
  /** The time asked for: an ISO time. Undefined for none, or for `next_slot`. */
  scheduledFor?: string;
  /** Back to draft, or to another account: off this account's queue altogether. */
  leavesQueue?: boolean;
}

const millis = (value: unknown): number | null => {
  const date = (value as { toDate?: () => Date } | undefined)?.toDate?.() ?? value;
  if (date instanceof Date) return Number.isNaN(date.getTime()) ? null : date.getTime();
  if (typeof date === 'string') {
    const parsed = new Date(date).getTime();
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
};

export class BatchPlan {
  constructor(
    /** The indexes of the entries, in the order they run. */
    readonly order: number[],
    private readonly ids: string[],
    private readonly moving: Set<number>,
    private readonly targets: Map<number, string>,
  ) {}

  isMoving(index: number): boolean {
    return this.moving.has(index);
  }

  /** *index* no longer moves (refused): its post counts at its current time. */
  drop(index: number): void {
    this.moving.delete(index);
  }

  postId(index: number): string {
    return this.ids[index];
  }

  /** `{postId, scheduledFor}` of the moves among *indexes*, in that order. */
  moves(indexes: number[]): Array<{ postId: string; scheduledFor: string }> {
    return indexes.filter((i) => this.moving.has(i)).map((i) => ({ postId: this.ids[i], scheduledFor: this.targets.get(i)! }));
  }

  /** The post ids of moves that run after *index*, without its own post. */
  movingAfter(index: number): string[] {
    const later = this.order.slice(this.order.indexOf(index) + 1);
    const ids = new Set(later.filter((j) => this.moving.has(j)).map((j) => this.ids[j]));
    ids.delete(this.ids[index]);
    return [...ids].sort();
  }
}

export function planBatch(entries: BatchEntry[]): BatchPlan {
  const moving = new Set<number>();
  const targets = new Map<number, string>();
  const keys: Array<[number, number]> = entries.map((entry, i) => {
    const old = entry.post?.status === 'scheduled' ? millis(entry.post.scheduledFor) : null;
    const next = entry.scheduledFor ? millis(entry.scheduledFor) : null;
    if (old === null) return [3, 0];
    // Off this account's queue altogether: first, so nothing waits on it.
    if (entry.leavesQueue) return [0, 0];
    if (next === null || next === old) return [3, 0];
    moving.add(i);
    targets.set(i, new Date(next).toISOString());
    return next > old ? [1, -next] : [2, next];
  });
  const order = entries
    .map((_, i) => i)
    .sort((a, b) => keys[a][0] - keys[b][0] || keys[a][1] - keys[b][1] || a - b);
  return new BatchPlan(order, entries.map((entry) => entry.postId), moving, targets);
}

/** What one entry's run answers: its row, and whether its change was made. */
export interface EntryOutcome<Row> {
  row: Row;
  done: boolean;
}

/**
 * Run the entries in the plan's order; rows come back in the order given.
 *
 * Before the first move is made (after the entries leaving the queue, which
 * run first), and again after one fails on its own, the moves still to make
 * are checked as one final layout. *runEntry* makes one entry's change, told
 * the posts that move after it; *refusedRow* words a move the layout refuses.
 * If the layout cannot be read the batch runs on: each move is still checked
 * by its own commit (*onLayoutError* reports it).
 */
export async function runBatch<Row>(
  entries: BatchEntry[],
  plan: BatchPlan,
  runEntry: (index: number, movingAfter: string[]) => Promise<EntryOutcome<Row>>,
  refusedRow: (index: number, refused: RefusedMove) => Row,
  onLayoutError: (error: unknown) => Promise<void> | void = () => undefined,
): Promise<Row[]> {
  const rows: Array<Row | undefined> = new Array(entries.length).fill(undefined);
  const staying: string[] = [];

  const preflight = async (indexes: number[]): Promise<void> => {
    const moves = plan.moves(indexes);
    if (!moves.length) return;
    // A layout is one workspace's: the REST batches may name posts of several.
    const byWorkspace = new Map<string, Array<{ postId: string; scheduledFor: string }>>();
    for (const i of indexes) {
      if (!plan.isMoving(i)) continue;
      const workspaceId = String(entries[i].post?.workspaceId ?? '');
      if (!workspaceId) continue;
      const move = moves.find((m) => m.postId === plan.postId(i))!;
      byWorkspace.set(workspaceId, [...(byWorkspace.get(workspaceId) ?? []), move]);
    }
    const refused = new Map<string, RefusedMove>();
    for (const [workspaceId, workspaceMoves] of byWorkspace) {
      try {
        for (const move of await judgeBatchLayout(workspaceId, workspaceMoves, [...staying])) refused.set(move.postId, move);
      } catch (error) {
        // error-reporting: log-only — the caller's `onLayoutError` reports it; the batch
        // runs on, and each move is still checked by its own commit.
        await onLayoutError(error);
      }
    }
    for (const i of indexes) {
      const hit = plan.isMoving(i) ? refused.get(plan.postId(i)) : undefined;
      if (!hit || rows[i] !== undefined) continue;
      rows[i] = refusedRow(i, hit);
      plan.drop(i);
      staying.push(plan.postId(i));
    }
  };

  let checked = false;
  for (const [pos, i] of plan.order.entries()) {
    if (!checked && plan.isMoving(i)) {
      // After the entries leaving the queue (they run first and free their
      // slots), before the first move.
      checked = true;
      const rest = plan.order.slice(pos);
      if (plan.moves(rest).length > 1) await preflight(rest);
    }
    if (rows[i] !== undefined) continue;
    const wasMoving = plan.isMoving(i);
    const outcome = await runEntry(i, plan.movingAfter(i));
    rows[i] = outcome.row;
    if (wasMoving && !outcome.done) {
      plan.drop(i);
      staying.push(plan.postId(i));
      await preflight(plan.order.slice(pos + 1).filter((j) => rows[j] === undefined));
    }
  }
  return rows as Row[];
}
