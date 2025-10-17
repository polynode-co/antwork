"use client"

import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';

interface TourContextType {
  shouldShowTour: boolean;
  startTour: () => void;
  completeTour: () => void;
  skipTour: () => void;
}

const TourContext = createContext<TourContextType | undefined>(undefined);

const TOUR_COMPLETED_KEY = 'antwork_tour_completed';

export function TourProvider({ children }: { children: ReactNode }) {
  const [shouldShowTour, setShouldShowTour] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
    // Check if tour has been completed before
    const tourCompleted = localStorage.getItem(TOUR_COMPLETED_KEY);
    if (!tourCompleted) {
      // Don't show immediately, wait for trigger
      setShouldShowTour(false);
    }
  }, []);

  const startTour = () => {
    if (mounted) {
      setShouldShowTour(true);
    }
  };

  const completeTour = () => {
    setShouldShowTour(false);
    localStorage.setItem(TOUR_COMPLETED_KEY, 'true');
    // Clean up URL parameters after tour completion
    if (typeof window !== 'undefined' && window.location.search.includes('showTour=true')) {
      const url = new URL(window.location.href);
      url.searchParams.delete('showTour');
      window.history.replaceState({}, '', url.pathname);
    }
  };

  const skipTour = () => {
    setShouldShowTour(false);
    localStorage.setItem(TOUR_COMPLETED_KEY, 'true');
    // Clean up URL parameters after tour skip
    if (typeof window !== 'undefined' && window.location.search.includes('showTour=true')) {
      const url = new URL(window.location.href);
      url.searchParams.delete('showTour');
      window.history.replaceState({}, '', url.pathname);
    }
  };

  const value: TourContextType = {
    shouldShowTour,
    startTour,
    completeTour,
    skipTour,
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

