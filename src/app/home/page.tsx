'use client'

import { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/components/auth/auth-context';
import { useProject } from '@/contexts/project-context';
import { useTour } from '@/contexts/tour-context';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { toast } from 'sonner';

/**
 * /home is a redirect-only route that always navigates users to their specific team/project/campaign context.
 * This ensures users always have a specific context and improves deep linking, bookmarking, and performance.
 */
export default function HomeRedirect() {
  const [mounted, setMounted] = useState(false);
  const { loading: authLoading } = useAuth();
  const { 
    currentProject, 
    currentCampaign, 
    teams, 
    projects, 
    campaigns,
    setCurrentProject,
    setCurrentCampaign,
    loading: projectLoading 
  } = useProject();
  const { startTour } = useTour();
  const router = useRouter();
  const searchParams = useSearchParams();

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!mounted || authLoading || projectLoading) return;

    // Handle OAuth callback messages first
    const success = searchParams.get('success');
    const error = searchParams.get('error');
    const message = searchParams.get('message');
    const projectId = searchParams.get('projectId');
    const showTour = searchParams.get('showTour');

    if (success) {
      let successMessage = 'Connection successful!';
      if (success === 'linkedin_connected') {
        successMessage = 'LinkedIn account connected successfully!';
      } else if (success === 'x_connected') {
        successMessage = 'X (Twitter) account connected successfully!';
      } else if (success === 'facebook_connected') {
        successMessage = 'Facebook account connected successfully!';
      } else if (success === 'threads_connected') {
        successMessage = 'Threads account connected successfully!';
      }
      toast.success(successMessage);

      // If we have a projectId from OAuth, switch to that project
      if (projectId) {
        const project = projects.find(p => p.id === projectId);
        if (project && project.id !== currentProject?.id) {
          setCurrentProject(project);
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
      } else if (error === 'missing_parameters') {
        errorMessage = 'Missing required parameters. Please try again.';
      }
      toast.error(errorMessage);

      // If we have a projectId from OAuth error, switch to that project
      if (projectId) {
        const project = projects.find(p => p.id === projectId);
        if (project && project.id !== currentProject?.id) {
          setCurrentProject(project);
        }
      }
    }

    // Trigger tour if requested
    if (showTour === 'true' && projects.length > 0 && currentProject) {
      setTimeout(() => {
        startTour();
      }, 1000);
    }

    // Now redirect to the appropriate hierarchical URL
    // Priority: currentProject/currentCampaign > first available

    let targetProject = currentProject;
    let targetCampaign = currentCampaign;

    // If no current project, use the first available
    if (!targetProject && projects.length > 0) {
      targetProject = projects[0];
      setCurrentProject(targetProject);
    }

    // If no current campaign, use the first available for this project
    if (targetProject && !targetCampaign) {
      const projectCampaigns = campaigns.filter(c => c.projectId === targetProject.id);
      if (projectCampaigns.length > 0) {
        targetCampaign = projectCampaigns[0];
        setCurrentCampaign(targetCampaign);
      }
    }

    // Find the team for the target project
    if (targetProject) {
      const team = teams.find(t => t.id === targetProject.teamId);
      
      if (team && targetCampaign) {
        // Full context: redirect to campaign view
        // Preserve showTour parameter if present
        const redirectUrl = `/home/team/${team.id}/project/${targetProject.id}/campaign/${targetCampaign.id}`;
        const finalUrl = showTour === 'true' ? `${redirectUrl}?showTour=true` : redirectUrl;
        router.replace(finalUrl);
      } else if (team) {
        // No campaign: redirect to project view
        router.replace(`/home/team/${team.id}/project/${targetProject.id}`);
      } else {
        // No team found - this shouldn't happen, but fallback to onboarding
        console.error('No team found for project, redirecting to onboarding');
        router.replace('/onboarding');
      }
    } else {
      // No projects at all - redirect to onboarding
      router.replace('/onboarding');
    }
  }, [
    mounted, 
    authLoading, 
    projectLoading, 
    currentProject, 
    currentCampaign, 
    teams, 
    projects, 
    campaigns,
    setCurrentProject,
    setCurrentCampaign,
    router, 
    searchParams,
    startTour
  ]);

  // Show loading state while redirecting
  return <BrandedLoading message="Loading your workspace..." />;
}

