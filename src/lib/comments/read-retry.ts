import { isNetworkFailure } from '@/lib/platforms/common/media-file-failure';
import { isCommentsPlatformError } from './types';

/** A short pause, so the second try does not meet the same closing connection. */
const RETRY_DELAY_MS = 250;

function timedOut(error: unknown): boolean {
  return error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
}

/**
 * The connection to the network failed with no answer: `TypeError: fetch
 * failed` over an `ECONNRESET`, a socket closed mid-answer. A network's own
 * refusal is an answer, and a timeout has already used its wait, so neither
 * counts.
 */
export function isDroppedConnection(error: unknown): boolean {
  return !isCommentsPlatformError(error) && !timedOut(error) && isNetworkFailure(error);
}

/**
 * A read, sent once more when its connection drops (#504). For reads only: a
 * reply or a hide whose connection drops may already have reached the
 * network, and sending it again could post it twice.
 */
export async function readWithReconnect<T>(platform: string, read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    // error-reporting: log-only — the read is retried here; a second failure throws to the caller
    if (!isDroppedConnection(error)) throw error;
    console.warn(`[comments] ${platform} connection dropped on a read; reading again`);
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    return read();
  }
}
