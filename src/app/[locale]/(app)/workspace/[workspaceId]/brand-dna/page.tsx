'use client'

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { useParams, useSearchParams } from 'next/navigation'
import { type StepperStep } from '@/components/ui/stepper'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Heart, Users, FileText, Loader2, CheckCircle2, Globe } from 'lucide-react'
import { BrandDNA, BrandIdentity, TargetAudience } from '@/types/database'
import { DatabaseService } from '@/services/database-service'
import { BrandDnaFormContent } from '@/components/forms/brand-dna/brand-dna-form-content'
import { WebsiteIndexContent } from '@/components/forms/brand-dna/website-index-content'
import { 
  calculateBrandIdentityCompletion, 
  calculateTargetAudienceCompletion, 
  calculateContentGuidelinesCompletion 
} from '@/lib/brand-dna-completion'
import { toast } from 'sonner'
import { useTranslations } from 'next-intl'
import { cn } from '@/components/ui/utils'

export default function BrandDnaPage() {
  const { currentWorkspace, refreshData } = useWorkspace()
  const { user } = useAuth()
  const params = useParams()
  const searchParams = useSearchParams()
  const workspaceId = params.workspaceId as string
  const t = useTranslations('dashboard.brandDna')
  
  const [currentStep, setCurrentStep] = useState(1)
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
  const isHandlingQueryParam = useRef(false)

  // Check for step query parameter
  useEffect(() => {
    if (isHandlingQueryParam.current) return

    const stepParam = searchParams.get('step')
    if (stepParam) {
      const stepNumber = parseInt(stepParam)
      if (stepNumber >= 1 && stepNumber <= 3) {
        isHandlingQueryParam.current = true
        setCurrentStep(stepNumber)
        
        // Clean URL without causing reload
        setTimeout(() => {
          window.history.replaceState(
            {},
            '',
            `/workspace/${workspaceId}/brand-dna`
          )
          isHandlingQueryParam.current = false
        }, 100)
      }
    }
  }, [searchParams, workspaceId])

  // Load brand DNA on mount
  useEffect(() => {
    if (!currentWorkspace) return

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
        toast.error('Failed to load brand DNA')
      } finally {
        setIsLoading(false)
      }
    }

    loadBrandDna()
  }, [currentWorkspace])

  // Auto-save on unmount or navigation
  useEffect(() => {
    return () => {
      if (brandDna && currentWorkspace) {
        // Save on unmount (fire and forget)
        const cleanedDna = Object.fromEntries(
          Object.entries(brandDna).filter(([, value]) => value !== undefined)
        ) as BrandDNA
        cleanedDna.workspaceId = currentWorkspace.id
        
        DatabaseService.setDoc(
          `brand_dna/${currentWorkspace.id}`,
          cleanedDna as unknown as Record<string, unknown>
        ).catch(error => console.error('Error auto-saving brand DNA:', error))
      }
    }
  }, [brandDna, currentWorkspace])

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
    },
    {
      number: 4,
      title: 'Website',
      description: 'Website index',
      icon: <Globe className="w-4 h-4" />,
      isComplete: false
    }
  ], [completion, t])

  const handleStepClick = (stepNumber: number) => {
    setCurrentStep(stepNumber)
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
    })

    try {
      const token = await user.getIdToken()
      const websiteUrl = brandDna.brandIdentity.website

      const response = await fetch('/api/ai/brand/extract/branding', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          website: websiteUrl,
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
          }
        }
      }

      handleDataChange(updatedBrandDna)
      toast.success('Brand information extracted successfully', { id: toastId })
    } catch (error) {
      console.error('Error extracting brand information:', error)
      
      // Categorize error and provide user-actionable guidance
      let errorMessage = 'Failed to extract brand information'
      let errorAction = 'Please try again or contact support if the issue persists.'
      
      if (error instanceof Error) {
        const errorMsg = error.message.toLowerCase()
        
        if (errorMsg.includes('timeout') || errorMsg.includes('timed out')) {
          errorMessage = 'Extraction timed out'
          errorAction = 'The website took too long to respond. Try again or check if the website is accessible.'
        } else if (errorMsg.includes('403') || errorMsg.includes('forbidden') || errorMsg.includes('access denied')) {
          errorMessage = 'Website access denied'
          errorAction = 'The website blocks automated access. You may need to fill in brand information manually.'
        } else if (errorMsg.includes('404') || errorMsg.includes('not found')) {
          errorMessage = 'Website not found'
          errorAction = 'Please check the website URL and try again.'
        } else if (errorMsg.includes('network') || errorMsg.includes('fetch')) {
          errorMessage = 'Network error'
          errorAction = 'Please check your internet connection and try again.'
        } else if (errorMsg.includes('invalid url')) {
          errorMessage = 'Invalid website URL'
          errorAction = 'Please enter a valid website URL (e.g., example.com).'
        }
      }
      
      toast.error(errorMessage, { 
        id: toastId,
        description: errorAction,
        duration: 8000,
        action: {
          label: 'Retry',
          onClick: () => handleExtractFromWebsite()
        }
      })
    } finally {
      setIsExtracting(false)
    }
  }

  if (!currentWorkspace) {
    return (
      <div className="flex items-center justify-center h-screen">
        <Loader2 className="w-8 h-8 animate-spin text-palette-navy" />
      </div>
    )
  }

  const overallProgress = Math.round((completion.brandIdentity + completion.targetAudience + completion.contentGuidelines) / 3)

  return (
    <div className="min-h-screen flex flex-col bg-white">
      {/* Header with Tabs */}
      <div className="border-b border-gray-200/60 bg-white">
        <Tabs value={currentStep.toString()} onValueChange={(value) => handleStepClick(parseInt(value))}>
          <TabsList className="grid w-full max-w-3xl grid-cols-4 bg-transparent p-0 h-auto gap-1">
            <TabsTrigger 
              value="1"
              className={cn(
                "flex items-center justify-center gap-2 px-4 py-3 text-sm font-medium transition-all rounded-none border-b-2",
                "data-[state=active]:bg-transparent data-[state=active]:text-palette-navy data-[state=active]:border-palette-orange",
                "data-[state=inactive]:text-gray-600 hover:text-palette-navy hover:border-gray-300 border-transparent"
              )}
            >
              <Heart className={cn(
                "w-4 h-4 flex-shrink-0",
                currentStep === 1 ? "text-palette-orange" : "text-gray-400"
              )} />
              <span className="truncate">{t('brandIdentity')}</span>
              {completion.brandIdentity === 100 && (
                <CheckCircle2 className="w-3.5 h-3.5 text-palette-orange flex-shrink-0 ml-1" />
              )}
            </TabsTrigger>
            <TabsTrigger 
              value="2"
              className={cn(
                "flex items-center justify-center gap-2 px-4 py-3 text-sm font-medium transition-all rounded-none border-b-2",
                "data-[state=active]:bg-transparent data-[state=active]:text-palette-navy data-[state=active]:border-palette-orange",
                "data-[state=inactive]:text-gray-600 hover:text-palette-navy hover:border-gray-300 border-transparent"
              )}
            >
              <Users className={cn(
                "w-4 h-4 flex-shrink-0",
                currentStep === 2 ? "text-palette-orange" : "text-gray-400"
              )} />
              <span className="truncate">{t('targetAudience')}</span>
              {completion.targetAudience === 100 && (
                <CheckCircle2 className="w-3.5 h-3.5 text-palette-orange flex-shrink-0 ml-1" />
              )}
            </TabsTrigger>
            <TabsTrigger 
              value="3"
              className={cn(
                "flex items-center justify-center gap-2 px-4 py-3 text-sm font-medium transition-all rounded-none border-b-2",
                "data-[state=active]:bg-transparent data-[state=active]:text-palette-navy data-[state=active]:border-palette-orange",
                "data-[state=inactive]:text-gray-600 hover:text-palette-navy hover:border-gray-300 border-transparent"
              )}
            >
              <FileText className={cn(
                "w-4 h-4 flex-shrink-0",
                currentStep === 3 ? "text-palette-orange" : "text-gray-400"
              )} />
              <span className="truncate">{t('contentGuidelines')}</span>
              {completion.contentGuidelines === 100 && (
                <CheckCircle2 className="w-3.5 h-3.5 text-palette-orange flex-shrink-0 ml-1" />
              )}
            </TabsTrigger>
            <TabsTrigger 
              value="4"
              className={cn(
                "flex items-center justify-center gap-2 px-4 py-3 text-sm font-medium transition-all rounded-none border-b-2",
                "data-[state=active]:bg-transparent data-[state=active]:text-palette-navy data-[state=active]:border-palette-orange",
                "data-[state=inactive]:text-gray-600 hover:text-palette-navy hover:border-gray-300 border-transparent"
              )}
            >
              <Globe className={cn(
                "w-4 h-4 flex-shrink-0",
                currentStep === 4 ? "text-palette-orange" : "text-gray-400"
              )} />
              <span className="truncate">Website</span>
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {/* Content */}
      <div className="flex flex-1">
        {/* Main Content Area */}
        <div className="flex-1 flex flex-col">
          {/* Mobile/Tablet Step Indicator */}
          <div className="lg:hidden py-5 border-b border-gray-200/60 bg-white/80 backdrop-blur-sm">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-gray-700">
                  Step {currentStep} of {steps.length}
                </span>
                {steps[currentStep - 1]?.isComplete && (
                  <CheckCircle2 className="w-4 h-4 text-palette-orange" />
                )}
              </div>
              <span className="text-sm font-medium text-palette-navy">
                {steps[currentStep - 1]?.title}
              </span>
            </div>
            <div className="h-2 bg-gray-200 rounded-full overflow-hidden shadow-inner">
              <div 
                className="h-full bg-gradient-to-r from-palette-orange to-palette-orange/80 rounded-full transition-all duration-500 ease-out"
                style={{ width: `${(currentStep / steps.length) * 100}%` }}
              />
            </div>
            {/* Mobile Progress */}
            <div className="mt-3 flex items-center justify-between">
              <span className="text-xs text-gray-500">{t('overallProgress')}</span>
              <span className="text-sm font-bold text-palette-navy">{overallProgress}%</span>
            </div>
          </div>

          {/* Form Content */}
          <div className="flex-1 py-8 lg:py-12">
            <div className="max-w-6xl">
              {isLoading ? (
                <div className="flex flex-col items-center justify-center h-96">
                  <Loader2 className="w-10 h-10 animate-spin text-palette-orange mb-4" />
                  <p className="text-gray-600">Loading your brand DNA...</p>
                </div>
              ) : currentStep === 4 ? (
                <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
                  <WebsiteIndexContent workspaceId={currentWorkspace.id} />
                </div>
              ) : brandDna ? (
                <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
                  <BrandDnaFormContent
                    brandDna={brandDna}
                    currentStep={currentStep}
                    onDataChange={handleDataChange}
                    workspaceId={currentWorkspace.id}
                    onWebsiteChange={handleWebsiteChange}
                    onExtractFromWebsite={handleExtractFromWebsite}
                    websiteError={websiteError}
                    isExtracting={isExtracting}
                  />
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
