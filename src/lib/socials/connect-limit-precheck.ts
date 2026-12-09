import { NextResponse } from 'next/server';
import { connectActorId } from '@/lib/client-links/actor';
import {
  checkSocialAccountLimit,
  isAccountPaymentRequired,
  isSocialAccountLimitReached,
} from '@/lib/quota-helpers';
import { captureSocialConnectFailed } from '@/lib/social-connect-analytics';
import type { ConnectPrincipal } from '@/lib/socials/connect-auth';
import type { ConnectDevice } from '@/lib/socials/connect-device';
import { connectOriginFor, markConnectOrigin } from '@/lib/socials/connect-origin';
import { workspaceBillingOwner } from '@/lib/workspace-access';

/**
 * The account-limit refusal, asked BEFORE the provider rather than after it.
 *
 * Every callback already enforces the limit, but only once the user has been
 * through the provider's whole login and consent. On 2026-11-07 a trial user
 * at their limit went through Facebook's four times in three minutes, was
 * refused each time on the way back, and freed a slot by trial and error. The
 * only earlier check was a hand-rolled one on `onboarding=true` connects that
 * counted the workspace's active accounts against a hardcoded 5, which was
 * not the limit any plan has.
 *
 * So each `/api/socials/<platform>/connect` route asks the real rule
 * (`checkSocialAccountLimit`, against the workspace's billing owner, with the
 * member or client link as the actor) for ONE more account, before it
 * redirects anywhere or shows a credentials form. One is the right question
 * for every platform: a picker platform (Facebook Pages, LinkedIn orgs,
 * YouTube channels, Google Business locations, Instagram via Unified Login)
 * can still exceed the allowance by more than one, and its post-OAuth check
 * stays to catch that. This refuses only when there is no room at all.
 *
 *  - A reconnect (`reauthenticate=true`) adds no account and is never asked.
 *  - A purchase (`AccountPaymentRequiredError`: per-account billing past the
 *    allowance) is let through, so the callback's existing checkout runs.
 *    Agency's billed extras never throw at all.
 *  - A refusal (plan limit, self-serve ceiling, a member past the owner's free
 *    accounts) redirects exactly as the callback would: Connections with the
 *    error's own `?error=` code, carrying the connect-origin cookie so a chat
 *    or client-link connect lands where it would have. `social_connect_failed`
 *    gets `refused_before_oauth: true` to tell it from the callback's.
 *    `social_connect_started` is not emitted: the attempt never reached a
 *    provider, which is the denominator that event exists for.
 *  - Anything else fails open (log tier): the callback still enforces it.
 *
 * Returns the refusal to send, or null to carry on with the connect.
 */
export async function refuseConnectAtAccountLimit(args: {
  principal: ConnectPrincipal;
  platform: string;
  searchParams: URLSearchParams;
  /** Instagram and Facebook: the request's device, for the refusal's `social_connect_failed`. */
  device?: ConnectDevice | null;
}): Promise<NextResponse | null> {
  const { principal, platform, searchParams } = args;
  if (searchParams.get('reauthenticate') === 'true') return null;
  const { workspaceId, clientLinkId, surface } = principal;
  try {
    // The same two ids the callback resolves from its state.
    const actorId = connectActorId({ userId: principal.userId, clientLinkId });
    const ownerId = await workspaceBillingOwner(workspaceId, actorId);
    try {
      await checkSocialAccountLimit(ownerId, 1, platform, actorId, { preflight: true });
      return null;
    } catch (limitError) {
      // error-reporting: log-only — a purchase or a plan refusal is a product
      // outcome, not a defect; anything else is handled below.
      if (isAccountPaymentRequired(limitError)) return null;
      if (!isSocialAccountLimitReached(limitError)) throw limitError;
      await captureSocialConnectFailed({
        userId: ownerId,
        workspaceId,
        platform,
        reason: 'account_limit_reached',
        refusedBeforeOauth: true,
        device: args.device,
      });
      return markConnectOrigin(
        NextResponse.redirect(
          `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=${limitError.code}`
        ),
        connectOriginFor(surface, searchParams)
      );
    }
  } catch (error) {
    // error-reporting: log-only — an advisory pre-check that fails open; the
    // callback enforces the limit again with the account in hand.
    console.warn(`[connect-limit-precheck] ${platform} pre-check failed, continuing`, error);
    return null;
  }
}
