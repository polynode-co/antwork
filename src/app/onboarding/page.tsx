'use client'

import { UserOnboardingDialogTemplate } from '@/components/forms/auth/onboarding-form';
import { useAuth } from '@/components/auth/auth-context';
import { useProject } from '@/contexts/project-context';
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
      await DatabaseService.createCampaign(user.uid, {
        name: campaignName,
        description: '',
        projectId
      });
      
      // Refresh project context to load the newly created team, project, and campaign
      await refreshData();
      
      toast.success('Welcome! Your workspace is ready!');
      
      // Small delay to ensure state updates propagate
      setTimeout(() => {
        // Redirect to home with query param to trigger tour
        router.push('/home?showTour=true');
      }, 300);
    } catch (error) {
      console.error('Error during onboarding:', error);
      toast.error('Failed to complete setup. Please try again.');
    }
  };

  if (!user) {
    return (
      <div className="min-h-screen bg-palette-cream flex items-center justify-center">
        <div className="text-center space-y-4">
          <div className="w-8 h-8 border-2 border-palette-gold border-t-transparent rounded-full animate-spin mx-auto"></div>
          <p className="text-palette-navy">Redirecting...</p>
        </div>
      </div>
    );
  }

  if (userProfile?.onboardingCompleted) {
    return (
      <div className="min-h-screen bg-palette-cream flex items-center justify-center">
        <div className="text-center space-y-4">
          <div className="w-8 h-8 border-2 border-palette-gold border-t-transparent rounded-full animate-spin mx-auto"></div>
          <p className="text-palette-navy">Redirecting...</p>
        </div>
      </div>
    );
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