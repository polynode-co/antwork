"use client"

import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRouter, useParams } from 'next/navigation';
import { useAuth } from '@/components/auth/auth-context';
import { doc, updateDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import type { TourStep } from '@/contexts/tour-context';

export type { TourStep } from '@/contexts/tour-context';

export function GuidedTour() {
  const t = useTranslations('onboarding.tour');
  const tSteps = useTranslations('onboarding.tour.steps');
  const router = useRouter();
  const params = useParams();
  const workspaceId = params.workspaceId as string;
  const { userProfile } = useAuth();

  const [shouldShowTour, setShouldShowTour] = useState(false);
  const [currentStep, setCurrentStep] = useState(0);
  const [tooltipPosition, setTooltipPosition] = useState({ top: 0, left: 0 });
  const [tooltipStyle, setTooltipStyle] = useState<'top' | 'bottom' | 'left' | 'right'>('bottom');
  const [arrowOffset, setArrowOffset] = useState(20);
  const [waitingForTarget, setWaitingForTarget] = useState(false);
  const pollTimerRef = useRef<NodeJS.Timeout | null>(null);
  const hasTriggeredRef = useRef(false);

  // Define tour steps
  const steps: TourStep[] = useMemo(() => [
    {
      id: 'navChat',
      target: '[data-tour="nav-chat"]',
      title: tSteps('navChat.title'),
      description: tSteps('navChat.description'),
      position: 'bottom',
    },
    {
      id: 'navCompose',
      target: '[data-tour="nav-compose"]',
      title: tSteps('navCompose.title'),
      description: tSteps('navCompose.description'),
      position: 'bottom',
      action: () => router.push(`/workspace/${workspaceId}/compose`),
    },
    {
      id: 'composeScheduleTab',
      target: '[data-tour="compose-schedule-tab"]',
      title: tSteps('composeScheduleTab.title'),
      description: tSteps('composeScheduleTab.description'),
      position: 'bottom',
    },
    {
      id: 'composeAiTab',
      target: '[data-tour="compose-ai-tab"]',
      title: tSteps('composeAiTab.title'),
      description: tSteps('composeAiTab.description'),
      position: 'bottom',
    },
    {
      id: 'composePreviewTab',
      target: '[data-tour="compose-preview-tab"]',
      title: tSteps('composePreviewTab.title'),
      description: tSteps('composePreviewTab.description'),
      position: 'bottom',
    },
    {
      id: 'navPosts',
      target: '[data-tour="nav-posts"]',
      title: tSteps('navPosts.title'),
      description: tSteps('navPosts.description'),
      position: 'bottom',
      action: () => router.push(`/workspace/${workspaceId}/posts`),
    },
    {
      id: 'navCalendar',
      target: '[data-tour="nav-calendar"]',
      title: tSteps('navCalendar.title'),
      description: tSteps('navCalendar.description'),
      position: 'bottom',
      action: () => router.push(`/workspace/${workspaceId}/calendar`),
    },
    {
      id: 'navSocials',
      target: '[data-tour="nav-socials"]',
      title: tSteps('navSocials.title'),
      description: tSteps('navSocials.description'),
      position: 'bottom',
      action: () => router.push(`/workspace/${workspaceId}/socials`),
    },
    {
      id: 'navAnalytics',
      target: '[data-tour="nav-analytics"]',
      title: tSteps('navAnalytics.title'),
      description: tSteps('navAnalytics.description'),
      position: 'bottom',
      action: () => router.push(`/workspace/${workspaceId}/analytics`),
    },
  ], [tSteps, router, workspaceId]);

  // Auto-trigger from URL param — use window.location directly to avoid
  // Next.js useSearchParams issues across layout/page boundaries
  useEffect(() => {
    if (hasTriggeredRef.current || typeof window === 'undefined') return;
    // Wait for userProfile to load before checking
    if (userProfile === undefined) return;

    const check = () => {
      const url = new URL(window.location.href);
      if (url.searchParams.get('showTour') === 'true') {
        if (userProfile?.tourCompleted) return;

        hasTriggeredRef.current = true;
        setCurrentStep(0);
        setShouldShowTour(true);
      }
    };

    // Check after a delay to let the page render
    const timer = setTimeout(check, 600);
    return () => clearTimeout(timer);
  }, [userProfile]);

  const completeTour = useCallback(() => {
    setShouldShowTour(false);
    setCurrentStep(0);
    // Save to Firestore
    if (userProfile?.uid) {
      updateDoc(doc(db, 'users', userProfile.uid), { tourCompleted: true }).catch(
        (error) => console.error('Error saving tour completion:', error)
      );
    }
    if (typeof window !== 'undefined' && window.location.search.includes('showTour=true')) {
      const url = new URL(window.location.href);
      url.searchParams.delete('showTour');
      window.history.replaceState({}, '', url.pathname);
    }
  }, [userProfile?.uid]);

  const skipTour = useCallback(() => {
    completeTour();
  }, [completeTour]);

  // Clean up polling on unmount
  useEffect(() => {
    return () => {
      if (pollTimerRef.current) {
        clearTimeout(pollTimerRef.current);
      }
    };
  }, []);

  const updateTooltipPosition = useCallback(() => {
    if (!shouldShowTour || currentStep >= steps.length) return;

    const step = steps[currentStep];
    const targetElement = document.querySelector(step.target);

    if (!targetElement) {
      return;
    }

    const rect = targetElement.getBoundingClientRect();
    const preferredPosition = step.position || 'bottom';
    const tooltipWidth = 384;
    const windowWidth = window.innerWidth;

    let top = 0;
    let left = 0;
    const position: 'top' | 'bottom' | 'left' | 'right' = preferredPosition;
    let calculatedArrowOffset = 20;

    switch (preferredPosition) {
      case 'bottom':
      case 'top':
        top = preferredPosition === 'bottom' ? rect.bottom + 10 : rect.top - 10;

        if (rect.right > windowWidth * 0.6) {
          left = Math.max(10, rect.right - tooltipWidth);
          const targetCenter = rect.left + rect.width / 2;
          calculatedArrowOffset = Math.max(20, Math.min(tooltipWidth - 20, targetCenter - left));
        } else {
          left = Math.max(10, rect.left + Math.min(rect.width * 0.3, 100));
          calculatedArrowOffset = 20;
        }

        if (left + tooltipWidth > windowWidth - 10) {
          const oldLeft = left;
          left = windowWidth - tooltipWidth - 10;
          if (oldLeft !== left) {
            const targetCenter = rect.left + rect.width / 2;
            calculatedArrowOffset = Math.max(20, Math.min(tooltipWidth - 20, targetCenter - left));
          }
        }
        break;
      case 'left':
        top = rect.top + rect.height / 2;
        left = rect.left - 10;
        break;
      case 'right':
        top = rect.top + rect.height / 2;
        left = rect.right + 10;
        break;
    }

    setTooltipPosition({ top, left });
    setTooltipStyle(position);
    setArrowOffset(calculatedArrowOffset);

    targetElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [shouldShowTour, currentStep, steps]);

  // Poll for target element after navigation
  const waitForTarget = useCallback((stepIndex: number) => {
    setWaitingForTarget(true);
    let attempts = 0;
    const maxAttempts = 10; // 10 * 200ms = 2 seconds

    const poll = () => {
      if (stepIndex >= steps.length) {
        setWaitingForTarget(false);
        return;
      }

      const step = steps[stepIndex];
      const targetElement = document.querySelector(step.target);

      if (targetElement) {
        setWaitingForTarget(false);
        updateTooltipPosition();
        return;
      }

      attempts++;
      if (attempts < maxAttempts) {
        pollTimerRef.current = setTimeout(poll, 200);
      } else {
        // Target not found after 2s — skip to next step
        setWaitingForTarget(false);
        if (stepIndex < steps.length - 1) {
          setCurrentStep(stepIndex + 1);
        } else {
          completeTour();
        }
      }
    };

    poll();
  }, [steps, updateTooltipPosition, completeTour]);

  // When step changes, execute action and wait for target
  useEffect(() => {
    if (!shouldShowTour || currentStep >= steps.length) return;

    // Clear any existing poll
    if (pollTimerRef.current) {
      clearTimeout(pollTimerRef.current);
    }

    const step = steps[currentStep];

    // Execute step action if provided (e.g., navigation)
    if (step.action) {
      step.action();
    }

    // Wait for action to take effect (navigation, tab clicks, etc.), then find target
    const delay = step.action ? 400 : 150;
    const timer = setTimeout(() => {
      const targetElement = document.querySelector(step.target);
      if (targetElement) {
        updateTooltipPosition();
      } else {
        // Target not found immediately — poll for it (page may be navigating)
        waitForTarget(currentStep);
      }
    }, delay);

    window.addEventListener('resize', updateTooltipPosition);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', updateTooltipPosition);
    };
  }, [shouldShowTour, currentStep, steps, updateTooltipPosition, waitForTarget]);

  const handleNext = () => {
    if (currentStep < steps.length - 1) {
      setCurrentStep(currentStep + 1);
    } else {
      completeTour();
    }
  };

  const handlePrevious = () => {
    if (currentStep > 0) {
      setCurrentStep(currentStep - 1);
    }
  };

  if (!shouldShowTour || currentStep >= steps.length || steps.length === 0) {
    return null;
  }

  // While waiting for a target after navigation, show nothing (overlay stays hidden)
  if (waitingForTarget) {
    return null;
  }

  const step = steps[currentStep];
  const targetElement = document.querySelector(step.target);

  if (!targetElement) {
    return null;
  }

  const targetRect = targetElement.getBoundingClientRect();

  return (
    <>
      {/* Overlay */}
      <div className="fixed inset-0 z-[9998] pointer-events-none">
        {/* Dark overlay with cutout */}
        <svg className="absolute inset-0 w-full h-full">
          <defs>
            <mask id="tour-mask">
              <rect x="0" y="0" width="100%" height="100%" fill="white" />
              <rect
                x={targetRect.left - 4}
                y={targetRect.top - 4}
                width={targetRect.width + 8}
                height={targetRect.height + 8}
                rx="8"
                fill="black"
              />
            </mask>
          </defs>
          <rect
            x="0"
            y="0"
            width="100%"
            height="100%"
            fill="rgba(0, 0, 0, 0.7)"
            mask="url(#tour-mask)"
            className="pointer-events-auto"
          />
        </svg>

        {/* Highlight border around target */}
        <div
          className="absolute border-4 border-palette-gold rounded-lg animate-pulse pointer-events-none"
          style={{
            top: targetRect.top - 4,
            left: targetRect.left - 4,
            width: targetRect.width + 8,
            height: targetRect.height + 8,
          }}
        />
      </div>

      {/* Tooltip */}
      <div
        className="fixed z-[9999] pointer-events-auto"
        style={{
          top: tooltipPosition.top,
          left: tooltipPosition.left,
          transform:
            tooltipStyle === 'bottom' ? 'translateX(0)' :
            tooltipStyle === 'top' ? 'translate(0, -100%)' :
            tooltipStyle === 'right' ? 'translateY(-50%)' :
            'translate(-100%, -50%)',
        }}
      >
        <div className="bg-white dark:bg-palette-dark-lighter border border-gray-300 dark:border-palette-cream/20 rounded-lg shadow-xl p-4 max-w-sm">
          {/* Close button */}
          <button
            onClick={skipTour}
            className="absolute top-2 right-2 p-1 hover:bg-gray-100 dark:hover:bg-palette-dark rounded-full transition-colors"
          >
            <X className="h-4 w-4 text-gray-500 dark:text-gray-400" />
          </button>

          {/* Content */}
          <div className="mb-4">
            <h3 className="text-lg font-semibold text-palette-navy dark:text-palette-cream mb-2">
              {step.title}
            </h3>
            <p className="text-sm text-gray-600 dark:text-gray-400">
              {step.description}
            </p>
          </div>

          {/* Progress and navigation */}
          <div className="flex items-center justify-between">
            <div className="text-xs text-gray-500 dark:text-gray-400">
              {t('stepProgress', { current: currentStep + 1, total: steps.length })}
            </div>
            <div className="flex gap-2">
              {currentStep > 0 && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handlePrevious}
                  className="bg-white dark:bg-palette-dark border-gray-300 dark:border-palette-cream/20 text-palette-navy dark:text-palette-cream hover:bg-gray-50 dark:hover:bg-palette-dark-lighter"
                >
                  {t('previous')}
                </Button>
              )}
              <Button
                size="sm"
                onClick={handleNext}
                className="bg-palette-navy hover:bg-palette-navy/90 dark:bg-palette-orange dark:hover:bg-palette-orange/90 text-white font-semibold"
              >
                {currentStep === steps.length - 1 ? t('finish') : t('next')}
              </Button>
            </div>
          </div>

          {/* Skip button */}
          <button
            onClick={skipTour}
            className="mt-3 text-xs text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300 underline w-full text-center"
          >
            {t('skipTour')}
          </button>
        </div>

        {/* Pointer arrow */}
        <div
          className={`absolute w-0 h-0 ${
            tooltipStyle === 'bottom' ? 'border-l-[8px] border-l-transparent border-r-[8px] border-r-transparent border-b-[8px] border-b-white dark:border-b-palette-dark-lighter' :
            tooltipStyle === 'top' ? 'border-l-[8px] border-l-transparent border-r-[8px] border-r-transparent border-t-[8px] border-t-white dark:border-t-palette-dark-lighter' :
            tooltipStyle === 'right' ? 'border-t-[8px] border-t-transparent border-b-[8px] border-b-transparent border-r-[8px] border-r-white dark:border-r-palette-dark-lighter' :
            'border-t-[8px] border-t-transparent border-b-[8px] border-b-transparent border-l-[8px] border-l-white dark:border-l-palette-dark-lighter'
          }`}
          style={{
            ...(tooltipStyle === 'bottom' && {
              top: -8,
              left: arrowOffset,
            }),
            ...(tooltipStyle === 'top' && {
              bottom: -8,
              left: arrowOffset,
            }),
            ...(tooltipStyle === 'right' && {
              left: -8,
              top: '50%',
              transform: 'translateY(-50%)',
            }),
            ...(tooltipStyle === 'left' && {
              right: -8,
              top: '50%',
              transform: 'translateY(-50%)',
            }),
          }}
        />
      </div>
    </>
  );
}
