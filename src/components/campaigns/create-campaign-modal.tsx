"use client"

import React from 'react'
import { useAuth } from '@/components/auth/auth-context'
import Link from 'next/link'
import { toast } from 'sonner'
import { DatabaseService } from '@/services/database-service'
import { Campaign, BrandDNA, resolveBilingualArray, resolveBilingualString } from '@/types/database'
import { FORM_CONSTANTS } from '@/components/forms/shared/form-constants'
import { collection, query, where, getDocs } from 'firebase/firestore'
import { db } from '@/lib/firebase'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { PlatformSelector, useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { Sparkles, CalendarDays, Target, FileText, Megaphone, Repeat, Calendar, ChevronRight, ChevronLeft, Info, Layers, Hash, Smile } from 'lucide-react'
import Image from 'next/image'
import { 
  calculateBrandDnaCompletion
} from '@/lib/brand-dna-completion'
import { WorkspaceSettingsModal } from '@/components/forms/brand-dna/workspace-settings-modal'
import { calculatePostCount } from '@/lib/campaign-utils'
import { Calendar as CalendarComponent } from '@/components/ui/calendar'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { ContentGuidelinesForm, ContentGuidelinesFormData } from '@/components/forms/brand-dna/content-guidelines-form'
import { ChipInput } from '@/components/ui/chip-input'
import { Switch } from '@/components/ui/switch'
import { useTranslations, useLocale } from 'next-intl'
import { SUPPORTED_LANGUAGES, getLanguageByCode, getDefaultLanguage } from '@/lib/languages'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'

// Content Guidelines options (matching brand DNA page) - kept for reference but not used in this component

interface CreateCampaignModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  workspaceId: string
}

