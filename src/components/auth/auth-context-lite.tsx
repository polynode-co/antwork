'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  User,
  onAuthStateChanged,
} from 'firebase/auth';
import { auth } from '@/lib/firebase-auth';
import { resolveAuth } from '@/lib/resolve-auth';

// Lite version of AuthContext for public pages
// Only provides basic auth state without Firestore operations
interface AuthContextLiteType {
  user: User | null;
  loading: boolean;
}

const AuthContextLite = createContext<AuthContextLiteType | undefined>(undefined);

export function useAuth() {
  const context = useContext(AuthContextLite);
  if (context === undefined) {
    // Return default values instead of throwing error for better SSR compatibility
    return { user: null, loading: false };
  }
  return context;
}

interface AuthProviderLiteProps {
  children: React.ReactNode;
}

export function AuthProviderLite({ children }: AuthProviderLiteProps) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  // Monitor authentication state (lightweight - no Firestore calls)
  useEffect(() => {
    // `resolveAuth`: the `auth` binding can read undefined after a client-side
    // navigation (#3426); null means no Firebase app, so the page is signed out.
    const instance = resolveAuth(auth);
    if (!instance) {
      setLoading(false);
      return;
    }
    const unsubscribe = onAuthStateChanged(instance, async (user) => {
      setUser(user);
      setLoading(false);
    });

    return unsubscribe;
  }, []);

  const value: AuthContextLiteType = {
    user,
    loading,
  };

  return <AuthContextLite.Provider value={value}>{children}</AuthContextLite.Provider>;
}
