"use client"

import React from 'react'
import { Check } from 'lucide-react'
import { cn } from './utils'

export interface StepperStep {
  number: number
  title: string
  description?: string
  icon?: React.ReactNode
  isComplete?: boolean
}

export interface StepperProps {
  steps: StepperStep[]
  currentStep: number
  visitedSteps?: Set<number>
  onStepClick?: (stepNumber: number) => void
  className?: string
  orientation?: 'horizontal' | 'vertical'
}

export function Stepper({
  steps,
  currentStep,
  visitedSteps,
  onStepClick,
  className,
  orientation = 'vertical'
}: StepperProps) {
  const isStepVisited = (stepNumber: number) => {
    if (visitedSteps) {
      return visitedSteps.has(stepNumber)
    }
    return stepNumber < currentStep
  }

  const isStepClickable = () => {
    // Allow clicking on any step if onStepClick is provided
    return onStepClick !== undefined
  }

  if (orientation === 'horizontal') {
    return (
      <div className={cn("flex items-center justify-between w-full", className)}>
        {steps.map((step, index) => {
          const isVisited = isStepVisited(step.number)
          const isCurrent = currentStep === step.number
          const isClickable = isStepClickable()
          const isLast = index === steps.length - 1

          return (
            <React.Fragment key={step.number}>
              <div className="flex flex-col items-center flex-1">
                <button
                  type="button"
                  onClick={() => isClickable && onStepClick?.(step.number)}
                  disabled={!isClickable}
                  className={cn(
                    "w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold transition-all mb-2",
                    isCurrent
                      ? "bg-palette-navy text-white"
                      : isVisited
                      ? "bg-palette-gold text-palette-navy"
                      : "bg-gray-200 text-gray-500",
                    isClickable && "cursor-pointer hover:scale-105",
                    !isClickable && "cursor-not-allowed"
                  )}
                >
              {isVisited && !isCurrent && step.isComplete ? (
                <Check className="w-5 h-5" />
              ) : (
                step.number
              )}
                </button>
                <div className="text-center">
                  <div
                    className={cn(
                      "text-sm font-medium transition-all",
                      isCurrent
                        ? "text-palette-navy"
                        : isVisited
                        ? "text-gray-700"
                        : "text-gray-400"
                    )}
                  >
                    {step.title}
                  </div>
                  {step.description && (
                    <div className="text-xs text-gray-500 mt-1">
                      {step.description}
                    </div>
                  )}
                </div>
              </div>
              {!isLast && (
                <div
                  className={cn(
                    "flex-1 h-0.5 mx-2 transition-all",
                    isVisited ? "bg-palette-gold" : "bg-gray-200"
                  )}
                />
              )}
            </React.Fragment>
          )
        })}
      </div>
    )
  }

  // Vertical orientation (default)
  return (
    <div className={cn("space-y-2", className)}>
      {steps.map((step, index) => {
        const isVisited = isStepVisited(step.number)
        const isCurrent = currentStep === step.number
        const isClickable = isStepClickable()
        const isLast = index === steps.length - 1

        return (
          <div key={step.number} className="relative">
            <div
              onClick={() => isClickable && onStepClick?.(step.number)}
              className={cn(
                "flex items-center gap-4 transition-all rounded-xl p-3 -mx-2 relative z-10",
                isCurrent 
                  ? "bg-gradient-to-r from-palette-navy/10 to-palette-navy/5 shadow-sm" 
                  : "",
                isClickable
                  ? "cursor-pointer hover:bg-gray-50/80 hover:shadow-sm"
                  : "cursor-not-allowed opacity-60"
              )}
            >
              <div
                className={cn(
                  "w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold transition-all flex-shrink-0 shadow-sm",
                  isCurrent
                    ? "bg-gradient-to-br from-palette-navy to-palette-navy/90 text-white ring-2 ring-palette-navy/20"
                    : isVisited
                    ? "bg-gradient-to-br from-palette-orange to-palette-orange/90 text-white shadow-md"
                    : "bg-gray-200 text-gray-500"
                )}
              >
                {isVisited && !isCurrent && step.isComplete ? (
                  <Check className="w-5 h-5" />
                ) : step.icon ? (
                  <div className={cn(
                    isCurrent ? "text-white" : isVisited ? "text-white" : "text-gray-500"
                  )}>
                    {step.icon}
                  </div>
                ) : (
                  step.number
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div
                  className={cn(
                    "text-sm font-semibold transition-all",
                    isCurrent
                      ? "text-palette-navy"
                      : isVisited
                      ? "text-gray-800"
                      : "text-gray-400"
                  )}
                >
                  {step.title}
                </div>
                {step.description && (
                  <div className={cn(
                    "text-xs mt-0.5 truncate transition-colors",
                    isCurrent ? "text-gray-600" : "text-gray-500"
                  )}>
                    {step.description}
                  </div>
                )}
              </div>
            </div>
            {!isLast && (
              <div
                className={cn(
                  "absolute left-[21px] top-[52px] w-0.5 transition-all duration-300",
                  isVisited ? "bg-gradient-to-b from-palette-orange to-palette-orange/50 h-8" : "bg-gray-200 h-8"
                )}
              />
            )}
          </div>
        )
      })}
    </div>
  )
}

