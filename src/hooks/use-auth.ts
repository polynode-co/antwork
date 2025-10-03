import { useState } from 'react';
import { useAuth } from '@/components/auth/auth-context';
import { UserProfile } from '@/types/user';

// Hook for handling logout
export function useLogout() {
  const [loading, setLoading] = useState(false);
  const { logout } = useAuth();

  const logoutUser = async () => {
    try {
      setLoading(true);
      await logout();
      return { success: true };
    } catch (error: unknown) {
      console.error('Logout error:', error);
      return { success: false, error: (error as Error).message };
    } finally {
      setLoading(false);
    }
  };

  return {
    logout: logoutUser,
    loading,
  };
}

// Hook for handling profile updates
export function useProfile() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { updateUserProfile, refreshUserProfile, userProfile } = useAuth();

  const updateProfile = async (profileData: Partial<UserProfile>) => {
    try {
      setLoading(true);
      setError(null);
      await updateUserProfile(profileData);
      return { success: true };
    } catch (error: unknown) {
      setError((error as Error).message);
      return { success: false, error: (error as Error).message };
    } finally {
      setLoading(false);
    }
  };

  const refreshProfile = async () => {
    try {
      setLoading(true);
      setError(null);
      await refreshUserProfile();
      return { success: true };
    } catch (error: unknown) {
      setError((error as Error).message);
      return { success: false, error: (error as Error).message };
    } finally {
      setLoading(false);
    }
  };

  return {
    updateProfile,
    refreshProfile,
    userProfile,
    loading,
    error,
    clearError: () => setError(null),
  };
} 