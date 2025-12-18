"use client"

import React, { useState, useEffect, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { X } from 'lucide-react';
import { useTranslations } from 'next-intl';

export interface TourStep {
  id: string;
  target: string; // CSS selector
  title: string;
  description: string;
  position?: 'top' | 'bottom' | 'left' | 'right';
  action?: () => void; // Optional action to perform when showing the step
}

interface GuidedTourProps {
  steps: TourStep[];
  isActive: boolean;
  onComplete: () => void;
  onSkip: () => void;
}

export function GuidedTour({ steps, isActive, onComplete, onSkip }: GuidedTourProps) {
  const t = useTranslations('onboarding.tour');
  const [currentStep, setCurrentStep] = useState(0);
  const [tooltipPosition, setTooltipPosition] = useState({ top: 0, left: 0 });
  const [tooltipStyle, setTooltipStyle] = useState<'top' | 'bottom' | 'left' | 'right'>('bottom');
  const [hasSkipped, setHasSkipped] = useState(false);
  const [arrowOffset, setArrowOffset] = useState(20); // Horizontal offset for arrow

  // Reset to first step when tour becomes active
  useEffect(() => {
    if (isActive) {
      setCurrentStep(0);
      setHasSkipped(false);
    }
  }, [isActive]);

  const updateTooltipPosition = useCallback(() => {
    if (!isActive || currentStep >= steps.length) return;

    const step = steps[currentStep];
    const targetElement = document.querySelector(step.target);
    
    if (!targetElement) {
      console.warn(`Tour target not found: ${step.target}`);
      return;
    }

    const rect = targetElement.getBoundingClientRect();
    const preferredPosition = step.position || 'bottom';
    const tooltipWidth = 384; // max-w-sm (24rem = 384px)
    const windowWidth = window.innerWidth;
    
    // Calculate position based on preference
    let top = 0;
    let left = 0;
    const position: 'top' | 'bottom' | 'left' | 'right' = preferredPosition;
    let calculatedArrowOffset = 20;

    switch (preferredPosition) {
      case 'bottom':
      case 'top':
        top = preferredPosition === 'bottom' ? rect.bottom + 10 : rect.top - 10;
        
        // Smart horizontal positioning to avoid overflow
        // If element is on the right side of screen, align tooltip to the right
        if (rect.right > windowWidth * 0.6) {
          // Element on right side - align tooltip's right edge with element's right edge
          left = Math.max(10, rect.right - tooltipWidth);
          // Calculate arrow position relative to tooltip (point to center of target)
          const targetCenter = rect.left + rect.width / 2;
          calculatedArrowOffset = Math.max(20, Math.min(tooltipWidth - 20, targetCenter - left));
        } else {
          // Element on left/center - offset slightly from left edge
          left = Math.max(10, rect.left + Math.min(rect.width * 0.3, 100));
          calculatedArrowOffset = 20;
        }
        
        // Ensure tooltip doesn't overflow right edge
        if (left + tooltipWidth > windowWidth - 10) {
          const oldLeft = left;
          left = windowWidth - tooltipWidth - 10;
          // Adjust arrow offset if we had to move the tooltip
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
    
    // Scroll element into view
    targetElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [isActive, currentStep, steps]);

  useEffect(() => {
    if (isActive && currentStep < steps.length) {
      // Execute step action if provided
      const step = steps[currentStep];
      if (step.action) {
        step.action();
      }

      // Small delay to ensure DOM is ready
      setTimeout(() => {
        updateTooltipPosition();
      }, 100);

      // Update position on window resize
      window.addEventListener('resize', updateTooltipPosition);
      return () => window.removeEventListener('resize', updateTooltipPosition);
    }
  }, [isActive, currentStep, steps, updateTooltipPosition]);

  const handleNext = () => {
    if (currentStep < steps.length - 1) {
      const nextStep = currentStep + 1;
      setCurrentStep(nextStep);
      setHasSkipped(false);
      
      // Check if next step's target exists, if not, skip to the one after
      setTimeout(() => {
        const nextStepTarget = steps[nextStep]?.target;
        const nextElement = document.querySelector(nextStepTarget);
        if (!nextElement && nextStep < steps.length - 1) {
          console.warn(`Skipping step ${nextStep + 1} - target not found`);
          setCurrentStep(nextStep + 1);
        }
      }, 150);
    } else {
      onComplete();
    }
  };

  const handlePrevious = () => {
    if (currentStep > 0) {
      setCurrentStep(currentStep - 1);
      setHasSkipped(false);
    }
  };

  const handleSkip = () => {
    onSkip();
  };

  if (!isActive || currentStep >= steps.length) {
    return null;
  }

  const step = steps[currentStep];
  const targetElement = document.querySelector(step.target);

  // If target not found, don't render but don't end the tour
  // The handleNext will skip to the next available step
  if (!targetElement) {
    // Auto-skip to next step if current target is missing (only once per step)
    if (currentStep < steps.length - 1 && !hasSkipped) {
      setHasSkipped(true);
      setTimeout(() => {
        setCurrentStep(currentStep + 1);
        setHasSkipped(false);
      }, 100);
    } else if (currentStep >= steps.length - 1) {
      // If on last step and element not found, complete tour
      onComplete();
    }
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
            onClick={handleSkip}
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
        <div className="bg-white border border-gray-300 rounded-lg shadow-xl p-4 max-w-sm">
          {/* Close button */}
          <button
            onClick={handleSkip}
            className="absolute top-2 right-2 p-1 hover:bg-gray-100 rounded-full transition-colors"
          >
            <X className="h-4 w-4 text-gray-500" />
          </button>

          {/* Content */}
          <div className="mb-4">
            <h3 className="text-lg font-semibold text-palette-navy mb-2">
              {step.title}
            </h3>
            <p className="text-sm text-gray-600">
              {step.description}
            </p>
          </div>

          {/* Progress and navigation */}
          <div className="flex items-center justify-between">
            <div className="text-xs text-gray-500">
              {t('stepProgress', { current: currentStep + 1, total: steps.length })}
            </div>
            <div className="flex gap-2">
              {currentStep > 0 && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handlePrevious}
                  className="bg-white border-gray-300 text-palette-navy hover:bg-gray-50"
                >
                  {t('previous')}
                </Button>
              )}
              <Button
                size="sm"
                onClick={handleNext}
                className="bg-palette-navy hover:bg-palette-navy/90 text-white font-semibold"
              >
                {currentStep === steps.length - 1 ? t('finish') : t('next')}
              </Button>
            </div>
          </div>

          {/* Skip button */}
          <button
            onClick={handleSkip}
            className="mt-3 text-xs text-gray-500 hover:text-gray-700 underline w-full text-center"
          >
            {t('skipTour')}
          </button>
        </div>

        {/* Pointer arrow */}
        <div
          className="absolute w-0 h-0"
          style={{
            ...(tooltipStyle === 'bottom' && {
              top: -8,
              left: arrowOffset,
              borderLeft: '8px solid transparent',
              borderRight: '8px solid transparent',
              borderBottom: '8px solid white',
            }),
            ...(tooltipStyle === 'top' && {
              bottom: -8,
              left: arrowOffset,
              borderLeft: '8px solid transparent',
              borderRight: '8px solid transparent',
              borderTop: '8px solid white',
            }),
            ...(tooltipStyle === 'right' && {
              left: -8,
              top: '50%',
              transform: 'translateY(-50%)',
              borderTop: '8px solid transparent',
              borderBottom: '8px solid transparent',
              borderRight: '8px solid white',
            }),
            ...(tooltipStyle === 'left' && {
              right: -8,
              top: '50%',
              transform: 'translateY(-50%)',
              borderTop: '8px solid transparent',
              borderBottom: '8px solid transparent',
              borderLeft: '8px solid white',
            }),
          }}
        />
      </div>
    </>
  );
}

