"use client"

import React, { createContext, useContext, useState, useCallback, ReactNode } from 'react';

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

const TOUR_COMPLETED_KEY = 'antwork_tour_completed';

export function TourProvider({ children }: { children: ReactNode }) {
  const [shouldShowTour, setShouldShowTour] = useState(false);
  const [currentStep, setCurrentStep] = useState(0);
  const [tourSteps, setTourSteps] = useState<TourStep[]>([]);

  const startTour = useCallback((steps: TourStep[]) => {
    const tourCompleted = localStorage.getItem(TOUR_COMPLETED_KEY);

    // Check if tour was already completed
    if (tourCompleted === 'true') {
      return;
    }

    setTourSteps(steps);
    setCurrentStep(0);
    setShouldShowTour(true);
  }, []);

  const completeTour = useCallback(() => {
    setShouldShowTour(false);
    setCurrentStep(0);
    setTourSteps([]);
    localStorage.setItem(TOUR_COMPLETED_KEY, 'true');
    // Clean up URL parameters after tour completion
    if (typeof window !== 'undefined' && window.location.search.includes('showTour=true')) {
      const url = new URL(window.location.href);
      url.searchParams.delete('showTour');
      window.history.replaceState({}, '', url.pathname);
    }
  }, []);

  const skipTour = useCallback(() => {
    setShouldShowTour(false);
    setCurrentStep(0);
    setTourSteps([]);
    localStorage.setItem(TOUR_COMPLETED_KEY, 'true');
    // Clean up URL parameters after tour skip
    if (typeof window !== 'undefined' && window.location.search.includes('showTour=true')) {
      const url = new URL(window.location.href);
      url.searchParams.delete('showTour');
      window.history.replaceState({}, '', url.pathname);
    }
  }, []);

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
