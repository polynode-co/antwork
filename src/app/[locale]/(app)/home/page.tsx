'use client'

import { useEffect, useRef, useState, Suspense } from 'react';
import { useRouter } from '@/i18n/routing';
import { useSearchParams } from 'next/navigation';
import { useAuth } from '@/components/auth/auth-context';
import { useWorkspace } from '@/contexts/workspace-context';
import { useSubscription } from '@/hooks/use-subscription';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { toast } from 'sonner';
import { useTranslations } from 'next-intl';

/**
 * /home is a redirect-only route that always navigates users to their workspace.
 * This ensures users always have a specific context and improves deep linking, bookmarking, and performance.
 */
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
      const message = searchParams.get('message');
      const workspaceId = searchParams.get('workspaceId');
      const showTour = searchParams.get('showTour');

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
        toastShownRef.current = true;
        let errorMessage = 'Connection failed. Please try again.';
        if (error === 'linkedin_auth_failed') {
          errorMessage = `LinkedIn authentication failed${message ? `: ${message}` : '.'}`;
        } else if (error === 'x_auth_failed') {
          errorMessage = `X (Twitter) authentication failed${message ? `: ${message}` : '.'}`;
        } else if (error === 'token_exchange_failed') {
          errorMessage = 'Failed to exchange authorization token. Please try again.';
        } else if (error === 'profile_fetch_failed') {
          errorMessage = 'Failed to fetch profile information. Please try again.';
        } else if (error === 'connection_failed') {
          errorMessage = 'Connection failed. Please try again.';
        } else if (error === 'facebook_invalid_scope') {
          errorMessage = 'Facebook connection failed due to invalid permissions. Please contact support or check your Facebook app settings.';
        } else if (error === 'facebook_user_denied') {
          errorMessage = 'Facebook connection was cancelled. Please try again.';
        } else if (error === 'missing_parameters') {
          errorMessage = 'Missing required parameters. Please try again.';
        }
        toast.error(errorMessage);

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
        router.replace('/workspace/new');
        return;
      }

      // User has a workspace — redirect to it regardless of subscription status.
      if (targetWorkspace) {
        // Clear onboarding redirect flags since we successfully found a workspace
        if (user?.uid) {
          sessionStorage.removeItem(`onboarding_completed_redirect_${user.uid}`);
          sessionStorage.removeItem(`onboarding_loop_detected_${user.uid}`);
        }

        // An account that has not finished setup lands on Connections, not the
        // dashboard — same destination `workspace/new` uses for a first
        // session, so the landing page does not change out from under someone
        // who closes the tab and comes back. Gated on the durable stamp, which
        // the Connections page sets once a social account exists.
        //
        // This is deliberately not the full-screen `/onboarding` sequence: that
        // takes the whole viewport and hides the nav. Connections is a normal
        // page inside the shell, so nothing here is a gate — the sidebar still
        // works and a deep link still resolves.
        if (!userProfile?.onboardingCompletedAt) {
          router.replace(`/workspace/${targetWorkspace.id}/connections`);
          return;
        }

        // Preserve showTour parameter if present
        const redirectUrl = `/workspace/${targetWorkspace.id}/analytics`;
        const finalUrl = showTour === 'true' ? `${redirectUrl}?showTour=true` : redirectUrl;
        router.replace(finalUrl);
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

