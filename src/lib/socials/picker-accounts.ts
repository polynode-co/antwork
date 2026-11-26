/**
 * What an account picker's accounts route sends the browser for each account
 * in the `oauth_sessions` document: the row it draws, nothing else (#3456).
 *
 * The session's accounts are the server's copy, and Facebook's carry each
 * Page's access token, which `facebook/select` reads from the session when the
 * person connects. The routes used to return them whole, so every Page token
 * reached the browser. An allowlist, not a denylist, so a token field a
 * callback adds later stays on the server too.
 *
 * The pickers (`account-picker-modal.tsx`, `client-account-picker.tsx`) read
 * these five fields; `id` is a string because LinkedIn's and Facebook's can
 * arrive as numbers.
 */
export interface PickerAccountForBrowser {
  id: string;
  name: string;
  handle?: string;
  type: string;
  profileImageUrl?: string | null;
}

export function pickerAccountsForBrowser(accounts: unknown): PickerAccountForBrowser[] {
  if (!Array.isArray(accounts)) return [];
  return accounts.map((account: Record<string, unknown>) => ({
    id: String(account.id),
    name: account.name as string,
    ...(typeof account.handle === 'string' ? { handle: account.handle } : {}),
    type: account.type as string,
    ...(account.profileImageUrl !== undefined ? { profileImageUrl: account.profileImageUrl as string | null } : {}),
  }));
}
