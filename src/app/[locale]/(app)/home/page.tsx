'use client'

import { useEffect, useRef, useState, Suspense } from 'react';
import { useRouter } from '@/i18n/routing';
import { useSearchParams } from 'next/navigation';
import { useAuth } from '@/components/auth/auth-context';
import { useWorkspace } from '@/contexts/workspace-context';
import { useSubscription } from '@/hooks/use-subscription';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { toast } from 'sonner';
import { reportHandledError } from '@/lib/error-reporting';
import { useTranslations } from 'next-intl';
import { CONNECT_PARAM, parseConnectIntent } from '@/lib/connections/connect-intent';
import { composeTargetFromSearch, composeTargetSearch } from '@/lib/compose/compose-target';
import { SUGGESTION_KEYS } from '@/components/routines/routine-suggestions';
import { NETWORKS_PARAM, SETUP_PARAM, firstAccountPath, parseNetworks, parseSetupClient } from '@/lib/connections/first-account-setup';

/**
 * /home is a redirect-only route that always navigates users to their workspace.
 * This ensures users always have a specific context and improves deep linking, bookmarking, and performance.
 */
/** Workspace pages `/home?to=` may forward to. */
const HOME_TARGETS = ['agency', 'api-keys', 'compose', 'connections', 'posts', 'routines'] as const;
/** `/home?to=…&workspace=<id>`: the workspace to open it in, when this person still has it. */
const WORKSPACE_PARAM = 'workspace';

