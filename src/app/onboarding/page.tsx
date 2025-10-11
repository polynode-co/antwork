'use client'

import { UserOnboardingDialogTemplate } from '@/components/forms/auth/onboarding-form';
import { useAuth } from '@/components/auth/auth-context';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { UserProfileUpdate } from '@/types/user';
import { toast } from 'sonner';


export default function OnboardingPage() {
  const { user, userProfile, updateUserProfile } = useAuth();
  const router = useRouter();
  const [open, setOpen] = useState(true);

  useEffect(() => {
    if (!user) {
      // Redirect unauthenticated users to auth
      router.push('/auth');
    } else if (userProfile?.firstName) {
      // Redirect users who already completed onboarding
      router.push('/home');
    }
  }, [user, userProfile, router]);

  const handleOnboardingComplete = async (data: Record<string, string>) => {
    try {
      await updateUserProfile(data as UserProfileUpdate);
      toast.success('Profile updated successfully!');
      
      // After onboarding, redirect to home where they can start using the free tier
      router.push('/home');
    } catch (error) {
      console.error('Error updating user profile:', error);
      toast.error('Failed to update profile. Please try again.');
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

  if (userProfile?.firstName) {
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
        onOpenChange={setOpen}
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