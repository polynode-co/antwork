"use client"

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { useWorkspace } from '@/contexts/workspace-context'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Stepper, type StepperStep } from '@/components/ui/stepper'
import { Heart, FileText, Loader2 } from 'lucide-react'
import { BrandDNA, BrandIdentity } from '@/types/database'
import { DatabaseService } from '@/services/database-service'
import { BrandDnaFormContent } from './brand-dna-form-content'
import { 
  calculateBrandIdentityCompletion, 
  calculateContentGuidelinesCompletion 
} from '@/lib/brand-dna-completion'
import { cn } from '@/components/ui/utils'
import { useTranslations } from 'next-intl'

interface BrandDnaModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  initialStep?: number
}

export function BrandDnaModal({ open, onOpenChange, initialStep = 1 }: BrandDnaModalProps) {
  const { currentWorkspace, refreshData } = useWorkspace()
  const t = useTranslations('dashboard.brandDna')
  
  const [currentStep, setCurrentStep] = useState(initialStep)
  const [visitedSteps, setVisitedSteps] = useState<Set<number>>(new Set([1]))
  const [isLoading, setIsLoading] = useState(true)
  const [brandDna, setBrandDna] = useState<BrandDNA | null>(null)
  const [completion, setCompletion] = useState({
    brandIdentity: 0,
    contentGuidelines: 0
  })
  const [websiteError, setWebsiteError] = useState<string | null>(null)
  const websiteValidationTimeoutRef = useRef<NodeJS.Timeout | null>(null)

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
          const contentGuidelinesCompletion = calculateContentGuidelinesCompletion(dna)
          
          setCompletion({
            brandIdentity: brandIdentityCompletion,
            contentGuidelines: contentGuidelinesCompletion
          })
        } else {
          // Initialize with workspace name if no DNA exists
          setBrandDna({
            workspaceId: currentWorkspace.id,
            brandIdentity: {
              brandName: currentWorkspace.name || ''
            },
            contentGuidelines: {}
          })
          setCompletion({
            brandIdentity: 0,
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
      title: t('brandIdentity'),
      description: `${completion.brandIdentity}${t('complete')}`,
      icon: <Heart className="w-4 h-4" />,
      isComplete: completion.brandIdentity === 100
    },
    {
      number: 2,
      title: t('contentGuidelines'),
      description: `${completion.contentGuidelines}${t('complete')}`,
      icon: <FileText className="w-4 h-4" />,
      isComplete: completion.contentGuidelines === 100
    }
  ], [completion, t])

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
    const contentGuidelinesCompletion = calculateContentGuidelinesCompletion(updatedBrandDna)
    
    setCompletion({
      brandIdentity: brandIdentityCompletion,
      contentGuidelines: contentGuidelinesCompletion
    })
    
    // Don't call refreshData here as it can cause the modal to close
    // Data is saved directly to the database, so no refresh is needed
  }, [])

  // Validate website URL
  const validateWebsite = (url: string): string | null => {
    if (!url || url.trim() === '') return null
    const trimmedUrl = url.trim()
    const domainPattern = /^(https?:\/\/)?(www\.)?[-a-zA-Z0-9@:%._\+~#=]{1,256}\.[a-zA-Z0-9()]{1,6}\b([-a-zA-Z0-9()@:%_\+.~#?&//=]*)$/
    if (!domainPattern.test(trimmedUrl)) {
      return 'Please enter a valid website URL'
    }
    const urlWithoutProtocol = trimmedUrl.replace(/^https?:\/\//, '').replace(/^www\./, '')
    const parts = urlWithoutProtocol.split('.')
    if (parts.length < 2 || parts[parts.length - 1].length < 2) {
      return 'Please enter a valid website URL with a domain and extension'
    }
    return null
  }

  const normalizeWebsiteUrl = (url: string): string => {
    if (!url || url.trim() === '') return ''
    return url.trim().replace(/^https?:\/\//, '')
  }

  const handleWebsiteChange = (value: string) => {
    if (!brandDna) return
    
    if (websiteValidationTimeoutRef.current) {
      clearTimeout(websiteValidationTimeoutRef.current)
    }
    websiteValidationTimeoutRef.current = setTimeout(() => {
      const error = validateWebsite(value)
      setWebsiteError(error)
    }, 300)
    
    const updatedBrandDna: BrandDNA = {
      ...brandDna,
      brandIdentity: {
        ...brandDna.brandIdentity,
        website: normalizeWebsiteUrl(value)
      } as BrandIdentity
    }
    handleDataChange(updatedBrandDna)
  }

  const handleOpenChange = useCallback((newOpen: boolean) => {
    // When closing, save any pending changes immediately
    if (!newOpen && brandDna && currentWorkspace) {
      const saveOnClose = async () => {
        try {
          // Remove undefined values before saving
          const cleanedDna = Object.fromEntries(
            Object.entries(brandDna).filter(([, value]) => value !== undefined)
          ) as BrandDNA

          // Ensure workspaceId is set
          cleanedDna.workspaceId = currentWorkspace.id

          await DatabaseService.setDoc(
            `brand_dna/${currentWorkspace.id}`,
            cleanedDna as unknown as Record<string, unknown>
          )

          // Update workspace name to match brand name
          if (cleanedDna.brandIdentity?.brandName && cleanedDna.brandIdentity.brandName.trim() !== '') {
            const newWorkspaceName = cleanedDna.brandIdentity.brandName.trim()
            if (currentWorkspace.name !== newWorkspaceName) {
              try {
                await DatabaseService.updateWorkspace(currentWorkspace.id, { name: newWorkspaceName })
                await refreshData()
              } catch (error) {
                console.error('[Brand DNA Modal] Failed to update workspace name on close:', error)
                // Don't show error toast - modal is closing anyway
              }
            }
          }

          console.log('[Brand DNA Modal] Saved on close')
        } catch (error) {
          console.error('[Brand DNA Modal] Error saving on close:', error)
          // Don't show error toast - modal is closing anyway
        }
      }
      // Save immediately before closing
      saveOnClose()
    }
    onOpenChange(newOpen)
  }, [brandDna, currentWorkspace, onOpenChange, refreshData])

  if (!currentWorkspace) {
    return null
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent 
        className={cn(
          "max-w-[90vw] w-full max-h-[90vh] p-0 gap-0 bg-white dark:bg-[#222222] border-gray-300 dark:border-border",
          "sm:max-w-5xl"
        )}
      >
        <DialogHeader className="px-6 pt-6 pb-4 border-b border-gray-200 dark:border-border">
          <DialogTitle className="text-2xl font-bold text-palette-navy dark:text-palette-cream">
            {t('title')}
          </DialogTitle>
        </DialogHeader>

        <div className="flex flex-col md:flex-row h-[calc(90vh-120px)] overflow-hidden">
          {/* Sidebar with Stepper - Hidden on mobile, shown on desktop */}
          <div className="hidden md:flex flex-col w-64 border-r border-gray-200 dark:border-border bg-gray-50 dark:bg-[#222222] p-6">
            <Stepper
              steps={steps}
              currentStep={currentStep}
              visitedSteps={visitedSteps}
              onStepClick={handleStepClick}
              orientation="vertical"
            />
            
            {/* Progress Bar */}
            <div className="mt-auto pt-6 border-t border-gray-200 dark:border-border">
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm text-gray-600 dark:text-palette-cream/70">{t('overallProgress')}</span>
                <span className="text-sm font-semibold text-palette-navy dark:text-palette-cream">
                  {Math.round((completion.brandIdentity + completion.contentGuidelines) / 2)}%
                </span>
              </div>
              <div className="h-2 bg-gray-200 dark:bg-[#333333] rounded-full overflow-hidden">
                <div 
                  className="h-full bg-palette-gold rounded-full transition-all duration-500 ease-out"
                  style={{ 
                    width: `${(completion.brandIdentity + completion.contentGuidelines) / 2}%` 
                  }}
                />
              </div>
            </div>
          </div>

          {/* Main Content Area */}
          <div className="flex-1 flex flex-col overflow-hidden">
            {/* Mobile Step Indicator */}
            <div className="md:hidden px-6 py-4 border-b border-gray-200 dark:border-border bg-gray-50 dark:bg-[#222222]">
              <div className="flex items-center justify-between mb-2">
                <span className="text-sm font-medium text-gray-700 dark:text-palette-cream">
                  Step {currentStep} of {steps.length}
                </span>
                <span className="text-sm text-gray-500 dark:text-palette-cream/70">
                  {steps[currentStep - 1]?.title}
                </span>
              </div>
              <div className="h-1.5 bg-gray-200 dark:bg-[#333333] rounded-full overflow-hidden">
                <div 
                  className="h-full bg-palette-gold rounded-full transition-all duration-500 ease-out"
                  style={{ width: `${(currentStep / steps.length) * 100}%` }}
                />
              </div>
            </div>

            {/* Form Content - Scrollable */}
            <div className="flex-1 overflow-y-auto px-6 py-6 [&_input]:border-gray-300 [&_input]:dark:border-border [&_textarea]:border-gray-300 [&_textarea]:dark:border-border [&_select]:border-gray-300 [&_select]:dark:border-border">
              {isLoading ? (
                <div className="flex items-center justify-center h-full">
                  <Loader2 className="w-8 h-8 animate-spin text-palette-navy dark:text-palette-cream" />
                </div>
              ) : brandDna ? (
                <BrandDnaFormContent
                  brandDna={brandDna}
                  currentStep={currentStep}
                  onDataChange={handleDataChange}
                  workspaceId={currentWorkspace.id}
                  onWebsiteChange={handleWebsiteChange}
                  websiteError={websiteError}
                />
              ) : null}
            </div>

          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

