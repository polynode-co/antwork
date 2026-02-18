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
import { Sparkles, CalendarDays, FileText, Megaphone, Repeat, Calendar, Info, Plus, Check } from 'lucide-react'
import { ChipInput } from '@/components/ui/chip-input'
import { cn } from '@/lib/utils'
import Image from 'next/image'
import { 
  calculateBrandDnaCompletion
} from '@/lib/brand-dna-completion'
import { WorkspaceSettingsModal } from '@/components/forms/brand-dna/workspace-settings-modal'
import { Calendar as CalendarComponent } from '@/components/ui/calendar'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { ContentGuidelinesFormData } from '@/components/forms/brand-dna/content-guidelines-form'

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


  // V2: Campaign goals (chips)
  const [campaignGoals, setCampaignGoals] = React.useState<string[]>([])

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

  // Derive workspace-level goals from Brand DNA for quick-add suggestions
  const workspaceGoals = React.useMemo(() => {
    if (!brandDna?.contentGuidelines?.mainGoals) return []
    return resolveBilingualArray(brandDna.contentGuidelines.mainGoals, locale)
  }, [brandDna, locale])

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

  // Validate step 1 (Campaign Setup: name, dates, frequency, platforms, language)
  const isStep1Valid = React.useMemo(() => {
    if (!campaignDetails.name?.trim() || !campaignDetails.startDate || !campaignDetails.endDate || !campaignDetails.postingFrequency) {
      return false
    }

    // Must have at least one platform
    if (campaignDetails.selectedPlatforms.length === 0) {
      return false
    }

    // Validate date range
    try {
      const startDate = new Date(campaignDetails.startDate)
      const endDate = new Date(campaignDetails.endDate)
      if (startDate >= endDate) {
        return false
      }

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

  const isFormValid = React.useMemo(() => {
    return isStep1Valid && campaignGoals.length >= 1
  }, [isStep1Valid, campaignGoals])

  // Reset form when modal closes
  React.useEffect(() => {
    if (!open) {
      setCampaignDetails({
        name: '',
        startDate: '',
        endDate: '',
        postingFrequency: '',
        campaignGoals: [],
        selectedPlatforms: [],
        language: locale || 'en',
      })
      setCampaignGoals([])
      setIsSubmitting(false)
    }
  }, [open, locale])

  const handleCreateCampaign = async (e?: React.FormEvent) => {
    if (e) {
      e.preventDefault()
      e.stopPropagation()
    }
    
    if (!user?.uid) {
      toast.error(t('errors.mustBeLoggedIn'))
      return
    }

    // Validate all required fields
    if (!campaignDetails.name?.trim() || !campaignDetails.startDate || !campaignDetails.endDate) {
      toast.error(t('errors.fillRequiredFields'))
      return
    }

    if (campaignDetails.selectedPlatforms.length === 0) {
      toast.error(t('errors.selectAtLeastOneAccount'))
      return
    }

    if (campaignGoals.length === 0) {
      toast.error(t('errors.fillRequiredFields'))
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

      // Store goals as brief (joined for AI pipeline)
      settings.brief = campaignGoals.join('. ')
      settings.goals = campaignGoals

      // Store Brand DNA content guidelines silently (for post generation context)
      if (contentGuidelinesData.additionalGuidance && contentGuidelinesData.additionalGuidance.trim()) {
        settings.additionalGuidance = contentGuidelinesData.additionalGuidance.trim()
      }

      if (contentGuidelinesData.toneOfVoice && contentGuidelinesData.toneOfVoice.length > 0) {
        settings.toneOfVoice = contentGuidelinesData.toneOfVoice
      }

      if (contentGuidelinesData.targetAudience && contentGuidelinesData.targetAudience.length > 0) {
        settings.targetAudience = contentGuidelinesData.targetAudience
      }

      // Store campaign goals from Brand DNA
      if (campaignDetails.campaignGoals && campaignDetails.campaignGoals.length > 0) {
        settings.campaignGoals = campaignDetails.campaignGoals.join(', ')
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
        language: campaignDetails.language || locale || 'en',
      } as Campaign['settings']

      const campaignId = await DatabaseService.createCampaign(user.uid, {
        name: campaignDetails.name,
        workspaceId,
        startDate,
        endDate,
        postFrequency,
        settings: campaignSettings
      })

      // V2: Dispatch topic generation via Cloud Tasks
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
          userLocale: campaignDetails.language || locale,
        }),
        keepalive: true,
      }).catch((error) => {
        console.error('Error starting topic generation:', error)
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
              <form className="space-y-4" onSubmit={handleCreateCampaign}>
                <div className="space-y-4">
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

                      {/* Target Platforms */}
                      <div className="space-y-2">
                        <div className="flex items-center gap-2 mb-2">
                          <div className="p-1.5 bg-gradient-to-br from-pink-50 to-pink-100 dark:from-palette-orange/20 dark:to-palette-orange/10 rounded-lg">
                            <Megaphone className="h-4 w-4 text-pink-600 dark:text-palette-orange" />
                          </div>
                          <Label className="text-sm font-semibold text-palette-navy dark:text-palette-cream">
                            {t('step1.targetPlatforms')} <span className="text-red-500">*</span>
                          </Label>
                        </div>
                        {socialAccounts.length === 0 ? (
                          <div className="p-4 bg-gray-50 dark:bg-palette-dark-lighter border-2 border-gray-200 dark:border-palette-cream/10 rounded-lg shadow-sm">
                            <p className="text-sm text-gray-800 dark:text-palette-cream font-medium">
                              {t('step1.noAccounts')}{' '}
                              <Link
                                href={`/workspace/${workspaceId}/brand-hub?tab=socials`}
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

                  {/* Campaign Goals */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="goals" className="text-palette-navy dark:text-palette-cream text-sm font-semibold">
                        {t('goalsLabel', { defaultValue: 'Campaign Goals' })} <span className="text-red-500">*</span>
                      </Label>
                      {/* Quick-add from workspace goals */}
                      {workspaceGoals.length > 0 && (
                        <Popover>
                          <PopoverTrigger asChild>
                            <button
                              type="button"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-gray-500 dark:text-palette-cream/60 hover:text-palette-navy dark:hover:text-palette-orange hover:bg-gray-100 dark:hover:bg-palette-cream/10 transition-colors"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              {t('addFromWorkspace', { defaultValue: 'Add from workspace' })}
                            </button>
                          </PopoverTrigger>
                          <PopoverContent align="end" className="w-80 p-2" sideOffset={4}>
                            <div className="space-y-1">
                              {workspaceGoals.map((goal) => {
                                const isAdded = campaignGoals.includes(goal)
                                return (
                                  <button
                                    key={goal}
                                    type="button"
                                    onClick={() => {
                                      if (isAdded) {
                                        setCampaignGoals(campaignGoals.filter(g => g !== goal))
                                      } else {
                                        setCampaignGoals([...campaignGoals, goal])
                                      }
                                    }}
                                    className={cn(
                                      "w-full flex items-start gap-2 px-2.5 py-2 rounded-md text-xs text-left transition-colors",
                                      isAdded
                                        ? "bg-palette-navy/10 dark:bg-palette-orange/15 text-palette-navy dark:text-palette-orange"
                                        : "text-gray-700 dark:text-palette-cream/80 hover:bg-gray-100 dark:hover:bg-palette-cream/10"
                                    )}
                                  >
                                    <span className="shrink-0 mt-0.5">
                                      {isAdded ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5 text-gray-400 dark:text-palette-cream/40" />}
                                    </span>
                                    <span className="line-clamp-2">{goal}</span>
                                  </button>
                                )
                              })}
                            </div>
                          </PopoverContent>
                        </Popover>
                      )}
                    </div>
                    <ChipInput
                      value={campaignGoals}
                      onChange={setCampaignGoals}
                      placeholder={t('goalsPlaceholder', { defaultValue: 'Type a goal and press Enter...' })}
                      size="sm"
                      className="min-h-[200px] max-h-[350px]"
                    />
                    <p className="text-xs text-gray-500 dark:text-palette-cream/70">
                      {t('goalsHelp', { defaultValue: 'Add your campaign goals. Press Enter after each one.' })}
                    </p>
                  </div>

                </div>

              {/* Action Buttons */}
              <div className="flex justify-between gap-3 pt-4 border-t border-gray-200 dark:border-palette-cream/10">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => onOpenChange(false)}
                  disabled={isSubmitting}
                >
                  {t('navigation.cancel')}
                </Button>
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
