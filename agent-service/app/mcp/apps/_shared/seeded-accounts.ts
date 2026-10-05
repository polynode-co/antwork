// Social accounts seeded from the tool result that opened this iframe.
//
// The calendar and posts-table apps each called `list_social_accounts` on
// mount to populate their platform pickers. Together with the workspace
// much of it repeating within five seconds — because every iframe is
// its own document, so no in-page cache can span them.
//
// Workspace-scoped tool results now carry `workspaceAccounts`, so the common
// path needs no call at all. The server only attaches it when the request had
// already loaded accounts for its own work, so this never costs a read that
// wasn't already owed — which also means the seed is best-effort and callers
// must keep their own fetch as the fallback.
//
// Deliberately NOT used by connections-panel: it polls for live connect /
// disconnect status, where a seeded snapshot would show stale state.

import { observeToolResult } from "./ui-bridge";

/** Lean shape the server ships — no tokens, no avatars. */
export interface SeededAccount {
  id?: string;
  platform?: string;
  accountName?: string;
  isActive?: boolean;
}

let _seeded: SeededAccount[] | null = null;
// Whether the launching tool result has arrived at all, with or without
// accounts. Once it has, there is nothing left to wait for.
let _resultSeen = false;
const _waiters: Array<(accounts: SeededAccount[] | null) => void> = [];

function readPayload(params: unknown): Record<string, unknown> {
  const p = params as
    | { structuredContent?: unknown; content?: Array<{ type: string; text?: string }> }
    | undefined;
  const sc = p?.structuredContent;
  if (sc && typeof sc === "object") return sc as Record<string, unknown>;
  const tc = p?.content?.find((c) => c.type === "text");
  if (tc?.text) {
    try {
      const parsed = JSON.parse(tc.text);
      if (parsed && typeof parsed === "object") return parsed as Record<string, unknown>;
    } catch {
      // error-reporting: log-only — this probes a text block that may or may
      // not be JSON. A parse failure is the normal negative case, not a defect.
    }
  }
  return {};
}

observeToolResult((params) => {
  try {
    const accounts = readPayload(params)["workspaceAccounts"];
    if (Array.isArray(accounts)) _seeded = accounts as SeededAccount[];
  } catch {
    // error-reporting: log-only — a malformed tool result must never break the
    // iframe; the panel falls back to fetching accounts itself.
  }
  // Resolve on the result itself, seeded or not: a result without accounts
  // means "fetch now", and waiting out the timeout would only delay that.
  _resultSeen = true;
  while (_waiters.length) _waiters.shift()?.(_seeded);
});

/** Accounts seeded so far, or null if the result carried none. */
export function peekSeededAccounts(): SeededAccount[] | null {
  return _seeded;
}

/**
 * Resolve with the seeded accounts once the launching tool result arrives, or
 * null if it carried none or never came within `timeoutMs`.
 *
 * Waits for the RESULT, not a fixed beat. The host pushes it only after the
 * `ui/initialize` handshake, which takes longer than the 250ms this used to
 * allow — so the timeout won every time and each posts-table / calendar mount
 * fetched `list_social_accounts` anyway, again and again from one user's
 * `create_campaign` results (2026-10), the seed sitting unread
 * in every one. The long timeout is only the fallback for a host that never
 * sends a result. Callers treat null as "seed unavailable" and fetch.
 */
export function awaitSeededAccounts(timeoutMs = 5000): Promise<SeededAccount[] | null> {
  if (_seeded || _resultSeen) return Promise.resolve(_seeded);
  return new Promise((resolve) => {
    let done = false;
    const finish = (v: SeededAccount[] | null) => {
      if (done) return;
      done = true;
      resolve(v);
    };
    _waiters.push(finish);
    setTimeout(() => finish(null), timeoutMs);
  });
}
