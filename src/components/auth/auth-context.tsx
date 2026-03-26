'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  User,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  updateProfile,
  UserCredential,
  sendEmailVerification,
  sendPasswordResetEmail,
} from 'firebase/auth';
import { doc, setDoc, getDoc } from 'firebase/firestore';
import { auth, googleProvider, githubProvider, db } from '@/lib/firebase';
import { UserProfile } from '@/types/user';
import { posthogAnalytics } from '@/lib/analytics';
import { getConfig } from '@/lib/config';

interface AuthContextType {
  user: User | null;
  userProfile: UserProfile | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<UserCredential>;
  signUp: (email: string, password: string, displayName?: string) => Promise<UserCredential>;
  signInWithGoogle: () => Promise<UserCredential>;
  signInWithGithub: () => Promise<UserCredential>;
  logout: () => Promise<void>;
  updateUserProfile: (profileData: Partial<UserProfile>) => Promise<void>;
  refreshUserProfile: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  sendVerificationEmail: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

interface AuthProviderProps {
  children: React.ReactNode;
}

export function AuthProvider({ children }: AuthProviderProps) {
  const [user, setUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  // Fetch user profile from Firestore
  const fetchUserProfile = React.useCallback(async (uid: string): Promise<UserProfile | null> => {
    try {
      const userDoc = await getDoc(doc(db, 'users', uid));
      if (userDoc.exists()) {
        return userDoc.data() as UserProfile;
      }
      return null;
    } catch (error) {
      console.error('Error fetching user profile:', error);
      return null;
    }
  }, []);

  // Create or update user profile in Firestore
  const createUserProfile = React.useCallback(async (user: User, additionalData?: Partial<UserProfile>) => {
    const userRef = doc(db, 'users', user.uid);
    const userSnap = await getDoc(userRef);

    const isNewProfile = !userSnap.exists() || !userSnap.data()?.email;

    if (isNewProfile) {
      const { displayName, email, photoURL, uid } = user;
      const createdAt = new Date();

      try {
        // Use merge to preserve any fields already written by Stripe webhook
        await setDoc(userRef, {
          uid,
          displayName,
          email,
          photoURL,
          createdAt,
          updatedAt: createdAt,
          // Default to free plan for new users
          plan: 'free',
          subscriptionStatus: 'active',
          ...additionalData,
        }, { merge: true });

        // Send welcome email to new user (fire-and-forget)
        if (email) {
          const token = await user.getIdToken();
          // Detect locale from URL path (e.g. /es/... or /en/...)
          const pathLocale = typeof window !== 'undefined'
            ? window.location.pathname.split('/')[1]
            : 'en';
          const emailLocale = pathLocale === 'es' ? 'es' : 'en';
          fetch('/api/user/send-welcome-email', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${token}`,
            },
            body: JSON.stringify({ email, displayName: displayName || '', locale: emailLocale }),
          }).catch((err) => console.error('Failed to send welcome email:', err));
        }
      } catch (error) {
        console.error('Error creating user profile:', error);
        throw error;
      }
    }

    return fetchUserProfile(user.uid);
  }, [fetchUserProfile]);

  // Helper function to check if user email is allowed
  // Production: allows all users (empty allowedUsers array)
  // Dev/Staging: only allows users in config.allowedUsers
  const isAllowedUser = (email: string): boolean => {
    if (!email) return false;

    const config = getConfig();
    const allowedUsers = config.allowedUsers;

    // Empty array means all users allowed (production)
    if (allowedUsers.length === 0) {
      return true;
    }

    // Check against allowlist
    const normalizedEmail = email.toLowerCase().trim();
    return allowedUsers.map(e => e.toLowerCase()).includes(normalizedEmail);
  };

  // Sign in with email and password
  const signIn = async (email: string, password: string): Promise<UserCredential> => {
    
    // Check if user is allowed before signing in
    if (!isAllowedUser(email)) {
      throw new Error('Access is restricted to allowed users only');
    }
    
    const result = await signInWithEmailAndPassword(auth, email, password);
    
    
    // For email/password users, require email verification before allowing sign-in
    // Reload user to get latest emailVerified status
    await result.user.reload();
    
    
    if (!result.user.emailVerified) {
      // Keep user signed in so they can resend verification email
      // The login page will show verification banner and allow resending
      throw new Error('Please verify your email before signing in. Check your inbox for the verification link.');
    }
    
    
    return result;
  };

  // Sign up with email and password
  const signUp = async (email: string, password: string, displayName?: string): Promise<UserCredential> => {
    // Check if user is allowed before creating account
    if (!isAllowedUser(email)) {
      throw new Error('Access is restricted to allowed users only');
    }
    
    const result = await createUserWithEmailAndPassword(auth, email, password);
    
    // Update display name if provided
    if (displayName && result.user) {
      await updateProfile(result.user, { displayName });
    }

    // Send email verification after signup using Firebase's built-in method
    // Note: Welcome email will be sent AFTER email verification is complete
    try {
      if (result.user && !result.user.emailVerified) {
        const actionCodeSettings = {
          url: typeof window !== 'undefined' ? `${window.location.origin}/verify-email` : 'https://antwork-app-dev-01.firebaseapp.com/verify-email',
          handleCodeInApp: false,
        };
        await sendEmailVerification(result.user, actionCodeSettings);
        console.log('✅ Email verification sent to', result.user.email);
        // User stays signed in with emailVerified: false
        // Auth guard blocks unverified users from accessing the app
      } else {
      }
    } catch (emailVerificationError) {
      // Don't block signup if email verification fails
      console.error('❌ Failed to send email verification:', emailVerificationError);
    }

    return result;
  };

  // Reset password using Firebase's built-in method
  const resetPassword = async (email: string): Promise<void> => {
    // Check if user is allowed before sending reset email
    if (!isAllowedUser(email)) {
      throw new Error('Access is restricted to allowed users only');
    }

    // Send password reset email using Firebase Authentication
    await sendPasswordResetEmail(auth, email);
  };

  // Send email verification using Firebase's built-in method
  const sendVerificationEmail = async (): Promise<void> => {
    
    if (!user) {
      throw new Error('No user logged in');
    }
    if (user.emailVerified) {
      throw new Error('Email is already verified');
    }

    // Send email verification using Firebase Authentication
    try {
      // Configure action code settings to redirect to verify-email page after verification
      const actionCodeSettings = {
        url: typeof window !== 'undefined' ? `${window.location.origin}/verify-email` : 'https://antwork-app-dev-01.firebaseapp.com/verify-email',
        handleCodeInApp: false,
      };
      
      await sendEmailVerification(user, actionCodeSettings);
    } catch (error) {
      throw error;
    }
  };

  // Sign in with Google
  const signInWithGoogle = async (): Promise<UserCredential> => {
    const result = await signInWithPopup(auth, googleProvider);
    
    // Check if user is allowed (for both new and existing users)
    if (result.user?.email) {
      if (!isAllowedUser(result.user.email)) {
        // If user is not allowed, sign them out immediately
        await signOut(auth);
        throw new Error('Access is restricted to allowed users only');
      }
    }
    
    return result;
  };

  // Sign in with GitHub
  const signInWithGithub = async (): Promise<UserCredential> => {
    const result = await signInWithPopup(auth, githubProvider);

    // GitHub may not return an email if user's email is private
    // In that case, allow sign-in (email allowlist only applies when email is available)
    if (result.user?.email) {
      if (!isAllowedUser(result.user.email)) {
        await signOut(auth);
        throw new Error('Access is restricted to allowed users only');
      }
    }

    return result;
  };

  // Logout
  const logout = async (): Promise<void> => {
    try {
      // Clear user profile first to prevent context issues
      setUserProfile(null);
      setUser(null);
      // Reset PostHog identification before signing out
      posthogAnalytics.reset();
      // Then sign out from Firebase
      await signOut(auth);
    } catch (error) {
      console.error('Error during logout:', error);
      // Even if Firebase logout fails, clear local state
      setUserProfile(null);
      setUser(null);
      // Reset PostHog even on error
      posthogAnalytics.reset();
      throw error;
    }
  };

  // Refresh user profile from Firestore
  const refreshUserProfile = React.useCallback(async (): Promise<void> => {
    if (!user) return;
    
    const profile = await fetchUserProfile(user.uid);
    setUserProfile(profile);
  }, [user, fetchUserProfile]);

  // Update user profile
  const updateUserProfile = React.useCallback(async (profileData: Partial<UserProfile>): Promise<void> => {
    if (!user) throw new Error('No user logged in');

    try {
      const userRef = doc(db, 'users', user.uid);
      await setDoc(userRef, {
        ...profileData,
        updatedAt: new Date(),
      }, { merge: true });

      // Refresh the profile state
      await refreshUserProfile();
    } catch (error) {
      console.error('Error updating user profile:', error);
      throw error;
    }
  }, [user, refreshUserProfile]);

  // Track previous verification status to detect when email becomes verified
  const prevEmailVerifiedRef = React.useRef<boolean | null>(null);

  // Monitor authentication state
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      try {
        // CRITICAL: Always reload user to get latest emailVerified status from Firebase servers
        // This is essential after email verification
        let user = firebaseUser;
        if (firebaseUser) {
          try {
            await firebaseUser.reload();
          } catch (reloadError) {
            // Reload can fail with stale/expired sessions — treat as signed out
            console.warn('Failed to reload user, treating as signed out:', reloadError);
            setUser(null);
            setUserProfile(null);
            setLoading(false);
            return;
          }
          // Get the refreshed user from auth.currentUser (has latest emailVerified status)
          user = auth.currentUser;

          // If emailVerified just changed to true, force a token refresh so subsequent
          // API calls carry the updated email_verified claim in the ID token
          if (user?.emailVerified && prevEmailVerifiedRef.current === false) {
            try {
              await user.getIdToken(true);
            } catch (tokenError) {
              console.warn('Failed to force token refresh after email verification:', tokenError);
            }
          }
        }

        // Check if user is allowed before processing authentication
        // This prevents race condition where onAuthStateChanged fires before signInWithGoogle completes
        if (user?.email && !isAllowedUser(user.email)) {
          await signOut(auth);
          return; // Exit early, don't process this user
        }

        // Allow unverified email/password users to stay signed in
        // They will be blocked from accessing the app in the login page
        // This allows them to resend verification emails

        setUser(user);

        if (user) {
          let profile: UserProfile | null = null;

          // Fetch/create profile for verified users and OAuth users (Google, GitHub)
          // OAuth users may have emailVerified: false but are still trusted
          const isOAuthUser = user.providerData.some(
            (p) => p.providerId === 'google.com' || p.providerId === 'github.com'
          );
          if (user.emailVerified || isOAuthUser) {
            profile = await fetchUserProfile(user.uid);

            if (!profile) {
              console.log('✅ Creating user profile for', user.email);
              profile = await createUserProfile(user);
            }
          }

          setUserProfile(profile);

          // Identify user in PostHog when they sign in
          if (user.emailVerified || isOAuthUser) {
            // Helper to safely convert Firestore Timestamp or Date to ISO string
            const getCreatedAtISO = () => {
              if (!profile?.createdAt) return undefined
              // Check if it's a Firestore Timestamp (has toDate method)
              if (typeof profile.createdAt === 'object' && 'toDate' in profile.createdAt && typeof profile.createdAt.toDate === 'function') {
                return profile.createdAt.toDate().toISOString()
              }
              // Otherwise assume it's already a Date
              if (profile.createdAt instanceof Date) {
                return profile.createdAt.toISOString()
              }
              return undefined
            }

            posthogAnalytics.identify(user.uid, {
              email: user.email,
              displayName: user.displayName,
              emailVerified: user.emailVerified,
              ...(profile && {
                createdAt: getCreatedAtISO(),
              }),
            })
          }

          // Update previous verification status
          prevEmailVerifiedRef.current = user.emailVerified;
        } else {
          // User is signed out
          setUserProfile(null);
          prevEmailVerifiedRef.current = null;

          // Reset PostHog identification on logout
          posthogAnalytics.reset();
        }
      } catch (error) {
        console.error('Error in auth state handler:', error);
        // Ensure we don't leave the app in a loading state
        setUser(null);
        setUserProfile(null);
      } finally {
        setLoading(false);
      }
    });

    return unsubscribe;
  }, [fetchUserProfile, createUserProfile]);

  const value: AuthContextType = {
    user,
    userProfile,
    loading,
    signIn,
    signUp,
    signInWithGoogle,
    signInWithGithub,
    logout,
    updateUserProfile,
    refreshUserProfile,
    resetPassword,
    sendVerificationEmail,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
} 