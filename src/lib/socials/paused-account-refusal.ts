import { isPausedAccount } from '@/lib/socials/billable-account';

/**
 * The answer for drafting on an account paused above the owner's plan limit.
 *
 * A paused account is connected but not active, so the drafting lookups read it
 * as missing and said "not found, or it has been disconnected" (2026-11-12: a
 * trial ended, its YouTube account was paused, and two create_post calls got
 * that answer before the user found the picker on their own). It is not gone:
 * the owner chooses which accounts stay active, or upgrades.
 */
export interface PausedAccountRefusal {
  error: 'account_paused';
  message: string;
  chooseActiveUrl: string;
}

export function pausedAccountRefusal(
  account: Record<string, unknown> | null | undefined,
  workspaceId: string
): PausedAccountRefusal | null {
  if (!account || account.workspaceId !== workspaceId || !isPausedAccount(account)) return null;
  const base = (process.env.APP_URL || 'https://antwork.io').replace(/\/+$/, '');
  const platform = typeof account.platform === 'string' && account.platform ? `${account.platform} ` : '';
  return {
    error: 'account_paused',
    message:
      `This ${platform}account is paused because the owner's plan includes fewer accounts than are connected. ` +
      'It stays connected but cannot post. The workspace owner chooses which accounts stay active at ' +
      'chooseActiveUrl (no disconnect needed), or upgrades. There is no tool for it.',
    chooseActiveUrl: `${base}/workspace/${workspaceId}/connections?choose=active`,
  };
}
