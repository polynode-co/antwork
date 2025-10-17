'use client'

import { UserOnboardingDialogTemplate } from '@/components/forms/auth/onboarding-form';
import { useAuth } from '@/components/auth/auth-context';
import { useProject } from '@/contexts/project-context';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { UserProfileUpdate } from '@/types/user';
import { DatabaseService } from '@/services/database-service';
import { toast } from 'sonner';


export default function OnboardingPage() {
  const { user, userProfile, updateUserProfile } = useAuth();
  const { refreshData } = useProject();
  const router = useRouter();
  const [open] = useState(true);

  useEffect(() => {
    if (!user) {
      // Redirect unauthenticated users to auth
      router.push('/auth');
    } else if (userProfile?.onboardingCompleted) {
      // Redirect users who already completed onboarding
      router.push('/home');
    }
  }, [user, userProfile, router]);

  const handleOnboardingComplete = async (data: Record<string, string>) => {
    if (!user?.uid) {
      toast.error('User not authenticated');
      return;
    }

    try {
      // Extract team, project, and campaign names
      const { teamName, projectName, campaignName, ...profileData } = data;
      
      // Update user profile and mark onboarding as completed
      await updateUserProfile({
        ...profileData,
        onboardingCompleted: true
      } as UserProfileUpdate);
      
      // Create team
      const teamId = await DatabaseService.createTeam(user.uid, {
        name: teamName,
        description: ''
      });
      
      // Create project
      const projectId = await DatabaseService.createProject(user.uid, {
        name: projectName,
        description: '',
        teamId
      });
      
      // Create first campaign
      const campaignId = await DatabaseService.createCampaign(user.uid, {
        name: campaignName,
        description: '',
        projectId
      });
      
      // Refresh project context to load the newly created team, project, and campaign
      await refreshData();
      
      toast.success('Welcome! Your workspace is ready!');
      
      // Clear tour completed flag so new users see the tour
      if (typeof window !== 'undefined') {
        localStorage.removeItem('antwork_tour_completed');
        console.log('Cleared tour localStorage for new user');
      }
      
      // Redirect directly to the hierarchical URL with the newly created team/project/campaign
      // This avoids an unnecessary redirect through /home
      const targetUrl = `/home/team/${teamId}/project/${projectId}/campaign/${campaignId}`;
      console.log('Onboarding complete - redirecting to:', targetUrl + '?showTour=true');
      
      // Use window.location.href for a hard redirect to ensure query params are preserved
      window.location.href = targetUrl + '?showTour=true';
    } catch (error) {
      console.error('Error during onboarding:', error);
      toast.error('Failed to complete setup. Please try again.');
    }
  };

  if (!user) {
    return <BrandedLoading message="Redirecting..." size="sm" />;
  }

  if (userProfile?.onboardingCompleted) {
    return <BrandedLoading message="Redirecting..." size="sm" />;
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-palette-cream">
      <UserOnboardingDialogTemplate
        open={open}
        onOpenChange={() => {}} // Prevent closing - user must complete onboarding
        onSubmit={handleOnboardingComplete}
        initialData={{
          firstName: userProfile?.firstName || '',
          lastName: userProfile?.lastName || '',
          company: userProfile?.company || '',
          role: userProfile?.role || ''
        }}
      />
    </div>
  );
} 