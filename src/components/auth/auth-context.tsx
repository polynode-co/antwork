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
} from 'firebase/auth';
import { doc, setDoc, getDoc } from 'firebase/firestore';
import { auth, googleProvider, db } from '@/lib/firebase';
import { UserProfile } from '@/types/user';
import { posthogAnalytics } from '@/lib/analytics';

interface AuthContextType {
  user: User | null;
  userProfile: UserProfile | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<UserCredential>;
  signUp: (email: string, password: string, displayName?: string) => Promise<UserCredential>;
  signInWithGoogle: () => Promise<UserCredential>;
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

    if (!userSnap.exists()) {
      const { displayName, email, photoURL, uid } = user;
      const createdAt = new Date();

      try {
        await setDoc(userRef, {
          uid,
          displayName,
          email,
          photoURL,
          createdAt,
          updatedAt: createdAt,
          ...additionalData,
        });
      } catch (error) {
        console.error('Error creating user profile:', error);
        throw error;
      }
    }

    return fetchUserProfile(user.uid);
  }, [fetchUserProfile]);

  // Helper function to check if email domain is allowed
  // Only restricts access to @polynode.co in dev/stg environments
  // Production allows all email domains
  const isAllowedEmailDomain = (email: string): boolean => {
    if (!email) return false;
    
    // In production, allow all email domains
    const environment = process.env.NEXT_PUBLIC_ENV || process.env.NODE_ENV;
    if (environment === 'production' || environment === 'prd') {
      return true;
    }
    
    // In dev/stg, only allow @polynode.co emails
    const normalizedEmail = email.toLowerCase().trim();
    return normalizedEmail.endsWith('@polynode.co');
  };

  // Sign in with email and password
  const signIn = async (email: string, password: string): Promise<UserCredential> => {
    // Check if email domain is allowed before signing in
    if (!isAllowedEmailDomain(email)) {
      throw new Error('access is still restricted to internal users');
    }
    return signInWithEmailAndPassword(auth, email, password);
  };

  // Sign up with email and password
  const signUp = async (email: string, password: string, displayName?: string): Promise<UserCredential> => {
    // Check if email domain is allowed before creating account
    if (!isAllowedEmailDomain(email)) {
      throw new Error('access is still restricted to internal users');
    }
    
    const result = await createUserWithEmailAndPassword(auth, email, password);
    
    // Update display name if provided
    if (displayName && result.user) {
      await updateProfile(result.user, { displayName });
    }

    // Send email verification after signup using custom email template
    // Note: Welcome email will be sent AFTER email verification is complete
    try {
      if (result.user && !result.user.emailVerified) {
        const idToken = await result.user.getIdToken();
        const response = await fetch('/api/user/send-verification-email', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            email: result.user.email,
            displayName: displayName || result.user.displayName || 'there',
            userId: result.user.uid,
          }),
        });

        if (!response.ok) {
          const errorData = await response.json();
          throw new Error(errorData.error || 'Failed to send verification email');
        }

        console.log('✅ Email verification sent to', result.user.email);
      }
    } catch (emailVerificationError) {
      // Don't block signup if email verification fails
      console.error('❌ Failed to send email verification:', emailVerificationError);
    }

    return result;
  };

  // Reset password using custom email template
  const resetPassword = async (email: string): Promise<void> => {
    // Check if email domain is allowed before sending reset email
    if (!isAllowedEmailDomain(email)) {
      throw new Error('access is still restricted to internal users');
    }

    // Send password reset email via custom API endpoint
    const response = await fetch('/api/user/send-password-reset', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        email,
        displayName: user?.displayName || null,
      }),
    });

    if (!response.ok) {
      const errorData = await response.json();
      throw new Error(errorData.error || 'Failed to send password reset email');
    }
  };

  // Send email verification using custom email template
  const sendVerificationEmail = async (): Promise<void> => {
    if (!user) {
      throw new Error('No user logged in');
    }
    if (user.emailVerified) {
      throw new Error('Email is already verified');
    }

    const idToken = await user.getIdToken();
    const response = await fetch('/api/user/send-verification-email', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        email: user.email,
        displayName: user.displayName || userProfile?.displayName || 'there',
        userId: user.uid,
      }),
    });

    if (!response.ok) {
      const errorData = await response.json();
      throw new Error(errorData.error || 'Failed to send verification email');
    }
  };

  // Sign in with Google
  const signInWithGoogle = async (): Promise<UserCredential> => {
    const result = await signInWithPopup(auth, googleProvider);
    
    // Check if email domain is allowed (for both new and existing users)
    if (result.user?.email) {
      if (!isAllowedEmailDomain(result.user.email)) {
        // If email domain is not allowed, sign them out immediately
        await signOut(auth);
        throw new Error('access is still restricted to internal users');
      }
    }
    
    // Check if this is a new user and send welcome email
    const additionalUserInfo = (result as unknown as { _tokenResponse?: { isNewUser?: boolean } })._tokenResponse;
    if (additionalUserInfo?.isNewUser && result.user) {
      try {
        const idToken = await result.user.getIdToken();
        const response = await fetch('/api/user/send-welcome-email', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            email: result.user.email,
            displayName: result.user.displayName || 'there',
            userId: result.user.uid,
            signupMethod: 'Google OAuth',
          }),
        });
        
        const data = await response.json();
        if (response.ok) {
          console.log('✅ Welcome email sent successfully (Google):', data);
        } else {
          console.error('❌ Welcome email failed (Google):', data);
        }
      } catch (emailError) {
        // Don't block signup if email fails
        console.error('❌ Failed to send welcome email (Google):', emailError);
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
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      // Reload user to get latest emailVerified status
      // This is important when user verifies their email via the link
      if (user) {
        await user.reload();
      }
      
      const wasVerified = prevEmailVerifiedRef.current;
      const isNowVerified = user?.emailVerified ?? false;
      
      setUser(user);
      
      if (user) {
        // User is signed in, fetch their profile
        let profile = await fetchUserProfile(user.uid);
        
        // Only create profile if email is verified
        // This ensures unverified users don't have data in Firestore
        if (!profile && user.emailVerified) {
          console.log('✅ Email verified - creating user profile for', user.email);
          profile = await createUserProfile(user);
          
          // Send welcome email when email is first verified
          // Check if this is a new verification (was not verified before, now is verified)
          if (wasVerified === false && isNowVerified) {
            try {
              const idToken = await user.getIdToken();
              const response = await fetch('/api/user/send-welcome-email', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'Authorization': `Bearer ${idToken}`,
                },
                body: JSON.stringify({
                  email: user.email,
                  displayName: user.displayName || profile?.displayName || 'there',
                  userId: user.uid,
                  signupMethod: 'Email/Password',
                }),
              });
              
              if (response.ok) {
                console.log('✅ Welcome email sent after verification');
              } else {
                console.error('❌ Failed to send welcome email after verification');
              }
            } catch (emailError) {
              // Don't block verification if welcome email fails
              console.error('❌ Failed to send welcome email after verification:', emailError);
            }
          }
        }
        
        // Only set profile if user is verified (unverified users will have null profile)
        setUserProfile(user.emailVerified ? profile : null);
        
        // Identify user in PostHog when they sign in and email is verified
        if (user.emailVerified) {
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
              paymentMethodCollected: profile.paymentMethodCollected,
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
      
      setLoading(false);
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
    logout,
    updateUserProfile,
    refreshUserProfile,
    resetPassword,
    sendVerificationEmail,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
} 