export function CreateCampaignModal({ open, onOpenChange, workspaceId }: CreateCampaignModalProps) {
  const { user } = useAuth()
  const t = useTranslations('campaigns.modal')
  const tLoaders = useTranslations('loaders')
  const locale = useLocale()

  // Step management
  const [currentStep, setCurrentStep] = React.useState(1)
  const totalSteps = 3

  // Posting frequency options
  const POSTING_FREQUENCY_OPTIONS = [
    t('step1.postingFrequencyOptions.multiplePerDay'),
    t('step1.postingFrequencyOptions.oncePerDay'),
    t('step1.postingFrequencyOptions.threeToFivePerWeek'),
    t('step1.postingFrequencyOptions.twoToThreePerWeek'),
    t('step1.postingFrequencyOptions.oncePerWeek'),
    t('step1.postingFrequencyOptions.fewPerMonth'),
    t('step1.postingFrequencyOptions.varies')
  ]

  // Brand profile state
  const [, setIsProfileComplete] = React.useState<boolean>(false)
  const [, setProfileCompletion] = React.useState<number>(0)
  const [isLoadingBrandDna, setIsLoadingBrandDna] = React.useState(true)
  const [brandDna, setBrandDna] = React.useState<BrandDNA | null>(null)
  const [workspaceSettingsModalOpen, setWorkspaceSettingsModalOpen] = React.useState(false)

  // Step 1: Campaign Details
  const [campaignDetails, setCampaignDetails] = React.useState({
    name: '',
    startDate: '',
    endDate: '',
    postingFrequency: '',
    campaignGoals: [] as string[], // Changed to array to support multiple independent purposes
    selectedPlatforms: [] as string[],
    language: locale || 'en', // Default to current UI locale
  })

  // Step 2: Content Guidelines (prepopulated from brand DNA, editable)
  const [contentGuidelinesData, setContentGuidelinesData] = React.useState<ContentGuidelinesFormData>({
    mainGoals: [],
    toneOfVoice: [],
    additionalGuidance: '',
    targetAudience: [],
  })
  
  const [isSubmitting, setIsSubmitting] = React.useState(false)
  const [optimizePerPlatform, setOptimizePerPlatform] = React.useState(false)
  const [includeHashtags, setIncludeHashtags] = React.useState<'always' | 'sometimes' | 'never'>('sometimes')
  const [includeEmojis, setIncludeEmojis] = React.useState<'always' | 'sometimes' | 'never'>('sometimes')

  // Check for brand DNA and prefill form
  React.useEffect(() => {
    const checkBrandDna = async () => {
      if (!workspaceId) return
      
      setIsLoadingBrandDna(true)
      try {
        const q = query(
          collection(db, 'brand_dna'),
          where('workspaceId', '==', workspaceId)
        )
        const snapshot = await getDocs(q)
        
        if (!snapshot.empty) {
          const loadedBrandDna = snapshot.docs[0].data() as BrandDNA
          const completion = calculateBrandDnaCompletion(loadedBrandDna)
          const complete = completion === 100
          
          setIsProfileComplete(complete)
          setProfileCompletion(completion)
          setBrandDna(loadedBrandDna)
        } else {
          setIsProfileComplete(false)
          setProfileCompletion(0)
          setBrandDna(null)
        }
      } catch (error) {
        console.error('Error checking brand DNA:', error)
        setIsProfileComplete(false)
        setProfileCompletion(0)
      } finally {
        setIsLoadingBrandDna(false)
      }
    }
    
    checkBrandDna()
  }, [workspaceId])

  // Populate content guidelines from Brand DNA when brand DNA is loaded
  // This happens once when brand DNA is first loaded, and the user can then edit these values
  // without affecting the brand DNA
  // Uses bilingual resolution to get the correct language based on current locale
  React.useEffect(() => {
    if (!brandDna) return

    // Always populate content guidelines from Brand DNA
    if (brandDna.contentGuidelines) {
      const contentGuidelines = brandDna.contentGuidelines

      // Use bilingual resolution helpers - they handle both legacy and bilingual formats
      const mainGoals: string[] = resolveBilingualArray(contentGuidelines.mainGoals, locale)
      const toneOfVoice: string[] = resolveBilingualArray(contentGuidelines.toneOfVoice, locale)
      const targetAudience: string[] = resolveBilingualArray(contentGuidelines.targetAudience, locale)
      const additionalGuidance = resolveBilingualString(contentGuidelines.additionalGuidance, locale) ||
                                contentGuidelines.doNotMention || '' // Fallback to doNotMention for backward compatibility

      setContentGuidelinesData({
        mainGoals,
        toneOfVoice,
        additionalGuidance,
        targetAudience,
      })

      // Also prepopulate campaign goals and language from brand DNA
      setCampaignDetails(prev => ({
        ...prev,
        campaignGoals: mainGoals,
        // Use content generation language from brand DNA if available
        language: contentGuidelines.language || prev.language,
      }))

      // Prepopulate content generation defaults from workspace brand DNA
      if (contentGuidelines.optimizeByPlatform !== undefined) {
        setOptimizePerPlatform(contentGuidelines.optimizeByPlatform)
      }
      if (contentGuidelines.includeHashtags) {
        setIncludeHashtags(contentGuidelines.includeHashtags as 'always' | 'sometimes' | 'never')
      }
      if (contentGuidelines.includeEmojis) {
        setIncludeEmojis(contentGuidelines.includeEmojis as 'always' | 'sometimes' | 'never')
      }
    }
  }, [brandDna, locale, open])

  // Get available social accounts
  const { socialAccounts } = useSocialAccounts()

  // Remove excluded platforms (TikTok, YouTube) from selected platforms
  React.useEffect(() => {
    if (socialAccounts.length === 0) return
    
    const excludedPlatforms = ['tiktok', 'youtube']
    const excludedAccountIds = socialAccounts
      .filter(account => excludedPlatforms.includes(account.platform.toLowerCase()))
      .map(account => account.id)
    
    if (excludedAccountIds.length > 0 && campaignDetails.selectedPlatforms.some(id => excludedAccountIds.includes(id))) {
      setCampaignDetails(prev => ({
        ...prev,
        selectedPlatforms: prev.selectedPlatforms.filter(id => !excludedAccountIds.includes(id))
      }))
    }
  }, [socialAccounts, open, campaignDetails.selectedPlatforms])

  // Helper function to get max date (30 days from today) - reused from compose page
  const getMaxDate = React.useCallback(() => {
    const maxDate = new Date()
    maxDate.setHours(0, 0, 0, 0)
    maxDate.setDate(maxDate.getDate() + 30)
    return maxDate
  }, [])

  // Calculate number of posts to be generated
  const postCount = React.useMemo(() => {
    if (!campaignDetails.startDate || !campaignDetails.endDate || !campaignDetails.postingFrequency) {
      return 0
    }
    return calculatePostCount(
      campaignDetails.startDate,
      campaignDetails.endDate,
      campaignDetails.postingFrequency
    )
  }, [campaignDetails.startDate, campaignDetails.endDate, campaignDetails.postingFrequency])

  // Validate step 1 (Campaign Details)  
  const isStep1Valid = React.useMemo(() => {
    if (!campaignDetails.name?.trim() || !campaignDetails.startDate || !campaignDetails.endDate || !campaignDetails.campaignGoals || campaignDetails.campaignGoals.length === 0) {
      return false
    }

    // Validate date range
    try {
      const startDate = new Date(campaignDetails.startDate)
      const endDate = new Date(campaignDetails.endDate)
      if (startDate >= endDate) {
        return false
      }

      // Validate that dates are not more than 30 days from today
      const today = new Date()
      today.setHours(0, 0, 0, 0)
      const maxDate = getMaxDate()
      
      startDate.setHours(0, 0, 0, 0)
      endDate.setHours(0, 0, 0, 0)
      
      if (startDate > maxDate || endDate > maxDate) {
        return false
      }
    } catch {
      return false
    }

    return true
  }, [campaignDetails, getMaxDate])

  // Validate step 3 (Target Platforms)
  const isStep3Valid = React.useMemo(() => {
    // At least one platform must be selected
    if (campaignDetails.selectedPlatforms.length === 0) {
      return false
    }
    return true
  }, [campaignDetails.selectedPlatforms])

  // Validate step 2 (Content Guidelines) - check required fields
  const isStep2Valid = React.useMemo(() => {
    return !!(
      contentGuidelinesData.toneOfVoice.length > 0 &&
      (contentGuidelinesData.targetAudience || []).length > 0
    )
  }, [contentGuidelinesData])

  // Validate if form is ready to submit (all steps valid)
  const isFormValid = React.useMemo(() => {
    return isStep1Valid && isStep2Valid && isStep3Valid
  }, [isStep1Valid, isStep2Valid, isStep3Valid])

  // Navigation handlers
  const handleNext = (e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault()
      e.stopPropagation()
    }
    if (currentStep < totalSteps) {
      // Validate current step before proceeding
      if (currentStep === 1 && !isStep1Valid) {
        toast.error(t('errors.completeRequiredFields'))
        return
      }
      if (currentStep === 2 && !isStep2Valid) {
        toast.error(t('errors.completeRequiredFields'))
        return
      }
      setCurrentStep(currentStep + 1)
    }
  }

  const handlePrevious = () => {
    if (currentStep > 1) {
      setCurrentStep(currentStep - 1)
    }
  }

  // Reset form when modal closes
  React.useEffect(() => {
    if (!open) {
      setCurrentStep(1)
      setCampaignDetails({
        name: '',
        startDate: '',
        endDate: '',
        postingFrequency: '',
        campaignGoals: [],
        selectedPlatforms: [],
        language: locale || 'en',
      })
      // Content guidelines will be repopulated from brand DNA when modal opens
      setIsSubmitting(false)
      setOptimizePerPlatform(false)
      setIncludeHashtags('sometimes')
      setIncludeEmojis('sometimes')
    }
  }, [open, locale])

  const handleCreateCampaign = async (e?: React.FormEvent) => {
    if (e) {
      e.preventDefault()
      e.stopPropagation()
    }
    
    // Only allow submission on the final step
    if (currentStep !== totalSteps) {
      return
    }
    
    if (!user?.uid) {
      toast.error(t('errors.mustBeLoggedIn'))
      return
    }

    // Validate all required fields
    if (!campaignDetails.name?.trim() || !campaignDetails.startDate || !campaignDetails.endDate || !campaignDetails.campaignGoals || campaignDetails.campaignGoals.length === 0) {
      toast.error(t('errors.fillRequiredFields'))
      return
    }
    
    if (campaignDetails.selectedPlatforms.length === 0) {
      toast.error(t('errors.selectAtLeastOneAccount'))
      return
    }

    // Set submitting state
    setIsSubmitting(true)

    try {
      if (!campaignDetails.startDate || !campaignDetails.endDate) {
        toast.error(t('errors.selectDates'))
        setIsSubmitting(false)
        return
      }
      
      const startDate = new Date(campaignDetails.startDate)
      const endDate = new Date(campaignDetails.endDate)
      
      if (startDate >= endDate) {
        toast.error(t('errors.endDateAfterStart'))
        setIsSubmitting(false)
        return
      }

      // Validate that dates are not more than 30 days from today (same as compose page schedule functionality)
      const today = new Date()
      today.setHours(0, 0, 0, 0)
      const maxDate = getMaxDate()
      
      const startDateOnly = new Date(startDate)
      startDateOnly.setHours(0, 0, 0, 0)
      const endDateOnly = new Date(endDate)
      endDateOnly.setHours(0, 0, 0, 0)
      
      if (startDateOnly > maxDate) {
        toast.error(t('errors.startDateTooFar'))
        setIsSubmitting(false)
        return
      }

      if (endDateOnly > maxDate) {
        toast.error(t('errors.endDateTooFar'))
        setIsSubmitting(false)
        return
      }

      const settings: Record<string, unknown> = {}
      
      // Save Content Guidelines fields
      // Note: postStructure, contentFormats, contentTheme, and contentLength are not saved in campaign creation
      
      if (contentGuidelinesData.additionalGuidance && contentGuidelinesData.additionalGuidance.trim()) {
        settings.additionalGuidance = contentGuidelinesData.additionalGuidance.trim()
      }
      
      if (contentGuidelinesData.toneOfVoice && contentGuidelinesData.toneOfVoice.length > 0) {
        settings.toneOfVoice = contentGuidelinesData.toneOfVoice
      }

      if (contentGuidelinesData.targetAudience && contentGuidelinesData.targetAudience.length > 0) {
        settings.targetAudience = contentGuidelinesData.targetAudience
      }
      
      // Save campaign goals as both string (for backward compatibility) and array (for contentPurpose)
      if (campaignDetails.campaignGoals && campaignDetails.campaignGoals.length > 0) {
        // Join goals with comma for display/storage as string
        const goalsString = campaignDetails.campaignGoals.join(', ')
        settings.campaignGoals = goalsString
        // Store as array for contentPurpose to allow distribution across posts
        settings.contentPurpose = campaignDetails.campaignGoals
      }
      
      
      if (campaignDetails.postingFrequency && campaignDetails.postingFrequency.trim()) {
        settings.postingFrequency = campaignDetails.postingFrequency.trim()
      }

      // Use postingFrequency from campaign details
      const postFrequency = campaignDetails.postingFrequency 
        ? (campaignDetails.postingFrequency.toLowerCase().includes('daily') ? 'daily' :
           campaignDetails.postingFrequency.toLowerCase().includes('weekly') ? 'weekly' :
           campaignDetails.postingFrequency.toLowerCase().includes('bi-weekly') ? 'bi-weekly' :
           campaignDetails.postingFrequency.toLowerCase().includes('monthly') ? 'monthly' :
           'weekly') as Campaign['postFrequency']
        : 'weekly' as Campaign['postFrequency']

      // Convert selected account IDs to platform names (before campaign creation)
      const selectedAccounts = socialAccounts.filter(account => 
        campaignDetails.selectedPlatforms.includes(account.id)
      )
      const platforms = Array.from(new Set(selectedAccounts.map(account => account.platform))) as Array<'x' | 'linkedin' | 'facebook' | 'threads'>
      
      if (platforms.length === 0) {
        toast.error(t('errors.noValidPlatforms'))
        setIsSubmitting(false)
        return
      }

      // Include platforms and language in initial campaign creation
      const campaignSettings = {
        ...settings,
        platforms: platforms,
        optimizeByPlatform: optimizePerPlatform,
        includeHashtags,
        includeEmojis,
        language: campaignDetails.language || locale || 'en', // Store language for content generation
      } as Campaign['settings']

      const campaignId = await DatabaseService.createCampaign(user.uid, {
        name: campaignDetails.name,
        workspaceId,
        startDate,
        endDate,
        postFrequency,
        settings: campaignSettings
      })

      // Start plan generation in the background (fire and forget)
      // The campaign details page will show progress via real-time status listener
      // IMPORTANT: keepalive: true ensures the request continues even after page navigation
      const token = await user.getIdToken()
      fetch(`/api/ai/campaigns/${campaignId}/plan`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          userId: user.uid,
          workspaceId,
          platforms: platforms,
          userLocale: locale, // Pass user's application language for plan content
        }),
        keepalive: true, // Keep request alive during page navigation
      }).catch((error) => {
        // Log error but don't block - user will see status on campaign details page
        console.error('Error starting plan generation:', error)
      })

      // Close modal and redirect to campaign details page
      onOpenChange(false)
      // Use window.location for reliable navigation
      window.location.href = `/workspace/${workspaceId}/campaigns/${campaignId}`
      
    } catch (error) {
      console.error('Error creating campaign:', error)
      toast.error(t('errors.failedToCreate'))
      setIsSubmitting(false)
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="!max-w-6xl sm:!max-w-6xl w-full max-h-[90vh] overflow-y-auto !border-0 bg-white dark:bg-palette-dark">
          <DialogHeader>
            <DialogTitle className="text-palette-navy dark:text-palette-cream">{t('title')}</DialogTitle>
            <DialogDescription className="text-palette-navy/70 dark:text-palette-cream/70">
              {t('description')}
            </DialogDescription>
          </DialogHeader>



          {isLoadingBrandDna ? (
            <div className="flex items-center justify-center py-12">
              <div className="flex flex-col items-center justify-center space-y-6">
                <div className="relative w-24 h-24">
                  <div className="absolute inset-0 w-24 h-24 border-4 border-palette-gold border-t-transparent rounded-full animate-spin"></div>
                  <div className="absolute inset-0 flex items-center justify-center">
                    <Image
                      src="/logo.svg"
                      alt="antwork"
                      width={64}
                      height={64}
                      className="w-16 h-16 opacity-90"
                    />
                  </div>
                </div>
                <p className="text-palette-navy dark:text-palette-cream font-medium text-xl">
                  {tLoaders('loading')}
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Step Indicator */}
              <div className="flex items-center justify-between mb-6">
                {[1, 2, 3].map((step) => (
                  <React.Fragment key={step}>
                    <div className="flex items-center">
                      <div className={`flex items-center justify-center w-10 h-10 rounded-full border-2 transition-all ${
                        currentStep === step
                          ? 'bg-palette-navy dark:bg-palette-orange text-white border-palette-navy dark:border-palette-orange'
                          : currentStep > step
                          ? 'bg-green-500 text-white border-green-500'
                          : 'bg-white dark:bg-palette-dark-lighter text-gray-400 dark:text-palette-cream/60 border-gray-300 dark:border-palette-cream/10'
                      }`}>
                        {currentStep > step ? (
                          <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                          </svg>
                        ) : (
                          <span className="font-semibold">{step}</span>
                        )}
                      </div>
                      <span className={`ml-2 text-sm font-medium ${
                        currentStep === step ? 'text-palette-navy dark:text-palette-cream' : currentStep > step ? 'text-green-600 dark:text-green-400' : 'text-gray-400 dark:text-palette-cream/60'
                      }`}>
                        {step === 1 ? t('steps.campaignDetails') : step === 2 ? t('steps.contentGuidelines') : t('step1.targetPlatforms')}
                      </span>
                    </div>
                    {step < totalSteps && (
                      <div className={`flex-1 h-0.5 mx-4 ${
                        currentStep > step ? 'bg-green-500' : 'bg-gray-300 dark:bg-palette-cream/10'
                      }`} />
                    )}
                  </React.Fragment>
                ))}
              </div>

              <form className="space-y-5" onSubmit={handleCreateCampaign}>
              {/* Step Content */}
              {currentStep === 1 && (
                <div className="space-y-5">
                  {/* Campaign Details Section */}
                  <div className="bg-white dark:bg-palette-dark-lighter rounded-xl p-5 shadow-sm border border-gray-200 dark:border-palette-cream/10">
                      <div className="flex items-center justify-between mb-5">
                      <div className="flex items-center gap-2">
                        <div className="p-1.5 bg-gradient-to-br from-blue-50 to-blue-100 dark:from-palette-orange/20 dark:to-palette-orange/10 rounded-lg">
                          <Sparkles className="h-4 w-4 text-blue-600 dark:text-palette-orange" />
                        </div>
                        <h2 className="text-lg font-semibold text-palette-navy dark:text-palette-cream">{t('step1.campaignDetails')}</h2>
                      </div>
                      {postCount > 0 && campaignDetails.startDate && campaignDetails.endDate && campaignDetails.postingFrequency && (
                        <div className="flex items-center gap-2 px-3 py-2 bg-blue-50 dark:bg-palette-orange/20 border border-blue-200 dark:border-palette-orange/30 rounded-lg">
                          <div className="flex items-center gap-2">
                            <div className="w-2 h-2 bg-blue-500 dark:bg-palette-orange rounded-full"></div>
                            <p className="text-sm text-blue-700 dark:text-palette-cream font-medium">
                              {t('step1.postsWillBeGenerated', { 
                                count: postCount, 
                                post: postCount === 1 ? t('step1.posts') : t('step1.postsPlural')
                              })}
                            </p>
                          </div>
                        </div>
                      )}
                    </div>
                    <div className="space-y-5">
                      {/* Campaign Name */}
                      <div className="space-y-2">
                        <Label htmlFor="name" className="text-palette-navy dark:text-palette-cream flex items-center gap-2 text-sm font-semibold">
                          <FileText className="h-3.5 w-3.5 text-gray-600 dark:text-palette-cream/70" />
                          {t('step1.name')} <span className="text-red-500">*</span>
                        </Label>
                        <Input
                          id="name"
                          placeholder={t('step1.namePlaceholder')}
                          value={campaignDetails.name}
                          onChange={(e) => setCampaignDetails({ ...campaignDetails, name: e.target.value })}
                          maxLength={FORM_CONSTANTS.MAX_LENGTHS.CAMPAIGN_NAME}
                          required
                          className="bg-gray-100 dark:bg-palette-dark-lighter border-2 border-gray-200 dark:border-palette-cream/10 hover:border-gray-300 dark:hover:border-palette-cream/20 focus:border-blue-500 dark:focus:border-palette-orange focus:ring-2 focus:ring-blue-500/20 dark:focus:ring-palette-orange/20 placeholder:text-gray-400 dark:placeholder:text-palette-cream/50 text-palette-navy dark:text-palette-cream transition-all h-10"
                        />
                        <p className="text-xs text-gray-500 dark:text-palette-cream/70">
                          {t('step1.nameCharacters', { current: campaignDetails.name.length, max: FORM_CONSTANTS.MAX_LENGTHS.CAMPAIGN_NAME })}
                        </p>
                      </div>

                      {/* All 4 dropdowns in one row */}
                      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                        <div className="space-y-2">
                          <Label htmlFor="startDate" className="text-palette-navy dark:text-palette-cream flex items-center gap-2 text-sm font-semibold">
                            <CalendarDays className="h-3.5 w-3.5 text-gray-600 dark:text-palette-cream/70" />
                            {t('step1.startDate')} <span className="text-red-500">*</span>
                            <TooltipProvider>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Info className="h-3.5 w-3.5 text-gray-400 dark:text-palette-cream/50 cursor-help" />
                                </TooltipTrigger>
                                <TooltipContent side="top" className="max-w-xs bg-white dark:bg-palette-dark-lighter border border-gray-300 dark:border-palette-cream/10">
                                  <p className="text-sm text-gray-700 dark:text-palette-cream">
                                    {t('step1.tooltips.dateRange')}
                                  </p>
                                </TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          </Label>
                          <Popover>
                            <PopoverTrigger asChild>
                              <Button
                                id="startDate"
                                variant="outline"
                                className="w-full justify-start text-left font-normal !bg-gray-100 dark:!bg-palette-dark-lighter border-2 border-gray-200 dark:border-palette-cream/10 hover:!bg-gray-200 dark:hover:!bg-palette-cream/10 hover:border-gray-300 dark:hover:border-palette-cream/20 focus:border-blue-500 dark:focus:border-palette-orange focus:ring-2 focus:ring-blue-500/20 dark:focus:ring-palette-orange/20 transition-all h-10 text-palette-navy dark:text-palette-cream"
                              >
                                <Calendar className="h-4 w-4 mr-2 text-gray-600 dark:text-palette-cream/70" />
                                {campaignDetails.startDate ? (
                                  new Date(campaignDetails.startDate + 'T00:00:00').toLocaleDateString(locale === 'es' ? 'es-ES' : 'en-US', {
                                    weekday: 'short',
                                    month: 'short',
                                    day: 'numeric',
                                    year: 'numeric'
                                  })
                                ) : (
                                  <span className="text-gray-400 dark:text-palette-cream/50">{t('step1.selectStartDate')}</span>
                                )}
                              </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-auto p-0 bg-white dark:bg-palette-dark-lighter border border-gray-200 dark:border-palette-cream/10" align="start">
                              <CalendarComponent
                                mode="single"
                                selected={campaignDetails.startDate ? new Date(campaignDetails.startDate + 'T00:00:00') : undefined}
                                locale={locale as 'en' | 'es'}
                                onSelect={(date: Date | undefined) => {
                                  if (date) {
                                    const year = date.getFullYear()
                                    const month = String(date.getMonth() + 1).padStart(2, '0')
                                    const day = String(date.getDate()).padStart(2, '0')
                                    const dateStr = `${year}-${month}-${day}`
                                    setCampaignDetails({ ...campaignDetails, startDate: dateStr })
                                  }
                                }}
                                disabled={(date) => {
                                  const today = new Date()
                                  today.setHours(0, 0, 0, 0)
                                  const compareDate = new Date(date)
                                  compareDate.setHours(0, 0, 0, 0)
                                  const maxDate = getMaxDate()
                                  return compareDate < today || compareDate > maxDate
                                }}
                                initialFocus
                                className="rounded-md border-0 bg-white dark:bg-palette-dark-lighter"
                              />
                            </PopoverContent>
                          </Popover>
                        </div>

                        <div className="space-y-2">
                          <Label htmlFor="endDate" className="text-palette-navy dark:text-palette-cream flex items-center gap-2 text-sm font-semibold">
                            <CalendarDays className="h-3.5 w-3.5 text-gray-600 dark:text-palette-cream/70" />
                            {t('step1.endDate')} <span className="text-red-500">*</span>
                            <TooltipProvider>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Info className="h-3.5 w-3.5 text-gray-400 dark:text-palette-cream/50 cursor-help" />
                                </TooltipTrigger>
                                <TooltipContent side="top" className="max-w-xs bg-white dark:bg-palette-dark-lighter border border-gray-300 dark:border-palette-cream/10">
                                  <p className="text-sm text-gray-700 dark:text-palette-cream">
                                    {t('step1.tooltips.dateRange')}
                                  </p>
                                </TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          </Label>
                          <Popover>
                            <PopoverTrigger asChild>
                              <Button
                                id="endDate"
                                variant="outline"
                                className="w-full justify-start text-left font-normal !bg-gray-100 dark:!bg-palette-dark-lighter border-2 border-gray-200 dark:border-palette-cream/10 hover:!bg-gray-200 dark:hover:!bg-palette-cream/10 hover:border-gray-300 dark:hover:border-palette-cream/20 focus:border-blue-500 dark:focus:border-palette-orange focus:ring-2 focus:ring-blue-500/20 dark:focus:ring-palette-orange/20 transition-all h-10 text-palette-navy dark:text-palette-cream"
                              >
                                <Calendar className="h-4 w-4 mr-2 text-gray-600 dark:text-palette-cream/70" />
                                {campaignDetails.endDate ? (
                                  new Date(campaignDetails.endDate + 'T00:00:00').toLocaleDateString(locale === 'es' ? 'es-ES' : 'en-US', {
                                    weekday: 'short',
                                    month: 'short',
                                    day: 'numeric',
                                    year: 'numeric'
                                  })
                                ) : (
                                  <span className="text-gray-400 dark:text-palette-cream/50">{t('step1.selectEndDate')}</span>
                                )}
                              </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-auto p-0 bg-white dark:bg-palette-dark-lighter border border-gray-200 dark:border-palette-cream/10" align="start">
                              <CalendarComponent
                                mode="single"
                                selected={campaignDetails.endDate ? new Date(campaignDetails.endDate + 'T00:00:00') : undefined}
                                locale={locale as 'en' | 'es'}
                                onSelect={(date: Date | undefined) => {
                                  if (date) {
                                    const year = date.getFullYear()
                                    const month = String(date.getMonth() + 1).padStart(2, '0')
                                    const day = String(date.getDate()).padStart(2, '0')
                                    const dateStr = `${year}-${month}-${day}`
                                    setCampaignDetails({ ...campaignDetails, endDate: dateStr })
                                  }
                                }}
                                disabled={(date) => {
                                  const today = new Date()
                                  today.setHours(0, 0, 0, 0)
                                  const compareDate = new Date(date)
                                  compareDate.setHours(0, 0, 0, 0)
                                  const maxDate = getMaxDate()
                                  if (compareDate < today || compareDate > maxDate) return true
                                  if (campaignDetails.startDate) {
                                    const startDate = new Date(campaignDetails.startDate + 'T00:00:00')
                                    startDate.setHours(0, 0, 0, 0)
                                    return compareDate < startDate
                                  }
                                  return false
                                }}
                                initialFocus
                                className="rounded-md border-0 bg-white dark:bg-palette-dark-lighter"
                              />
                            </PopoverContent>
                          </Popover>
                        </div>

                        <div className="space-y-2">
                          <Label className="text-palette-navy dark:text-palette-cream flex items-center gap-2 text-sm font-semibold">
                            <Repeat className="h-3.5 w-3.5 text-gray-600 dark:text-palette-cream/70" />
                            {t('step1.postingFrequency')} <span className="text-red-500">*</span>
                            <TooltipProvider>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Info className="h-3.5 w-3.5 text-gray-400 dark:text-palette-cream/50 cursor-help" />
                                </TooltipTrigger>
                                <TooltipContent side="top" className="max-w-xs bg-white dark:bg-palette-dark-lighter border border-gray-300 dark:border-palette-cream/10">
                                  <p className="text-sm text-gray-700 dark:text-palette-cream">
                                    {t('step1.tooltips.postingFrequency')}
                                  </p>
                                </TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          </Label>
                          <Select
                            value={campaignDetails.postingFrequency}
                            onValueChange={(value) => setCampaignDetails({ ...campaignDetails, postingFrequency: value })}
                          >
                            <SelectTrigger className="bg-gray-100 dark:bg-palette-dark-lighter border-2 border-gray-200 dark:border-palette-cream/10 hover:border-gray-300 dark:hover:border-palette-cream/20 focus:border-blue-500 dark:focus:border-palette-orange focus:ring-2 focus:ring-blue-500/20 dark:focus:ring-palette-orange/20 h-10 transition-all text-palette-navy dark:text-palette-cream">
                              <SelectValue placeholder={t('step1.selectFrequency')} />
                            </SelectTrigger>
                            <SelectContent className="bg-white dark:bg-palette-dark-lighter border-gray-300 dark:border-palette-cream/10">
                              {POSTING_FREQUENCY_OPTIONS.map((option) => (
                                <SelectItem key={option} value={option}>
                                  {option}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>

                        <div className="space-y-2">
                          <Label htmlFor="language" className="text-palette-navy dark:text-palette-cream flex items-center gap-2 text-sm font-semibold">
                            <FileText className="h-3.5 w-3.5 text-gray-600 dark:text-palette-cream/70" />
                            {t('step1.language')}
                            <TooltipProvider>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Info className="h-3.5 w-3.5 text-gray-400 dark:text-palette-cream/50 cursor-help" />
                                </TooltipTrigger>
                                <TooltipContent side="top" className="max-w-xs bg-white dark:bg-palette-dark-lighter border border-gray-300 dark:border-palette-cream/10">
                                  <p className="text-sm text-gray-700 dark:text-palette-cream">
                                    {t('step1.tooltips.language')}
                                  </p>
                                </TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          </Label>
                          <Select
                            value={campaignDetails.language}
                            onValueChange={(value) => setCampaignDetails({ ...campaignDetails, language: value })}
                          >
                            <SelectTrigger className="bg-gray-100 dark:bg-palette-dark-lighter border-2 border-gray-200 dark:border-palette-cream/10 hover:border-gray-300 dark:hover:border-palette-cream/20 focus:border-blue-500 dark:focus:border-palette-orange focus:ring-2 focus:ring-blue-500/20 dark:focus:ring-palette-orange/20 transition-all h-10 text-palette-navy dark:text-palette-cream">
                              <SelectValue>
                                {(() => {
                                  const lang = getLanguageByCode(campaignDetails.language) || getDefaultLanguage()
                                  return `${lang.name}${lang.nativeName !== lang.name ? ` (${lang.nativeName})` : ''}`
                                })()}
                              </SelectValue>
                            </SelectTrigger>
                            <SelectContent className="max-h-[300px] bg-white dark:bg-palette-dark-lighter border-gray-300 dark:border-palette-cream/10">
                              {SUPPORTED_LANGUAGES.map((lang) => (
                                <SelectItem key={lang.code} value={lang.code}>
                                  <div className="flex items-center justify-between w-full">
                                    <span>{lang.name}</span>
                                    {lang.nativeName !== lang.name && (
                                      <span className="text-gray-500 dark:text-palette-cream/70 ml-2">{lang.nativeName}</span>
                                    )}
                                  </div>
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      </div>

                      {/* Campaign Goals at the bottom */}
                      <div className="space-y-2">
                        <Label htmlFor="campaignGoals" className="text-palette-navy dark:text-palette-cream flex items-center gap-2 text-sm font-semibold">
                          <Target className="h-3.5 w-3.5 text-gray-600 dark:text-palette-cream/70" />
                          {t('step1.goals')} <span className="text-red-500">*</span>
                          <TooltipProvider>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Info className="h-3.5 w-3.5 text-gray-400 dark:text-palette-cream/50 cursor-help" />
                              </TooltipTrigger>
                              <TooltipContent side="top" className="max-w-xs bg-white dark:bg-palette-dark-lighter border border-gray-300 dark:border-palette-cream/10">
                                <p className="text-sm text-gray-700 dark:text-palette-cream">
                                  {t('step1.tooltips.campaignGoals')}
                                </p>
                              </TooltipContent>
                            </Tooltip>
                          </TooltipProvider>
                        </Label>

                        <div className="bg-gray-100 dark:bg-palette-dark-lighter border-2 border-gray-200 dark:border-palette-cream/10 hover:border-gray-300 dark:hover:border-palette-cream/20 focus-within:border-blue-500 dark:focus-within:border-palette-orange focus-within:ring-2 focus-within:ring-blue-500/20 dark:focus-within:ring-palette-orange/20 transition-all rounded-md min-h-[100px]">
                          <ChipInput
                            value={campaignDetails.campaignGoals}
                            onChange={(goals) => setCampaignDetails({ ...campaignDetails, campaignGoals: goals })}
                            placeholder={t('step1.goalsPlaceholder')}
                            className="border-0 shadow-none"
                            size="sm"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {currentStep === 2 && (
                <div className="space-y-5">
                  <ContentGuidelinesForm
                    data={contentGuidelinesData}
                    onChange={setContentGuidelinesData}
                    showCampaignFields={true}
                  />
                </div>
              )}

              {currentStep === 3 && (
                <div className="space-y-5">
                  {/* Target Platforms Section */}
                  <div className="bg-white dark:bg-palette-dark-lighter rounded-xl px-5 py-6 shadow-sm border border-gray-200 dark:border-palette-cream/10">
                    <div className="flex items-center gap-2 mb-4">
                      <div className="p-1.5 bg-gradient-to-br from-pink-50 to-pink-100 dark:from-palette-orange/20 dark:to-palette-orange/10 rounded-lg">
                        <Megaphone className="h-4 w-4 text-pink-600 dark:text-palette-orange" />
                      </div>
                      <Label className="text-lg font-semibold text-palette-navy dark:text-palette-cream">
                        {t('step1.targetPlatforms')} <span className="text-red-500">*</span>
                      </Label>
                    </div>
                    {socialAccounts.length === 0 ? (
                      <div className="p-4 bg-gray-50 dark:bg-palette-dark-lighter border-2 border-gray-200 dark:border-palette-cream/10 rounded-lg shadow-sm">
                        <p className="text-sm text-gray-800 dark:text-palette-cream font-medium">
                          {t('step1.noAccounts')}{' '}
                          <Link 
                            href={`/workspace/${workspaceId}/socials`}
                            className="text-palette-gold dark:text-palette-orange hover:underline font-semibold"
                          >
                            {t('step1.connectAccounts')}
                          </Link>
                        </p>
                      </div>
                    ) : (
                      <PlatformSelector
                        selectedPlatforms={campaignDetails.selectedPlatforms}
                        onSelectedPlatformsChange={(accountIds) => setCampaignDetails({ ...campaignDetails, selectedPlatforms: accountIds })}
                        mode="detailed"
                        size="sm"
                        contentFormats={[]}
                        excludePlatforms={['tiktok', 'youtube']}
                        alwaysSelectable={true}
                        allowWrap={true}
                      />
                    )}
                  </div>

                  {/* Optimize Per Platform Toggle */}
                  <div className="bg-white dark:bg-palette-dark-lighter rounded-xl px-5 py-4 shadow-sm border border-gray-200 dark:border-palette-cream/10">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Layers className="h-4 w-4 text-palette-orange" />
                        <div>
                          <p className="text-sm font-medium text-palette-navy dark:text-palette-cream flex items-center gap-1.5">
                            {t('step3.optimizePerPlatform', { defaultValue: 'Optimize per platform' })}
                            <TooltipProvider>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Info className="h-3.5 w-3.5 text-gray-400 dark:text-palette-cream/50 cursor-help" />
                                </TooltipTrigger>
                                <TooltipContent side="top" className="max-w-[250px] bg-white dark:bg-palette-dark-lighter border border-gray-300 dark:border-palette-cream/10">
                                  <p className="text-xs text-gray-700 dark:text-palette-cream">{t('step3.optimizePerPlatformTooltip', { defaultValue: 'When enabled, AI will tailor the content specifically for each platform (tone, length, hashtags). When disabled, the same content will be used across all selected platforms.' })}</p>
                                </TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          </p>
                          <p className="text-xs text-gray-500 dark:text-gray-400">
                            {t('step3.optimizePerPlatformDescription', { defaultValue: 'Generate unique content for each platform' })}
                          </p>
                        </div>
                      </div>
                      <Switch
                        checked={optimizePerPlatform}
                        onCheckedChange={setOptimizePerPlatform}
                      />
                    </div>
                  </div>

                  {/* Include Hashtags Selector */}
                  <div className="bg-white dark:bg-palette-dark-lighter rounded-xl px-5 py-4 shadow-sm border border-gray-200 dark:border-palette-cream/10">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Hash className="h-4 w-4 text-palette-orange" />
                        <div>
                          <p className="text-sm font-medium text-palette-navy dark:text-palette-cream flex items-center gap-1.5">
                            {t('step3.includeHashtags', { defaultValue: 'Include hashtags' })}
                            <TooltipProvider>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Info className="h-3.5 w-3.5 text-gray-400 dark:text-palette-cream/50 cursor-help" />
                                </TooltipTrigger>
                                <TooltipContent side="top" className="max-w-[250px] bg-white dark:bg-palette-dark-lighter border border-gray-300 dark:border-palette-cream/10">
                                  <p className="text-xs text-gray-700 dark:text-palette-cream">{t('step3.includeHashtagsTooltip', { defaultValue: 'Controls whether AI adds hashtags to generated posts. "Always" ensures hashtags on every post, "Sometimes" lets AI decide based on context, "Never" omits hashtags entirely.' })}</p>
                                </TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          </p>
                          <p className="text-xs text-gray-500 dark:text-gray-400">
                            {t('step3.includeHashtagsDescription', { defaultValue: 'Add relevant hashtags to generated posts' })}
                          </p>
                        </div>
                      </div>
                      <Select
                        value={includeHashtags}
                        onValueChange={(value) => setIncludeHashtags(value as 'always' | 'sometimes' | 'never')}
                      >
                        <SelectTrigger className="w-[140px] bg-gray-100 dark:bg-palette-dark-lighter border-2 border-gray-200 dark:border-palette-cream/10 hover:border-gray-300 dark:hover:border-palette-cream/20 focus:border-blue-500 dark:focus:border-palette-orange focus:ring-2 focus:ring-blue-500/20 dark:focus:ring-palette-orange/20 h-9 transition-all text-palette-navy dark:text-palette-cream text-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="bg-white dark:bg-palette-dark-lighter border-gray-300 dark:border-palette-cream/10">
                          <SelectItem value="always">{t('step3.hashtagsAlways', { defaultValue: 'Always' })}</SelectItem>
                          <SelectItem value="sometimes">{t('step3.hashtagsSometimes', { defaultValue: 'Sometimes' })}</SelectItem>
                          <SelectItem value="never">{t('step3.hashtagsNever', { defaultValue: 'Never' })}</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  {/* Include Emojis Selector */}
                  <div className="bg-white dark:bg-palette-dark-lighter rounded-xl px-5 py-4 shadow-sm border border-gray-200 dark:border-palette-cream/10">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Smile className="h-4 w-4 text-palette-orange" />
                        <div>
                          <p className="text-sm font-medium text-palette-navy dark:text-palette-cream flex items-center gap-1.5">
                            {t('step3.includeEmojis', { defaultValue: 'Include emojis' })}
                            <TooltipProvider>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Info className="h-3.5 w-3.5 text-gray-400 dark:text-palette-cream/50 cursor-help" />
                                </TooltipTrigger>
                                <TooltipContent side="top" className="max-w-[250px] bg-white dark:bg-palette-dark-lighter border border-gray-300 dark:border-palette-cream/10">
                                  <p className="text-xs text-gray-700 dark:text-palette-cream">{t('step3.includeEmojisTooltip', { defaultValue: 'Controls whether AI adds emojis to generated posts. "Always" ensures emojis on every post, "Sometimes" lets AI decide based on context, "Never" omits emojis entirely.' })}</p>
                                </TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          </p>
                          <p className="text-xs text-gray-500 dark:text-gray-400">
                            {t('step3.includeEmojisDescription', { defaultValue: 'Add emojis to generated posts' })}
                          </p>
                        </div>
                      </div>
                      <Select
                        value={includeEmojis}
                        onValueChange={(value) => setIncludeEmojis(value as 'always' | 'sometimes' | 'never')}
                      >
                        <SelectTrigger className="w-[140px] bg-gray-100 dark:bg-palette-dark-lighter border-2 border-gray-200 dark:border-palette-cream/10 hover:border-gray-300 dark:hover:border-palette-cream/20 focus:border-blue-500 dark:focus:border-palette-orange focus:ring-2 focus:ring-blue-500/20 dark:focus:ring-palette-orange/20 h-9 transition-all text-palette-navy dark:text-palette-cream text-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="bg-white dark:bg-palette-dark-lighter border-gray-300 dark:border-palette-cream/10">
                          <SelectItem value="always">{t('step3.emojisAlways', { defaultValue: 'Always' })}</SelectItem>
                          <SelectItem value="sometimes">{t('step3.emojisSometimes', { defaultValue: 'Sometimes' })}</SelectItem>
                          <SelectItem value="never">{t('step3.emojisNever', { defaultValue: 'Never' })}</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </div>
              )}

              {/* Navigation Buttons */}
              <div className="flex justify-between gap-3 pt-4 border-t border-gray-200 dark:border-palette-cream/10">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => onOpenChange(false)}
                  disabled={isSubmitting}
                >
                  {t('navigation.cancel')}
                </Button>
                <div className="flex gap-3">
                  {currentStep > 1 && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handlePrevious}
                      disabled={isSubmitting}
                    >
                      <ChevronLeft className="h-4 w-4 mr-2" />
                      {t('navigation.previous')}
                    </Button>
                  )}
                  {currentStep < totalSteps ? (
                    <Button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        handleNext(e)
                      }}
                      disabled={isSubmitting || (currentStep === 1 && !isStep1Valid) || (currentStep === 2 && !isStep2Valid) || (currentStep === 3 && !isStep3Valid)}
                      className="bg-palette-navy hover:bg-palette-navy/90 dark:bg-palette-orange dark:hover:bg-palette-orange/90 text-white"
                    >
                      {t('navigation.next')}
                      <ChevronRight className="h-4 w-4 ml-2" />
                    </Button>
                  ) : (
                    <Button
                      type="submit"
                      disabled={isSubmitting || !isFormValid}
                      className="bg-palette-navy hover:bg-palette-navy/90 dark:bg-palette-orange dark:hover:bg-palette-orange/90 text-white"
                    >
                      {isSubmitting ? (
                        <>
                          <Sparkles className="h-4 w-4 mr-2 animate-spin" />
                          {t('navigation.creating')}
                        </>
                      ) : (
                        <>
                          <Sparkles className="h-4 w-4 mr-2" />
                          {t('navigation.createCampaignPlan')}
                        </>
                      )}
                    </Button>
                  )}
                </div>
              </div>
            </form>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Workspace Settings Modal */}
      <WorkspaceSettingsModal
        open={workspaceSettingsModalOpen}
        onOpenChange={setWorkspaceSettingsModalOpen}
        initialTab={1}
      />
    </>
  )
}
