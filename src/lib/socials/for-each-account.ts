import { createSemaphore } from '@/lib/semaphore';

/** Accounts worked on at once across every platform. */
export const ACCOUNT_CONCURRENCY = 10;

/**
 * Accounts of one platform worked on at once. Two unless the platform counts
 * its quota per connected account (or, on YouTube, gives the app a per-minute
 * quota far above this), where more at once cannot reach an app-wide limit.
 * It changes how fast the calls happen, never how many there are.
 */
const PLATFORM_CONCURRENCY: Record<string, number> = { youtube: 5, instagram: 5, threads: 5, facebook: 5 };
const DEFAULT_PLATFORM_CONCURRENCY = 2;

export const platformConcurrency = (platform: string): number =>
  PLATFORM_CONCURRENCY[platform] ?? DEFAULT_PLATFORM_CONCURRENCY;

/**
 * Run `work` once for every item, a few at a time, bounded per platform and
 * overall. One item failing does not stop the others: everything has settled
 * when this resolves, and what was thrown is returned for the caller to judge.
 */
export async function forEachAccount<T extends { platform: string }>(
  items: readonly T[],
  work: (item: T) => Promise<void>,
): Promise<unknown[]> {
  const queues = new Map<string, T[]>();
  for (const item of items) {
    const queue = queues.get(item.platform);
    if (queue) queue.push(item);
    else queues.set(item.platform, [item]);
  }

  const errors: unknown[] = [];
  const overall = createSemaphore(ACCOUNT_CONCURRENCY);
  const worker = async (queue: T[]) => {
    for (let item = queue.shift(); item; item = queue.shift()) {
      await overall.acquire();
      try {
        await work(item);
      } catch (error) {
        // error-reporting: log-only — handed back to the caller, which reports it
        errors.push(error);
      } finally {
        overall.release();
      }
    }
  };
  await Promise.all(
    [...queues.entries()].flatMap(([platform, queue]) =>
      Array.from({ length: platformConcurrency(platform) }, () => worker(queue)),
    ),
  );
  return errors;
}
