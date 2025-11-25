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

  // Helper function to check if email is whitelisted
  const checkEmailWhitelist = async (email: string): Promise<void> => {
    const response = await fetch('/api/auth/check-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    });
    
    const data = await response.json();
    if (!data.allowed) {
      throw new Error(data.message || 'This email is not authorized for beta access');
    }
  };

  // Sign in with email and password
  const signIn = async (email: string, password: string): Promise<UserCredential> => {
    // Check if email is whitelisted before signing in
    await checkEmailWhitelist(email);
    return signInWithEmailAndPassword(auth, email, password);
  };

  // Sign up with email and password
  const signUp = async (email: string, password: string, displayName?: string): Promise<UserCredential> => {
    // Check if email is whitelisted before creating account
    await checkEmailWhitelist(email);
    
    const result = await createUserWithEmailAndPassword(auth, email, password);
    
    // Update display name if provided
    if (displayName && result.user) {
      await updateProfile(result.user, { displayName });
    }

    // Send welcome email to new user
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
          displayName: displayName || result.user.displayName || 'there',
          userId: result.user.uid,
          signupMethod: 'Email/Password',
        }),
      });
      
      const data = await response.json();
      if (response.ok) {
        console.log('✅ Welcome email sent successfully:', data);
      } else {
        console.error('❌ Welcome email failed:', data);
      }
    } catch (emailError) {
      // Don't block signup if email fails
      console.error('❌ Failed to send welcome email:', emailError);
    }

    return result;
  };

  // Sign in with Google
  const signInWithGoogle = async (): Promise<UserCredential> => {
    const result = await signInWithPopup(auth, googleProvider);
    
    // Check if email is whitelisted (for both new and existing users)
    if (result.user?.email) {
      try {
        await checkEmailWhitelist(result.user.email);
      } catch (error) {
        // If email is not whitelisted, sign them out immediately
        await signOut(auth);
        throw error;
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

  // Monitor authentication state
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setUser(user);
      
      if (user) {
        // Check if email is whitelisted before allowing access
        if (user.email) {
          try {
            const response = await fetch('/api/auth/check-email', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ email: user.email }),
            });
            const data = await response.json();
            
            if (!data.allowed) {
              // Email not whitelisted - sign them out
              console.warn('🚫 User email not in whitelist, signing out:', user.email);
              await signOut(auth);
              setUserProfile(null);
              setLoading(false);
              return;
            }
          } catch (error) {
            console.error('Error checking email whitelist:', error);
            // On error, sign out for security (fail closed)
            await signOut(auth);
            setUserProfile(null);
            setLoading(false);
            return;
          }
        }
        
        // User is signed in and whitelisted, fetch their profile
        let profile = await fetchUserProfile(user.uid);
        
        // If no profile exists, create one
        if (!profile) {
          profile = await createUserProfile(user);
        }
        
        setUserProfile(profile);
      } else {
        // User is signed out
        setUserProfile(null);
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
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
} 