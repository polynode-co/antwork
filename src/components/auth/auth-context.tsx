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

  // Helper function to check if email is whitelisted with caching
  const checkEmailWhitelist = async (email: string, useCache = true): Promise<boolean> => {
    const cacheKey = `email_whitelist_${email.toLowerCase().trim()}`;
    const cacheExpiryKey = `${cacheKey}_expiry`;
    const isDevelopment = process.env.NODE_ENV === 'development';
    
    // Check cache first if enabled
    if (useCache && typeof window !== 'undefined') {
      try {
        const cached = sessionStorage.getItem(cacheKey);
        const expiry = sessionStorage.getItem(cacheExpiryKey);
        
        if (cached && expiry) {
          const now = Date.now();
          const expiryTime = parseInt(expiry, 10);
          
          // Cache is valid for 5 minutes
          if (now < expiryTime) {
            return cached === 'true';
          }
        }
      } catch (error) {
        // Ignore cache errors
        console.warn('Cache read error:', error);
      }
    }
    
    try {
      const response = await fetch('/api/public/auth/check-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      
      if (!response.ok) {
        throw new Error(`API returned ${response.status}`);
      }
      
      const data = await response.json();
      
      // Cache the result
      if (typeof window !== 'undefined') {
        try {
          const expiryTime = Date.now() + 5 * 60 * 1000; // 5 minutes
          sessionStorage.setItem(cacheKey, data.allowed ? 'true' : 'false');
          sessionStorage.setItem(cacheExpiryKey, expiryTime.toString());
        } catch (error) {
          // Ignore cache write errors
          console.warn('Cache write error:', error);
        }
      }
      
      return data.allowed;
    } catch (error) {
      console.error('Error checking email whitelist:', error);
      
      // In development, if API fails, check cache as fallback
      if (isDevelopment && useCache && typeof window !== 'undefined') {
        try {
          const cached = sessionStorage.getItem(cacheKey);
          if (cached !== null) {
            console.warn('⚠️ API check failed, using cached whitelist result:', cached === 'true');
            return cached === 'true';
          }
        } catch {
          // Ignore cache errors
        }
      }
      
      // In development, if we have no cache and API fails, allow access to prevent logout loops
      // This prevents repeated sign-ins during development when server restarts
      if (isDevelopment) {
        console.warn('⚠️ API check failed in development, allowing access to prevent logout loops');
        return true;
      }
      
      // In production, fail closed (deny access on error)
      return false;
    }
  };

  // Sign in with email and password
  const signIn = async (email: string, password: string): Promise<UserCredential> => {
    // Check if email is whitelisted before signing in
    const isAllowed = await checkEmailWhitelist(email, false); // Don't use cache on sign-in
    if (!isAllowed) {
      throw new Error('This email is not authorized for beta access');
    }
    return signInWithEmailAndPassword(auth, email, password);
  };

  // Sign up with email and password
  const signUp = async (email: string, password: string, displayName?: string): Promise<UserCredential> => {
    // Check if email is whitelisted before creating account
    const isAllowed = await checkEmailWhitelist(email, false); // Don't use cache on sign-up
    if (!isAllowed) {
      throw new Error('This email is not authorized for beta access');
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
        const response = await fetch('/api/app/user/send-verification-email', {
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
    // Check if email is whitelisted before sending reset email
    const isAllowed = await checkEmailWhitelist(email, false);
    if (!isAllowed) {
      throw new Error('This email is not authorized for beta access');
    }

    // Send password reset email via custom API endpoint
    const response = await fetch('/api/app/user/send-password-reset', {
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
    const response = await fetch('/api/app/user/send-verification-email', {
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
    
    // Check if email is whitelisted (for both new and existing users)
    if (result.user?.email) {
      const isAllowed = await checkEmailWhitelist(result.user.email, false); // Don't use cache on sign-in
      if (!isAllowed) {
        // If email is not whitelisted, sign them out immediately
        await signOut(auth);
        throw new Error('This email is not authorized for beta access');
      }
    }
    
    // Check if this is a new user and send welcome email
    const additionalUserInfo = (result as unknown as { _tokenResponse?: { isNewUser?: boolean } })._tokenResponse;
    if (additionalUserInfo?.isNewUser && result.user) {
      try {
        const idToken = await result.user.getIdToken();
        const response = await fetch('/api/app/user/send-welcome-email', {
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
      // Then sign out from Firebase
      await signOut(auth);
    } catch (error) {
      console.error('Error during logout:', error);
      // Even if Firebase logout fails, clear local state
      setUserProfile(null);
      setUser(null);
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
        // Check if email is whitelisted before allowing access
        if (user.email) {
          // Use cached result to avoid repeated API calls during hot reloads
          const isAllowed = await checkEmailWhitelist(user.email, true);
          
          if (!isAllowed) {
            // Email not whitelisted - sign them out
            console.warn('🚫 User email not in whitelist, signing out:', user.email);
            await signOut(auth);
            setUserProfile(null);
            setLoading(false);
            return;
          }
        }
        
        // User is signed in and whitelisted, fetch their profile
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
              const response = await fetch('/api/app/user/send-welcome-email', {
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
        
        // Update previous verification status
        prevEmailVerifiedRef.current = user.emailVerified;
      } else {
        // User is signed out
        setUserProfile(null);
        prevEmailVerifiedRef.current = null;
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