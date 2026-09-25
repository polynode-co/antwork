import { getAdminDb } from '@/lib/firebase-admin';
import {
  chosenPinterestBoardId,
  listPinterestBoards,
  NO_PINTEREST_BOARD_MESSAGE,
} from '@/lib/platforms/pinterest/boards';

/**
 * Refuse to schedule or publish a Pinterest post that has nowhere to go.
 *
 * The composer's validation bar already insists on a board, but it is not the
 * only way into `scheduled`: a post drafted over MCP and then scheduled from
 * the Posts list (2026-09-25) never passed through it, and went to Cloud Tasks
 * to fail three times a minute later. This runs where the commitment is made,
 * so every surface gets the same answer before anything is queued.
 *
 * Deliberately narrow in what it refuses:
 *  - a chosen board passes without a Pinterest call;
 *  - otherwise the publisher falls back to the first board, so only an account
 *    with ZERO boards is refused;
 *  - if Pinterest cannot be asked (token, outage) the post is let through. The
 *    publisher repeats the check and refuses it there with the same message,
 *    and blocking a schedule on a transient lookup would be worse than a late
 *    refusal.
 *
 * Returns the user-facing message when the post must be refused, else null.
 */
export async function pinterestBoardBlocker(
  accountId: string,
  platformMetadata: unknown,
): Promise<string | null> {
  if (chosenPinterestBoardId(platformMetadata, accountId)) return null;

  let accessToken: string | undefined;
  try {
    const snap = await getAdminDb().collection('social_accounts').doc(accountId).get();
    accessToken = snap.data()?.accessToken as string | undefined;
  } catch (error) {
    // error-reporting: log-only — this is an early courtesy check; the
    // publisher makes the same decision with its own read.
    console.warn('[pinterest-board-gate] account read failed:', error);
    return null;
  }
  if (!accessToken) return null;

  try {
    const boards = await listPinterestBoards(accessToken);
    return boards.length === 0 ? NO_PINTEREST_BOARD_MESSAGE : null;
  } catch (error) {
    // error-reporting: log-only — Pinterest could not be asked (expired token,
    // outage). Let the post through; the publisher refuses it deterministically
    // if the account really has no boards.
    console.warn('[pinterest-board-gate] boards lookup failed:', error instanceof Error ? error.message : error);
    return null;
  }
}

/** Machine-readable code for every surface that relays the refusal. */
export const PINTEREST_BOARD_REQUIRED = 'pinterest_board_required';
