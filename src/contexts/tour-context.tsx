"use client"

import React, { createContext, useContext, useState, useCallback, ReactNode } from 'react';
import { useAuth } from '@/components/auth/auth-context';
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase';

export interface TourStep {
  id: string;
  target: string; // CSS selector
  title: string;
  description: string;
  position?: 'top' | 'bottom' | 'left' | 'right';
  action?: () => void; // Optional action to perform when showing the step
}

interface TourContextType {
  shouldShowTour: boolean;
  currentStep: number;
  tourSteps: TourStep[];
  startTour: (steps: TourStep[]) => void;
  completeTour: () => void;
  skipTour: () => void;
  setCurrentStep: (step: number) => void;
}

const TourContext = createContext<TourContextType | undefined>(undefined);

export function TourProvider({ children }: { children: ReactNode }) {
  const { userProfile } = useAuth();
  const [shouldShowTour, setShouldShowTour] = useState(false);
  const [currentStep, setCurrentStep] = useState(0);
  const [tourSteps, setTourSteps] = useState<TourStep[]>([]);

  const startTour = useCallback((steps: TourStep[]) => {
    // Check if tour was already completed (from Firestore user profile)
    if (userProfile?.tourCompleted) {
      return;
    }

    setTourSteps(steps);
    setCurrentStep(0);
    setShouldShowTour(true);
  }, [userProfile?.tourCompleted]);

  const markTourCompleted = useCallback(async () => {
    setShouldShowTour(false);
    setCurrentStep(0);
    setTourSteps([]);

    // Save to Firestore
    if (userProfile?.uid) {
      try {
        await updateDoc(doc(db, 'users', userProfile.uid), { tourCompleted: true });
      } catch (error) {
        console.error('Error saving tour completion:', error);
      }
    }

    // Clean up URL parameters
    if (typeof window !== 'undefined' && window.location.search.includes('showTour=true')) {
      const url = new URL(window.location.href);
      url.searchParams.delete('showTour');
      window.history.replaceState({}, '', url.pathname);
    }
  }, [userProfile?.uid]);

  const completeTour = useCallback(() => {
    markTourCompleted();
  }, [markTourCompleted]);

  const skipTour = useCallback(() => {
    markTourCompleted();
  }, [markTourCompleted]);

  const value: TourContextType = {
    shouldShowTour,
    currentStep,
    tourSteps,
    startTour,
    completeTour,
    skipTour,
    setCurrentStep,
  };

  return (
    <TourContext.Provider value={value}>
      {children}
    </TourContext.Provider>
  );
}

export function useTour() {
  const context = useContext(TourContext);
  if (context === undefined) {
    throw new Error('useTour must be used within a TourProvider');
  }
  return context;
}
