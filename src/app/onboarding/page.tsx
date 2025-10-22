'use client'

import { UserOnboardingDialogTemplate } from '@/components/forms/auth/onboarding-form';
import { useAuth } from '@/components/auth/auth-context';
import { useWorkspace } from '@/contexts/workspace-context';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { UserProfileUpdate } from '@/types/user';
import { DatabaseService } from '@/services/database-service';
import { toast } from 'sonner';


export default function OnboardingPage() {
  const { user, userProfile, updateUserProfile } = useAuth();
  const { refreshData } = useWorkspace();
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
      // Extract workspace name
      const { workspaceName, ...profileData } = data;
      
      // Update user profile and mark onboarding as completed
      await updateUserProfile({
        ...profileData,
        onboardingCompleted: true
      } as UserProfileUpdate);
      
      // Create workspace
      const workspaceId = await DatabaseService.createWorkspace(user.uid, {
        name: workspaceName,
        description: ''
      });
      
      // Refresh workspace context to load the newly created workspace
      await refreshData();
      
      toast.success('Welcome! Your workspace is ready!');
      
      // Clear tour completed flag so new users see the tour
      if (typeof window !== 'undefined') {
        localStorage.removeItem('antwork_tour_completed');
        console.log('Cleared tour localStorage for new user');
      }
      
      // Redirect directly to the new workspace's dashboard instead of /home
      // This avoids the redirect loop at /home
      console.log('Onboarding complete - redirecting to workspace');
      router.push(`/workspace/${workspaceId}/dashboard?showTour=true`);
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
          role: userProfile?.role || '',
          workspaceName: ''
        }}
      />
    </div>
  );
} 