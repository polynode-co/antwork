import type { UserAttribution } from '@/lib/attribution';

export type { AttributionTouch, UserAttribution } from '@/lib/attribution';

export interface UserProfile {
  // Firebase Auth fields
  uid: string;
  email: string;
  displayName: string | null;
  photoURL: string | null;
  
  // Basic profile fields
  firstName?: string;
  lastName?: string;
  company?: string;
  role?: string;
  website?: string;
  
  // Onboarding information
  industry?: string;

  // Acquisition attribution — first/last touch captured in the browser and
  // stamped once at signup. Write-once: never updated for a returning user.
  attribution?: UserAttribution;

  // Trial information
  trialStartDate?: Date;
  trialEndDate?: Date;
  
  // Workspace tracking
  lastWorkspaceId?: string; // ID of the last workspace the user was in
  workspaceOrder?: string[]; // Ordered array of workspace IDs for sidebar rail
  
  // Language preference
  preferredLocale?: string; // User's preferred language (e.g., 'en', 'es')

  // Guided tour
  tourCompleted?: boolean;
  
  // Metadata
  createdAt?: Date;
  updatedAt?: Date;
}

// Type for creating/updating user profiles (without required Firebase fields)
export type UserProfileUpdate = Omit<UserProfile, 'uid' | 'email' | 'createdAt' | 'updatedAt'>;

// Type for new user profile creation
export type NewUserProfile = Pick<UserProfile, 'uid' | 'email' | 'displayName' | 'photoURL'> & Partial<UserProfileUpdate>;
