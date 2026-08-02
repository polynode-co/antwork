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

  /**
   * Latch so the `sign_up` analytics event fires exactly once per account.
   *
   * `isNewlyCreatedAuthUser` stays true for a user's whole first session, and
   * `onAuthStateChanged` fires repeatedly during an OAuth signup, so without a
   * durable marker one signup emits several events. Deliberately a field
   * nothing else writes: document existence is racy (SubscriptionService's
   * throttle stamp creates the doc first), and an in-memory guard would not
   * survive a reload mid-session.
   */
  signupTrackedAt?: Date;

  // Metadata
  createdAt?: Date;
  updatedAt?: Date;
}

// Type for creating/updating user profiles (without required Firebase fields)
export type UserProfileUpdate = Omit<UserProfile, 'uid' | 'email' | 'createdAt' | 'updatedAt'>;
