"use client"

import React, { useState, useEffect, useMemo, useCallback } from 'react'
import { useWorkspace } from '@/contexts/workspace-context'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Stepper, type StepperStep } from '@/components/ui/stepper'
import { Heart, Users, FileText, Loader2 } from 'lucide-react'
import { BrandDNA } from '@/types/database'
import { DatabaseService } from '@/services/database-service'
import { BrandDnaFormContent } from './brand-dna-form-content'
import { 
  calculateBrandIdentityCompletion, 
  calculateTargetAudienceCompletion, 
  calculateContentGuidelinesCompletion 
} from '@/lib/brand-dna-completion'
import { cn } from '@/components/ui/utils'

interface BrandDnaModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  initialStep?: number
}

export function BrandDnaModal({ open, onOpenChange, initialStep = 1 }: BrandDnaModalProps) {
  const { currentWorkspace } = useWorkspace()
  
  const [currentStep, setCurrentStep] = useState(initialStep)
  const [visitedSteps, setVisitedSteps] = useState<Set<number>>(new Set([1]))
  const [isLoading, setIsLoading] = useState(true)
  const [brandDna, setBrandDna] = useState<BrandDNA | null>(null)
  const [completion, setCompletion] = useState({
    brandIdentity: 0,
    targetAudience: 0,
    contentGuidelines: 0
  })

  // Load brand DNA when modal opens
  useEffect(() => {
    if (!open || !currentWorkspace) return

    const loadBrandDna = async () => {
      setIsLoading(true)
      try {
        const brandDnaDoc = await DatabaseService.getDoc(
          `brand_dna/${currentWorkspace.id}`
        )
        
        if (brandDnaDoc.exists()) {
          const dna = brandDnaDoc.data() as BrandDNA
          setBrandDna(dna)
          
          // Calculate completion
          const brandIdentityCompletion = calculateBrandIdentityCompletion(dna)
          const targetAudienceCompletion = calculateTargetAudienceCompletion(dna)
          const contentGuidelinesCompletion = calculateContentGuidelinesCompletion(dna)
          
          setCompletion({
            brandIdentity: brandIdentityCompletion,
            targetAudience: targetAudienceCompletion,
            contentGuidelines: contentGuidelinesCompletion
          })
        } else {
          // Initialize with workspace name if no DNA exists
          setBrandDna({
            workspaceId: currentWorkspace.id,
            brandIdentity: {
              brandName: currentWorkspace.name || ''
            },
            targetAudience: {},
            contentGuidelines: {}
          })
          setCompletion({
            brandIdentity: 0,
            targetAudience: 0,
            contentGuidelines: 0
          })
        }
      } catch (error) {
        console.error('Error loading brand DNA:', error)
      } finally {
        setIsLoading(false)
      }
    }

    loadBrandDna()
  }, [open, currentWorkspace])

  // Reset step when modal opens
  useEffect(() => {
    if (open) {
      setCurrentStep(initialStep)
      setVisitedSteps(new Set([1]))
    }
  }, [open, initialStep])

  // Update visited steps when step changes
  useEffect(() => {
    setVisitedSteps(prev => {
      const newSet = new Set(prev)
      newSet.add(currentStep)
      return newSet
    })
  }, [currentStep])

  const steps: StepperStep[] = useMemo(() => [
    {
      number: 1,
      title: 'Brand Identity',
      description: `${completion.brandIdentity}% complete`,
      icon: <Heart className="w-4 h-4" />,
      isComplete: completion.brandIdentity === 100
    },
    {
      number: 2,
      title: 'Target Audience',
      description: `${completion.targetAudience}% complete`,
      icon: <Users className="w-4 h-4" />,
      isComplete: completion.targetAudience === 100
    },
    {
      number: 3,
      title: 'Content Guidelines',
      description: `${completion.contentGuidelines}% complete`,
      icon: <FileText className="w-4 h-4" />,
      isComplete: completion.contentGuidelines === 100
    }
  ], [completion])

  const handleStepClick = (stepNumber: number) => {
    // Allow navigation to any step at any time
    setCurrentStep(stepNumber)
    setVisitedSteps(prev => {
      const newSet = new Set(prev)
      newSet.add(stepNumber)
      return newSet
    })
  }

  const handleDataChange = useCallback((updatedBrandDna: BrandDNA) => {
    setBrandDna(updatedBrandDna)
    
    // Recalculate completion
    const brandIdentityCompletion = calculateBrandIdentityCompletion(updatedBrandDna)
    const targetAudienceCompletion = calculateTargetAudienceCompletion(updatedBrandDna)
    const contentGuidelinesCompletion = calculateContentGuidelinesCompletion(updatedBrandDna)
    
    setCompletion({
      brandIdentity: brandIdentityCompletion,
      targetAudience: targetAudienceCompletion,
      contentGuidelines: contentGuidelinesCompletion
    })
    
    // Don't call refreshData here as it can cause the modal to close
    // Data is saved directly to the database, so no refresh is needed
  }, [])

  if (!currentWorkspace) {
    return null
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent 
        className={cn(
          "max-w-[90vw] w-full max-h-[90vh] p-0 gap-0",
          "sm:max-w-5xl"
        )}
      >
        <DialogHeader className="px-6 pt-6 pb-4 border-b border-gray-200">
          <div className="flex items-center justify-between">
            <div>
              <DialogTitle className="text-2xl font-bold text-palette-navy">
                Brand DNA
              </DialogTitle>
            </div>
          </div>
        </DialogHeader>

        <div className="flex flex-col md:flex-row h-[calc(90vh-120px)] overflow-hidden">
          {/* Sidebar with Stepper - Hidden on mobile, shown on desktop */}
          <div className="hidden md:flex flex-col w-64 border-r border-gray-200 bg-gray-50 p-6">
            <Stepper
              steps={steps}
              currentStep={currentStep}
              visitedSteps={visitedSteps}
              onStepClick={handleStepClick}
              orientation="vertical"
            />
            
            {/* Progress Bar */}
            <div className="mt-auto pt-6 border-t border-gray-200">
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm text-gray-600">Overall Progress</span>
                <span className="text-sm font-semibold text-palette-navy">
                  {Math.round((completion.brandIdentity + completion.targetAudience + completion.contentGuidelines) / 3)}%
                </span>
              </div>
              <div className="h-2 bg-gray-200 rounded-full overflow-hidden">
                <div 
                  className="h-full bg-palette-gold rounded-full transition-all duration-500 ease-out"
                  style={{ 
                    width: `${(completion.brandIdentity + completion.targetAudience + completion.contentGuidelines) / 3}%` 
                  }}
                />
              </div>
            </div>
          </div>

          {/* Main Content Area */}
          <div className="flex-1 flex flex-col overflow-hidden">
            {/* Mobile Step Indicator */}
            <div className="md:hidden px-6 py-4 border-b border-gray-200 bg-gray-50">
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm font-medium text-gray-700">
                  Step {currentStep} of {steps.length}
                </span>
                <span className="text-sm text-gray-500">
                  {steps[currentStep - 1]?.title}
                </span>
              </div>
              <div className="h-1.5 bg-gray-200 rounded-full overflow-hidden">
                <div 
                  className="h-full bg-palette-gold rounded-full transition-all duration-500 ease-out"
                  style={{ width: `${(currentStep / steps.length) * 100}%` }}
                />
              </div>
            </div>

            {/* Form Content - Scrollable */}
            <div className="flex-1 overflow-y-auto px-6 py-6 [&_input]:border-gray-300 [&_textarea]:border-gray-300 [&_select]:border-gray-300">
              {isLoading ? (
                <div className="flex items-center justify-center h-full">
                  <Loader2 className="w-8 h-8 animate-spin text-palette-navy" />
                </div>
              ) : brandDna ? (
                <BrandDnaFormContent
                  brandDna={brandDna}
                  currentStep={currentStep}
                  onDataChange={handleDataChange}
                  workspaceId={currentWorkspace.id}
                />
              ) : null}
            </div>

          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

