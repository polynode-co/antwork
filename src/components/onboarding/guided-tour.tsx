"use client"

import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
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
      id: 'compose',
      target: '[data-tour="compose"]',
      title: tSteps('compose.title'),
      description: tSteps('compose.description'),
      position: 'right',
      action: () => router.push(`/workspace/${workspaceId}/compose`),
    },
    {
      id: 'composeEditor',
      target: '[data-tour="compose-editor"]',
      title: tSteps('composeEditor.title'),
      description: tSteps('composeEditor.description'),
      position: 'bottom',
    },
    {
      id: 'composeScheduleTab',
      target: '[data-tour="compose-schedule-tab"]',
      title: tSteps('composeScheduleTab.title'),
      description: tSteps('composeScheduleTab.description'),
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
      id: 'posts',
      target: '[data-tour="posts"]',
      title: tSteps('posts.title'),
      description: tSteps('posts.description'),
      position: 'right',
      action: () => router.push(`/workspace/${workspaceId}/posts`),
    },
    {
      id: 'calendar',
      target: '[data-tour="calendar"]',
      title: tSteps('calendar.title'),
      description: tSteps('calendar.description'),
      position: 'right',
      action: () => router.push(`/workspace/${workspaceId}/calendar`),
    },
    {
      id: 'media',
      target: '[data-tour="media"]',
      title: tSteps('media.title'),
      description: tSteps('media.description'),
      position: 'right',
      action: () => router.push(`/workspace/${workspaceId}/media`),
    },
    {
      id: 'socials',
      target: '[data-tour="socials-page"]',
      title: tSteps('socials.title'),
      description: tSteps('socials.description'),
      position: 'bottom',
      action: () => router.push(`/workspace/${workspaceId}/socials`),
    },
    {
      id: 'analytics',
      target: '[data-tour="quick-stats"]',
      title: tSteps('analytics.title'),
      description: tSteps('analytics.description'),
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

    // Clamp top so tooltip doesn't overflow viewport
    const minTop = position === 'right' || position === 'left' ? 120 : 10;
    top = Math.max(minTop, top);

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
        <svg className="absolute inset-0 w-full h-full">
          <defs>
            <mask id="tour-mask">
              <rect x="0" y="0" width="100%" height="100%" fill="white" />
              <rect
                x={targetRect.left - 4}
                y={targetRect.top - 4}
                width={targetRect.width + 8}
                height={targetRect.height + 8}
                rx="4"
                fill="black"
              />
            </mask>
          </defs>
          <rect
            x="0"
            y="0"
            width="100%"
            height="100%"
            fill="rgba(0, 0, 0, 0.75)"
            mask="url(#tour-mask)"
            className="pointer-events-auto"
          />
        </svg>

        {/* Highlight border */}
        <div
          className="absolute border-2 border-palette-orange rounded pointer-events-none"
          style={{
            top: targetRect.top - 4,
            left: targetRect.left - 4,
            width: targetRect.width + 8,
            height: targetRect.height + 8,
            boxShadow: '0 0 0 2px rgba(249, 115, 22, 0.2)',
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
        <div className="bg-[#0F0F0F] border border-[#2a2a2a] shadow-2xl p-4 max-w-sm">
          {/* Close */}
          <button
            onClick={skipTour}
            className="absolute top-3 right-3 p-0.5 hover:bg-[#1a1a1a] transition-colors"
          >
            <X className="h-3.5 w-3.5 text-[#4B5563]" />
          </button>

          {/* Step indicator */}
          <div className="flex items-center gap-1.5 mb-3">
            <span className="font-jetbrains text-[10px] text-palette-orange tracking-wider">
              {'// '}{t('stepProgress', { current: currentStep + 1, total: steps.length })}
            </span>
          </div>

          {/* Content */}
          <div className="mb-4">
            <h3 className="font-jetbrains text-sm font-bold text-[#FAFAFA] mb-1.5 lowercase">
              {step.title}
            </h3>
            <p className="font-ibm-plex text-xs text-[#6B7280] leading-relaxed">
              {step.description}
            </p>
          </div>

          {/* Progress dots */}
          <div className="flex items-center gap-1 mb-4">
            {steps.map((_, i) => (
              <div
                key={i}
                className={`h-1 rounded-full transition-all ${
                  i === currentStep
                    ? 'w-4 bg-palette-orange'
                    : i < currentStep
                    ? 'w-1.5 bg-palette-orange/40'
                    : 'w-1.5 bg-[#2a2a2a]'
                }`}
              />
            ))}
          </div>

          {/* Navigation */}
          <div className="flex items-center justify-between">
            <button
              onClick={skipTour}
              className="font-jetbrains text-[10px] text-[#4B5563] hover:text-[#9CA3AF] transition-colors"
            >
              {t('skipTour')}
            </button>
            <div className="flex gap-2">
              {currentStep > 0 && (
                <button
                  onClick={handlePrevious}
                  className="font-jetbrains text-xs text-[#9CA3AF] hover:text-[#FAFAFA] px-3 py-1.5 border border-[#2a2a2a] hover:border-[#444] transition-colors"
                >
                  {t('previous')}
                </button>
              )}
              <button
                onClick={handleNext}
                className="font-jetbrains text-xs font-semibold text-[#0A0A0A] bg-palette-orange hover:bg-palette-orange/90 px-4 py-1.5 transition-colors"
              >
                {currentStep === steps.length - 1 ? t('finish') : t('next')}
              </button>
            </div>
          </div>
        </div>

        {/* Arrow */}
        <div
          className={`absolute w-0 h-0 ${
            tooltipStyle === 'bottom' ? 'border-l-[8px] border-l-transparent border-r-[8px] border-r-transparent border-b-[8px] border-b-[#0F0F0F]' :
            tooltipStyle === 'top' ? 'border-l-[8px] border-l-transparent border-r-[8px] border-r-transparent border-t-[8px] border-t-[#0F0F0F]' :
            tooltipStyle === 'right' ? 'border-t-[8px] border-t-transparent border-b-[8px] border-b-transparent border-r-[8px] border-r-[#0F0F0F]' :
            'border-t-[8px] border-t-transparent border-b-[8px] border-b-transparent border-l-[8px] border-l-[#0F0F0F]'
          }`}
          style={{
            ...(tooltipStyle === 'bottom' && { top: -8, left: arrowOffset }),
            ...(tooltipStyle === 'top' && { bottom: -8, left: arrowOffset }),
            ...(tooltipStyle === 'right' && { left: -8, top: '50%', transform: 'translateY(-50%)' }),
            ...(tooltipStyle === 'left' && { right: -8, top: '50%', transform: 'translateY(-50%)' }),
          }}
        />
      </div>
    </>
  );
}
