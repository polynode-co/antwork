"use client"

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Stepper, type StepperStep } from '@/components/ui/stepper'
import { Heart, Users, FileText, Loader2, Sparkles } from 'lucide-react'
import { BrandDNA, BrandIdentity, TargetAudience } from '@/types/database'
import { DatabaseService } from '@/services/database-service'
import { BrandDnaFormContent } from './brand-dna-form-content'
import { 
  calculateBrandIdentityCompletion, 
  calculateTargetAudienceCompletion, 
  calculateContentGuidelinesCompletion 
} from '@/lib/brand-dna-completion'
import { cn } from '@/components/ui/utils'
import { toast } from 'sonner'
import { useTranslations } from 'next-intl'

interface BrandDnaModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  initialStep?: number
}

export function BrandDnaModal({ open, onOpenChange, initialStep = 1 }: BrandDnaModalProps) {
  const { currentWorkspace, refreshData } = useWorkspace()
  const { user } = useAuth()
  const t = useTranslations('dashboard.brandDna')
  
  const [currentStep, setCurrentStep] = useState(initialStep)
  const [visitedSteps, setVisitedSteps] = useState<Set<number>>(new Set([1]))
  const [isLoading, setIsLoading] = useState(true)
  const [brandDna, setBrandDna] = useState<BrandDNA | null>(null)
  const [completion, setCompletion] = useState({
    brandIdentity: 0,
    targetAudience: 0,
    contentGuidelines: 0
  })
  const [websiteError, setWebsiteError] = useState<string | null>(null)
  const [isExtracting, setIsExtracting] = useState(false)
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
      title: t('brandIdentity'),
      description: `${completion.brandIdentity}${t('complete')}`,
      icon: <Heart className="w-4 h-4" />,
      isComplete: completion.brandIdentity === 100
    },
    {
      number: 2,
      title: t('targetAudience'),
      description: `${completion.targetAudience}${t('complete')}`,
      icon: <Users className="w-4 h-4" />,
      isComplete: completion.targetAudience === 100
    },
    {
      number: 3,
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

  const handleExtractFromWebsite = async () => {
    if (!currentWorkspace || !user || !brandDna?.brandIdentity?.website) {
      toast.error('Website URL is required')
      return
    }

    setIsExtracting(true)
    const toastId = toast.loading('Extracting brand information...', {
      duration: Infinity,
      className: '!bg-[#131720] border-0 [&>div]:text-[#5774F5] [&>div>div]:text-[#5774F5] [&>div>svg]:text-[#5774F5]',
      style: { backgroundColor: '#131720' },
    })

    try {
      const token = await user.getIdToken()
      const websiteUrl = brandDna.brandIdentity.website
      const fullUrl = websiteUrl.startsWith('http://') || websiteUrl.startsWith('https://')
        ? websiteUrl
        : `https://${websiteUrl}`

      const response = await fetch('/api/ai/brand/extract', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          website: fullUrl,
          workspaceId: currentWorkspace.id,
        }),
      })

      if (!response.ok) {
        throw new Error('Failed to extract brand information')
      }

      const result = await response.json()
      const extractedData = result.data

      // Update brand DNA with extracted data
      const updatedBrandIdentity: Partial<BrandIdentity> = {
        ...brandDna.brandIdentity,
      }

      if (extractedData.brandData) {
        const brandData = extractedData.brandData
        if (brandData.brandName) updatedBrandIdentity.brandName = brandData.brandName
        if (brandData.brandType) updatedBrandIdentity.brandType = brandData.brandType
        if (brandData.industry) updatedBrandIdentity.industry = brandData.industry
        if (brandData.tagline) updatedBrandIdentity.tagline = brandData.tagline
        if (brandData.mission) updatedBrandIdentity.mission = brandData.mission
        if (brandData.tone) updatedBrandIdentity.tone = brandData.tone
        if (brandData.energy) updatedBrandIdentity.energy = brandData.energy
        if (brandData.competitiveDifferentiators) {
          updatedBrandIdentity.competitiveDifferentiators = brandData.competitiveDifferentiators
        }
        if (brandData.values && Array.isArray(brandData.values)) {
          updatedBrandIdentity.values = brandData.values
        }
      }

      if (extractedData.branding) {
        updatedBrandIdentity.branding = {
          ...updatedBrandIdentity.branding,
          ...extractedData.branding
        }
      }

      // Update target audience data if available
      let updatedTargetAudience: TargetAudience | undefined = brandDna.targetAudience
      if (extractedData.targetAudienceData) {
        updatedTargetAudience = {
          ...(brandDna.targetAudience || {}),
          ...extractedData.targetAudienceData
        } as TargetAudience
      }

      const updatedBrandDna: BrandDNA = {
        ...brandDna,
        workspaceId: currentWorkspace.id,
        brandIdentity: updatedBrandIdentity as BrandIdentity,
        ...(updatedTargetAudience ? { targetAudience: updatedTargetAudience } : {}),
        updatedAt: new Date()
      }

      await DatabaseService.setDoc(
        `brand_dna/${currentWorkspace.id}`,
        updatedBrandDna as unknown as Record<string, unknown>
      )

      // Update workspace name to match brand name
      if (updatedBrandIdentity.brandName && updatedBrandIdentity.brandName.trim() !== '') {
        const newWorkspaceName = updatedBrandIdentity.brandName.trim()
        if (currentWorkspace.name !== newWorkspaceName) {
          try {
            await DatabaseService.updateWorkspace(currentWorkspace.id, { name: newWorkspaceName })
            await refreshData()
          } catch (error) {
            console.error('[Brand Extraction] Failed to update workspace name:', error)
            // Don't show error toast - extraction succeeded, name update is secondary
          }
        }
      }

      handleDataChange(updatedBrandDna)
      toast.success('Brand information extracted successfully', { 
        id: toastId,
        className: '!bg-[#131720] border-0 [&>div]:text-green-500 [&>div>div]:text-green-500 [&>div>svg]:text-green-500',
        style: { backgroundColor: '#131720' },
      })
    } catch (error) {
      console.error('Error extracting brand information:', error)
      toast.error(`Failed to extract brand information: ${error instanceof Error ? error.message : 'Unknown error'}`, { 
        id: toastId,
        className: '!bg-[#131720] border-0 [&>div]:text-red-500 [&>div>div]:text-red-500 [&>div>svg]:text-red-500',
        style: { backgroundColor: '#131720' },
      })
    } finally {
      setIsExtracting(false)
    }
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
          "max-w-[90vw] w-full max-h-[90vh] p-0 gap-0",
          "sm:max-w-5xl"
        )}
      >
        <DialogHeader className="px-6 pt-6 pb-4 border-b border-gray-200">
          <div className="flex items-center gap-6">
            <DialogTitle className="text-2xl font-bold text-palette-navy flex-shrink-0">
              {t('title')}
            </DialogTitle>
            
            {/* Spacer to align with sidebar width */}
            <div className="hidden md:block w-16 flex-shrink-0" />
            
            {/* Website URL - Aligned vertically with Brand Name input */}
            <div className="flex items-center gap-2">
              <div className="relative w-64">
                <div className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 text-sm">
                  https://
                </div>
                <Input
                  id="website"
                  value={brandDna?.brandIdentity?.website || ''}
                  onChange={(e) => handleWebsiteChange(e.target.value)}
                  onBlur={(e) => {
                    const error = validateWebsite(e.target.value)
                    setWebsiteError(error)
                  }}
                  placeholder="example.com"
                  className={`pl-20 border-gray-300 placeholder:text-gray-400 ${websiteError ? 'border-red-300' : ''}`}
                />
              </div>
              {!websiteError && brandDna?.brandIdentity?.website && (
                <Button
                  type="button"
                  onClick={handleExtractFromWebsite}
                  disabled={isExtracting}
                  size="sm"
                  className="flex-shrink-0 whitespace-nowrap"
                >
                  {isExtracting ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      Extracting...
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4 mr-2" />
                      Extract
                    </>
                  )}
                </Button>
              )}
            </div>
          </div>
          {websiteError && (
            <p className="text-xs text-red-600 mt-2">{websiteError}</p>
          )}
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
                <span className="text-sm text-gray-600">{t('overallProgress')}</span>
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