function HomeRedirectContent() {
  const [mounted, setMounted] = useState(false);
  const [hasRedirected, setHasRedirected] = useState(false);
  const toastShownRef = useRef(false);
  const { loading: authLoading, userProfile, user } = useAuth();
  const {
    currentWorkspace,
    workspaces,
    setCurrentWorkspace,
    loading: workspaceLoading
  } = useWorkspace();
  const { subscription, loading: subscriptionLoading, refreshSubscription } = useSubscription();
  const router = useRouter();
  const searchParams = useSearchParams();
  const t = useTranslations('common');

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    console.log('[Home] Loading states:', { mounted, authLoading, workspaceLoading, subscriptionLoading, hasRedirected, hasUser: !!user, hasSubscription: !!subscription });
    if (!mounted || authLoading || workspaceLoading || subscriptionLoading || hasRedirected) return;

    const handleRedirect = async () => {
      // Don't clear the redirect flags yet - we'll clear them only after successfully finding a workspace
      // This helps detect redirect loops
      
      // Handle OAuth callback messages first
      const success = searchParams.get('success');
      const error = searchParams.get('error');
      const workspaceId = searchParams.get('workspaceId');
      // An OAuth error to hand on to Connections, which is where it is rendered.
      let forwardedError: string | null = null;

      if (success && !toastShownRef.current) {
        toastShownRef.current = true;

        // Refresh subscription data for subscription-related success events
        const subscriptionSuccessEvents = [
          'subscription_created',
          'subscription_upgraded',
          'subscription_downgraded',
          'subscription_changed',
        ];
        if (subscriptionSuccessEvents.includes(success)) {
          // Refresh subscription cache to get latest data after payment
          await refreshSubscription();
        }

        let successMessage = 'Connection successful!';
        if (success === 'subscription_created') {
          successMessage = 'Subscription created successfully! Welcome aboard. 🎉';
        } else if (success === 'subscription_upgraded') {
          successMessage = 'Subscription upgraded successfully! Your plan has been updated. 🎉';
        } else if (success === 'subscription_downgraded') {
          successMessage = 'Your plan change has been scheduled. It will take effect at the end of your current billing period.';
        } else if (success === 'subscription_changed') {
          successMessage = 'Plan changed successfully! Trial continues with no charges. 🎉';
        } else if (success === 'linkedin_connected') {
          successMessage = 'LinkedIn account connected successfully!';
        } else if (success === 'x_connected') {
          successMessage = 'X (Twitter) account connected successfully!';
        } else if (success === 'facebook_connected') {
          successMessage = 'Facebook account connected successfully!';
        } else if (success === 'threads_connected') {
          successMessage = 'Threads account connected successfully!';
        } else if (success === 'youtube_connected') {
          successMessage = 'YouTube account connected successfully!';
        } else if (success === 'instagram_connected') {
          successMessage = 'Instagram account connected successfully!';
        } else if (success === 'tiktok_connected') {
          successMessage = 'TikTok account connected successfully!';
        } else if (success === 'pinterest_connected') {
          successMessage = 'Pinterest account connected successfully!';
        }

        // No analytics here. This claimed that platforms without an account
        // picker "finish their OAuth here" — they do not, and never did: every
        // callback redirects to /workspace/{id}/analytics or
        // /workspace/{id}/socials, so nothing ever reached this branch with a
        // `_connected` param and `social_account_connected` could not fire
        // from here. The event now comes from the callback that writes the
        // account (src/lib/social-connect-analytics.ts).
        toast.success(successMessage);

        // If we have a workspaceId from OAuth, switch to that workspace
        if (workspaceId) {
          const workspace = workspaces.find(w => w.id === workspaceId);
          if (workspace && workspace.id !== currentWorkspace?.id) {
            await setCurrentWorkspace(workspace);
          }
        }
      } else if (error && !toastShownRef.current) {
        // Not toasted here. This used to keep its own English-only copy of the
        // error switch, and it had drifted: `account_limit_reached` — what the
        // connect routes' old onboarding pre-check sent — fell through to
        // "Connection failed. Please try again.", telling a user at their plan
        // limit that something had broken. The translated switch in
        // `SocialsTab` knows every code, so the code goes there.
        toastShownRef.current = true;
        forwardedError = error;

        // If we have a workspaceId from OAuth error, switch to that workspace
        if (workspaceId) {
          const workspace = workspaces.find(w => w.id === workspaceId);
          if (workspace && workspace.id !== currentWorkspace?.id) {
            await setCurrentWorkspace(workspace);
          }
        }
      }

      // Determine target workspace
      // Priority: 1) lastWorkspaceId from profile, 2) currentWorkspace, 3) first available
      let targetWorkspace = currentWorkspace;

      // Try to use the last workspace the user was in
      if (userProfile?.lastWorkspaceId && workspaces.length > 0) {
        const lastWorkspace = workspaces.find(w => w.id === userProfile.lastWorkspaceId);
        if (lastWorkspace) {
          targetWorkspace = lastWorkspace;
        }
      }

      // An email about one workspace names it (the drafts waiting there). One
      // they no longer have is ignored, so the link still opens the page.
      const named = searchParams.get('to') ? searchParams.get(WORKSPACE_PARAM) : null;
      targetWorkspace = workspaces.find(w => w.id === named) ?? targetWorkspace;

      // If still no workspace, use the first available
      if (!targetWorkspace && workspaces.length > 0) {
        targetWorkspace = workspaces[0];
      }

      // Set the target workspace if we found one
      if (targetWorkspace && targetWorkspace.id !== currentWorkspace?.id) {
        await setCurrentWorkspace(targetWorkspace);
      }

      // Mark as redirected to prevent re-running
      setHasRedirected(true);

      // Whether the user has a Stripe subscription is no longer the gate — free
      // plan users have no subscription record but still own a workspace and
      // should land in the inspector. The only "needs onboarding" condition is
      // genuinely having no workspace at all.
      if (workspaces.length === 0) {
        console.log('[Home] No workspaces found, redirecting to onboarding');
        // A brand-new signup is exactly who arrives with `?connect=` from an
        // /automate page, so the intent has to survive workspace creation too.
        const firstConnect = parseConnectIntent(searchParams.get(CONNECT_PARAM));
        // Likewise the first-account step the consent page opened: a signup
        // seconds old can get here before its workspace exists.
        const firstSetup = parseSetupClient(searchParams.get(SETUP_PARAM));
        const carry = new URLSearchParams();
        if (firstConnect) carry.set(CONNECT_PARAM, firstConnect);
        if (firstSetup) carry.set(SETUP_PARAM, firstSetup);
        const firstNetworks = parseNetworks(searchParams.get(NETWORKS_PARAM));
        if (firstSetup && firstNetworks.length) carry.set(NETWORKS_PARAM, firstNetworks.join(','));
        const carried = carry.toString();
        router.replace(carried ? `/workspace/new?${carried}` : '/workspace/new');
        return;
      }

      // User has a workspace — redirect to it regardless of subscription status.
      if (targetWorkspace) {
        // Every workspace page sits behind AuthGuard, which sends a missing
        // subscription straight back here (`payment_required` → /home). So a
        // null one must be settled BEFORE forwarding, or the two bounce off
        // each other. On 2026-10-01 a signup's first tab picked up the sign-in
        // made in the magic-link tab, fetched the subscription before that tab
        // had activated the free plan, cached null, and ping-ponged between
        // /home and Connections ~40 times a minute until the 5-minute refetch.
        // Activation is idempotent (a no-op once a plan is active), so this
        // also covers an account whose workspace exists but whose activation
        // in /workspace/new failed.
        if (!subscription && user) {
          try {
            const token = await user.getIdToken();
            await fetch('/api/user/activate-free-plan', {
              method: 'POST',
              headers: { Authorization: `Bearer ${token}` },
            });
          } catch (e) {
            reportHandledError(e, 'home.activate_free_plan');
          }
          await refreshSubscription();
        }

        // Clear onboarding redirect flags since we successfully found a workspace
        if (user?.uid) {
          sessionStorage.removeItem(`onboarding_completed_redirect_${user.uid}`);
          sessionStorage.removeItem(`onboarding_loop_detected_${user.uid}`);
        }

        // Home is where a workspace opens (since 2026-10-09): what needs the
        // user, what goes out next, and the activation strip until setup is
        // done. Connections held this slot before, and still gets the visits
        // that are about it: an OAuth result or a `?connect=` intent to finish,
        // and an account that has not answered the onboarding questionnaire,
        // which lives there.
        //
        // No gate either way. The sidebar works, and a deep link to any page
        // still resolves — this only decides where a bare /home ends up.
        const forward = new URLSearchParams();
        if (forwardedError) {
          forward.set('error', forwardedError);
          const platform = searchParams.get('platform');
          if (platform) forward.set('platform', platform);
        }
        // `?connect=<platform>` from the welcome email: Connections starts that
        // platform's OAuth once it has the user's token.
        const connect = parseConnectIntent(searchParams.get(CONNECT_PARAM));
        if (connect) forward.set(CONNECT_PARAM, connect);
        const query = forward.toString();
        // `?setup=<client>`: the consent page opened this tab for an account
        // with nothing to post to. Forwarded only now, after the subscription
        // above is settled, so AuthGuard does not bounce the step back here.
        const setupClient = parseSetupClient(searchParams.get(SETUP_PARAM));
        if (setupClient) {
          router.replace(firstAccountPath(setupClient, undefined, undefined, undefined, true, parseNetworks(searchParams.get(NETWORKS_PARAM))));
          return;
        }
        // `?to=` lets a page outside the app link to a workspace page without
        // knowing the workspace id — the docs' "Get an API key" is the reason.
        // An allowlist, not a path: this must never become an open redirect.
        const to = searchParams.get('to');
        if (to && (HOME_TARGETS as readonly string[]).includes(to)) {
          // `status` rides along to Posts so an email can open the Drafts tab
          // (the review link a manager run ends with).
          const status = to === 'posts' ? searchParams.get('status') : null;
          // And the account to write for rides along to the composer.
          const tail = status && /^(draft|scheduled|published|failed)$/.test(status)
            ? `?status=${status}`
            : to === 'compose' ? composeTargetSearch(composeTargetFromSearch(searchParams.toString())) : '';
          // `suggestion` opens the New routine form filled in with that ready-made routine (the day-3 Autopilot email).
          const suggestion = to === 'routines' ? searchParams.get('suggestion') : null;
          if (suggestion && (SUGGESTION_KEYS as readonly string[]).includes(suggestion)) {
            router.replace(`/workspace/${targetWorkspace.id}/routines/new?suggestion=${suggestion}`);
            return;
          }
          router.replace(`/workspace/${targetWorkspace.id}/${to}${tail}`);
          return;
        }
        const needsConnections = Boolean(query) || !userProfile?.onboardingCompletedAt;
        router.replace(
          needsConnections
            ? `/workspace/${targetWorkspace.id}/connections${query ? `?${query}` : ''}`
            : `/workspace/${targetWorkspace.id}/home`
        );
      } else {
        // Recovery: workspaces.length > 0 was true above, so this branch should
        // only fire if every workspace failed to resolve (e.g. transient error).
        console.error('[Home] CRITICAL: workspaces array non-empty but no targetWorkspace resolved.');
        toast.error('No workspace found. Please complete setup again.');

        if (user?.uid) {
          localStorage.removeItem(`onboarding_workspace_id_${user.uid}`);
          localStorage.removeItem(`is_onboarding_${user.uid}`);
        }
        localStorage.removeItem('onboarding_workspace_id');
        localStorage.removeItem('is_onboarding');

        router.replace('/workspace/new');
      }
    };

    handleRedirect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, authLoading, workspaceLoading, subscriptionLoading, hasRedirected]);

  // Show loading state while redirecting
  return <BrandedLoading message={t('loadingDashboard')} />;
}

export default function HomeRedirect() {
  return (
    <Suspense fallback={<BrandedLoading />}>
      <HomeRedirectContent />
    </Suspense>
  );
}

