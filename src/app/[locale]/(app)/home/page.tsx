'use client'

import { useEffect, useState, Suspense } from 'react';
import { useRouter } from '@/i18n/routing';
import { useSearchParams } from 'next/navigation';
import { useAuth } from '@/components/auth/auth-context';
import { useWorkspace } from '@/contexts/workspace-context';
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
  const { loading: authLoading, userProfile, user } = useAuth();
  const { 
    currentWorkspace, 
    workspaces, 
    setCurrentWorkspace,
    loading: workspaceLoading 
  } = useWorkspace();
  const router = useRouter();
  const searchParams = useSearchParams();
  const t = useTranslations('common');

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'home/page.tsx:useEffect',message:'Home useEffect triggered',data:{mounted,authLoading,workspaceLoading,hasRedirected,userId:user?.uid,onboardingCompleted:userProfile?.onboardingCompleted,workspacesCount:workspaces?.length,currentWorkspaceId:currentWorkspace?.id},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H2,H3,H4,H5'})}).catch(()=>{});
    // #endregion
    
    if (!mounted || authLoading || workspaceLoading || hasRedirected) return;

    const handleRedirect = async () => {
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'home/page.tsx:handleRedirect',message:'handleRedirect called',data:{workspacesLength:workspaces?.length,currentWorkspaceId:currentWorkspace?.id,lastWorkspaceId:userProfile?.lastWorkspaceId,onboardingCompleted:userProfile?.onboardingCompleted},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H4'})}).catch(()=>{});
      // #endregion
      
      // Don't clear the redirect flags yet - we'll clear them only after successfully finding a workspace
      // This helps detect redirect loops
      
      // Handle OAuth callback messages first
      const success = searchParams.get('success');
      const error = searchParams.get('error');
      const message = searchParams.get('message');
      const workspaceId = searchParams.get('workspaceId');
      const showTour = searchParams.get('showTour');

      if (success) {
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
        toast.success(successMessage);

        // If we have a workspaceId from OAuth, switch to that workspace
        if (workspaceId) {
          const workspace = workspaces.find(w => w.id === workspaceId);
          if (workspace && workspace.id !== currentWorkspace?.id) {
            await setCurrentWorkspace(workspace);
          }
        }
      } else if (error) {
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

      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'home/page.tsx:redirectDecision',message:'About to redirect',data:{hasTargetWorkspace:!!targetWorkspace,targetWorkspaceId:targetWorkspace?.id,workspacesLength:workspaces?.length},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H4'})}).catch(()=>{});
      // #endregion
      
      // Redirect to workspace dashboard
      if (targetWorkspace) {
        // #region agent log
        fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'home/page.tsx:redirectToWorkspace',message:'Redirecting to workspace dashboard',data:{workspaceId:targetWorkspace.id},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H4'})}).catch(()=>{});
        // #endregion
        
        // Clear onboarding redirect flags since we successfully found a workspace
        if (user?.uid) {
          sessionStorage.removeItem(`onboarding_completed_redirect_${user.uid}`);
          sessionStorage.removeItem(`onboarding_loop_detected_${user.uid}`);
        }
        
        // Preserve showTour parameter if present
        const redirectUrl = `/workspace/${targetWorkspace.id}/dashboard`;
        const finalUrl = showTour === 'true' ? `${redirectUrl}?showTour=true` : redirectUrl;
        router.replace(finalUrl);
      } else {
        // #region agent log
        fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'home/page.tsx:noWorkspace',message:'No workspace found - redirecting to onboarding',data:{onboardingCompleted:userProfile?.onboardingCompleted,workspacesLength:workspaces?.length},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H4'})}).catch(()=>{});
        // #endregion
        
        // No workspaces at all
        console.error('[Home] No workspaces found!', { 
          authLoading, 
          workspaceLoading, 
          onboardingCompleted: userProfile?.onboardingCompleted,
          workspacesCount: workspaces.length 
        });
        
        // Only redirect to onboarding if onboarding is not already completed
        // This prevents redirect loops during onboarding completion
        if (userProfile?.onboardingCompleted) {
          // Onboarding is completed but no workspaces found - this shouldn't normally happen
          // This is a recovery scenario - force them back to onboarding to create a workspace
          console.error('[Home] CRITICAL: Onboarding completed but no workspace exists. Redirecting back to onboarding.');
          toast.error('No workspace found. Please complete setup again.');
          
          // Clear onboarding flags to allow re-running (both old and user-scoped keys)
          if (user?.uid) {
            localStorage.removeItem(`onboarding_workspace_id_${user.uid}`);
            localStorage.removeItem(`is_onboarding_${user.uid}`);
          }
          // Also clear old non-scoped keys for backward compatibility
          localStorage.removeItem('onboarding_workspace_id');
          localStorage.removeItem('is_onboarding');
          
          // Add recovery flag to skip the onboarding completed redirect
          router.replace('/onboarding?recovery=true');
        } else {
          router.replace('/onboarding');
        }
      }
    };

    handleRedirect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, authLoading, workspaceLoading, hasRedirected]);

  // Show loading state while redirecting
  return <BrandedLoading message={t('loadingDashboard')} />;
}

export default function HomeRedirect() {
  const t = useTranslations('common');
  return (
    <Suspense fallback={<BrandedLoading message={t('loadingDashboard')} />}>
      <HomeRedirectContent />
    </Suspense>
  );
}

