import { NextResponse } from 'next/server';
import { captureSocialConnectFailed } from '@/lib/social-connect-analytics';
import { readExpiredConnectState } from '@/lib/socials/oauth-state';
import type { MetaLoginType } from '@/lib/socials/instagram-login-type';

/**
 * What every OAuth callback does with a `state` it will not honour.
 *
 * Two cases that used to look the same, and in two callbacks filed an
 * `$exception` ("Invalid state data") for the first:
 *
 * - **Expired**: a state we signed, back after its lifetime, almost always
 *   someone slow on the provider's login. A product outcome, so it is counted
 *   (`social_connect_failed`, `reason: state_expired`) and the user goes back
 *   to their Connections with "that took too long, try again".
 * - **Invalid**: unsigned or tampered. Refused and counted, with no workspace to
 *   send anyone back to.
 *
 * Neither files an exception: there is no line of our code to change.
 */
export async function respondToBadConnectState(
  platform: string,
  state: string | null | undefined,
  /** Instagram and Facebook only: which Meta flow the expired connect was on. */
  loginType?: MetaLoginType
): Promise<NextResponse> {
  const expired = readExpiredConnectState(state);
  if (expired?.workspaceId && expired.userId) {
    await captureSocialConnectFailed({
      userId: expired.userId,
      workspaceId: expired.workspaceId,
      platform,
      reason: 'state_expired',
      loginType,
    });
    return NextResponse.redirect(
      `${process.env.APP_URL}/workspace/${expired.workspaceId}/connections?error=connect_expired&platform=${platform}`
    );
  }
  await captureSocialConnectFailed({ userId: null, platform, reason: 'state_invalid' });
  return NextResponse.redirect(`${process.env.APP_URL}/home?error=invalid_state`);
}
