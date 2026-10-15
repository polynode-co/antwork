/**
 * Where AuthGuard sends a user it will not let through, and — the part that
 * matters — how often.
 *
 * This lives outside the guard component so it can be tested without a DOM.
 * The rule it encodes is not obvious from the call site, and getting it wrong
 * cost a redirect loop that took down whatever page the user landed on.
 */

export type AuthStatus =
  | 'loading'
  | 'not_authenticated'
  | 'email_not_verified'
  | 'payment_required'
  | 'subscription_expired'
  | 'subscription_past_due'
  | 'subscription_error'
  // Signed in, profile unreadable because Firestore is unreachable. Never a
  // redirect: sending this user to /login is the bug it exists to prevent.
  | 'profile_unavailable'
  | 'authorized';

export const REDIRECT_MAP: Partial<Record<AuthStatus, string>> = {
  not_authenticated: '/login',
  email_not_verified: '/login',
  // payment_required → /home, not /workspace/new. /home checks whether the
  // user already has a workspace and routes them to it (free-plan users have
  // no Stripe subscription but still own a workspace and should land in the
  // inspector, not the workspace-creation form).
  payment_required: '/home',
  subscription_expired: '/billing',
  subscription_past_due: '/billing',
};

export interface RedirectDecision {
  /** Push this now, or null to do nothing. */
  redirectTo: string | null;
  /** What the caller should remember it has pushed. Carry this back in. */
  remember: string | null;
}

/**
 * Decide whether this pass should navigate.
 *
 * The guard's effect depends on the router, and next-intl rebuilds its router
 * object whenever the pathname changes
 * (`useMemo(..., [curLocale, nextPathname, router])`). So a push *changes the
 * dependency that triggered it*: navigation starts, the pathname changes, the
 * router identity changes, the effect re-runs — and the status is still
 * `not_authenticated`, because the guard stays mounted through the transition.
 * Left unguarded that pushes again, and again. One visit to a protected route
 * sent three consecutive requests to /login, and the nested updates tripped
 * React's "Maximum update depth exceeded" in whatever the destination page was
 * rendering.
 *
 * So: at most one push per decision. `remember` clears when the status stops
 * asking for a redirect, so a genuine later one — a session expiring
 * mid-visit — still fires.
 */
export function resolveRedirect(
  status: AuthStatus,
  alreadyRedirectedTo: string | null
): RedirectDecision {
  const target = REDIRECT_MAP[status];

  if (!target) {
    // `loading` is not a decision, it is the absence of one, and it recurs —
    // auth re-resolving or a background subscription refetch flips it back on
    // mid-transition. Forgetting there would re-arm the redirect and push a
    // second time, which is the bug in miniature. Only a status that actually
    // lets the user through clears the memo.
    return {
      redirectTo: null,
      remember: status === 'loading' ? alreadyRedirectedTo : null,
    };
  }

  if (alreadyRedirectedTo === target) return { redirectTo: null, remember: target };

  return { redirectTo: target, remember: target };
}

/**
 * The guard's /login redirect, carrying the page the visitor asked for.
 *
 * It used to push a bare `/login`, so every deep link opened signed out lost
 * its destination: the consent page's first-account tab (`/es/home?setup=…`)
 * landed on Connections instead of the step (2026-10-13), and the lifecycle
 * emails' `/home?to=posts` links landed on the default page. `currentPath` is
 * the browser's own path + query, locale prefix included, so `/login` and
 * `/auth/finish` can send the user back in the language they were reading
 * (see `splitLocalePrefix`).
 */
export function withReturnUrl(target: string, currentPath: string | null | undefined): string {
  if (target !== '/login' || !currentPath || !currentPath.startsWith('/')) return target;
  // Never point /login back at itself.
  if (/^\/(?:[a-z]{2}\/)?login(?:[/?#]|$)/.test(currentPath)) return target;
  return `${target}?returnUrl=${encodeURIComponent(currentPath)}`;
}
