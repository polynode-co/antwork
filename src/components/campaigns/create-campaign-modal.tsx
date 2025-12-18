"use client"

import React from 'react'
import { flushSync } from 'react-dom'
import { useAuth } from '@/components/auth/auth-context'
import Link from 'next/link'
import { toast } from 'sonner'
import { DatabaseService } from '@/services/database-service'
import { Campaign, BrandDNA, KnowledgeBase } from '@/types/database'
import { FORM_CONSTANTS } from '@/components/forms/shared/form-constants'
import { collection, query, where, getDocs } from 'firebase/firestore'
import { db } from '@/lib/firebase'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { PlatformSelector, useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { Sparkles, CalendarDays, Target, FileText, Megaphone, Repeat, Calendar, AlertCircle, ChevronRight, ChevronLeft } from 'lucide-react'
import { CampaignGenerationOverlay } from '@/components/ui/campaign-generation-overlay'
import Image from 'next/image'
import { 
  calculateBrandDnaCompletion,
  calculateBrandIdentityCompletion,
  calculateTargetAudienceCompletion,
  calculateContentGuidelinesCompletion
} from '@/lib/brand-dna-completion'
import { BrandDnaModal } from '@/components/forms/brand-dna/brand-dna-modal'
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
import { TargetAudienceForm, TargetAudienceFormData } from '@/components/forms/brand-dna/target-audience-form'
import { ContentGuidelinesForm, ContentGuidelinesFormData } from '@/components/forms/brand-dna/content-guidelines-form'
import { ChipInput } from '@/components/ui/chip-input'
import { useTranslations, useLocale } from 'next-intl'
import { SUPPORTED_LANGUAGES, getLanguageByCode, getDefaultLanguage } from '@/lib/languages'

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

  // Campaign goals options
  const CAMPAIGN_GOALS_OPTIONS = [
    t('campaignGoals.educate'),
    t('campaignGoals.inspire'),
    t('campaignGoals.entertain'),
    t('campaignGoals.sell'),
    t('campaignGoals.buildCommunity'),
    t('campaignGoals.buildBrandAwareness'),
    t('campaignGoals.generateLeads'),
    t('campaignGoals.showcaseProducts')
  ]

  // Brand profile state
  const [, setIsProfileComplete] = React.useState<boolean>(false)
  const [, setProfileCompletion] = React.useState<number>(0)
  const [isLoadingBrandDna, setIsLoadingBrandDna] = React.useState(true)
  const [brandDna, setBrandDna] = React.useState<BrandDNA | null>(null)
  const [brandDnaCompletion, setBrandDnaCompletion] = React.useState<{
    brandIdentity: number
    targetAudience: number
    contentGuidelines: number
  }>({
    brandIdentity: 0,
    targetAudience: 0,
    contentGuidelines: 0
  })
  const [brandDnaModalOpen, setBrandDnaModalOpen] = React.useState(false)
  
  // Knowledge Base state
  const [knowledgeBaseHasData, setKnowledgeBaseHasData] = React.useState<boolean>(false)
  const [isLoadingKnowledgeBase, setIsLoadingKnowledgeBase] = React.useState(true)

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

  // Step 2: Target Audience (prepopulated from brand DNA, editable)
  const [targetAudienceData, setTargetAudienceData] = React.useState<TargetAudienceFormData>({
    targetAudience: '',
    ageRange: [],
    gender: '',
    location: [],
    incomeLevel: '',
    businessType: '',
    platforms: [],
    painPoints: '',
    goals: '',
    influencers: '',
    interests: [],
    lifestyle: [],
    buyingMotivations: [],
    decisionStyles: [],
    brandPerceptions: [],
  })

  // Step 3: Content Guidelines (prepopulated from brand DNA, editable)
  const [contentGuidelinesData, setContentGuidelinesData] = React.useState<ContentGuidelinesFormData>({
    contentPurpose: [],
    toneOfVoice: [],
    postStructure: [],
    contentLength: '',
    postingFrequency: '',
    contentThemes: [],
    contentFormats: [],
    doNotMention: '',
    includeHashtags: '',
  })
  
  const [isSubmitting, setIsSubmitting] = React.useState(false)
  const [isGeneratingPlan, setIsGeneratingPlan] = React.useState(false)
  const [genOpen, setGenOpen] = React.useState(false)
  const [genTotal] = React.useState(1)
  const [genCount] = React.useState(0)
  const genIntervalRef = React.useRef<number | null>(null)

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
          const brandIdentityCompletion = calculateBrandIdentityCompletion(loadedBrandDna)
          const targetAudienceCompletion = calculateTargetAudienceCompletion(loadedBrandDna)
          const contentGuidelinesCompletion = calculateContentGuidelinesCompletion(loadedBrandDna)
          const complete = completion === 100
          
          setIsProfileComplete(complete)
          setProfileCompletion(completion)
          setBrandDna(loadedBrandDna)
          setBrandDnaCompletion({
            brandIdentity: brandIdentityCompletion,
            targetAudience: targetAudienceCompletion,
            contentGuidelines: contentGuidelinesCompletion
          })
        } else {
          setIsProfileComplete(false)
          setProfileCompletion(0)
          setBrandDna(null)
          setBrandDnaCompletion({
            brandIdentity: 0,
            targetAudience: 0,
            contentGuidelines: 0
          })
        }
      } catch (error) {
        console.error('Error checking brand DNA:', error)
        setIsProfileComplete(false)
        setProfileCompletion(0)
        setBrandDnaCompletion({
          brandIdentity: 0,
          targetAudience: 0,
          contentGuidelines: 0
        })
      } finally {
        setIsLoadingBrandDna(false)
      }
    }
    
    checkBrandDna()
  }, [workspaceId])

  // Check for knowledge base completeness
  React.useEffect(() => {
    const checkKnowledgeBase = async () => {
      if (!workspaceId) return
      
      setIsLoadingKnowledgeBase(true)
      try {
        const kbDoc = await DatabaseService.getDoc(
          `knowledge_base/${workspaceId}`
        )
        
        if (kbDoc.exists()) {
          const kb = kbDoc.data() as KnowledgeBase
          const hasData = 
            (kb.products && kb.products.length > 0) ||
            (kb.caseStudies && kb.caseStudies.length > 0) ||
            (kb.metrics && kb.metrics.length > 0) ||
            (kb.recentNews && kb.recentNews.length > 0) ||
            (kb.contentAssets && kb.contentAssets.length > 0)
          setKnowledgeBaseHasData(hasData || false)
        } else {
          setKnowledgeBaseHasData(false)
        }
      } catch (error) {
        console.error('Error checking knowledge base:', error)
        setKnowledgeBaseHasData(false)
      } finally {
        setIsLoadingKnowledgeBase(false)
      }
    }
    
    checkKnowledgeBase()
  }, [workspaceId])

  // Populate target audience and content guidelines from Brand DNA when brand DNA is loaded
  // This happens once when brand DNA is first loaded, and the user can then edit these values
  // without affecting the brand DNA
  React.useEffect(() => {
    if (!brandDna) return
    
    // Always populate target audience from Brand DNA
    if (brandDna.targetAudience) {
      const targetAudience = brandDna.targetAudience
      setTargetAudienceData({
        targetAudience: targetAudience.targetAudience?.trim() || '',
        ageRange: Array.isArray(targetAudience.ageRange) ? targetAudience.ageRange : [],
        gender: targetAudience.gender || '',
        location: Array.isArray(targetAudience.location) ? targetAudience.location : [],
        incomeLevel: targetAudience.incomeLevel || '',
        businessType: targetAudience.businessType || '',
        platforms: Array.isArray(targetAudience.favoritePlatforms) ? targetAudience.favoritePlatforms : [],
        painPoints: targetAudience.painPoints || '',
        goals: targetAudience.goals || '',
        influencers: targetAudience.influencers || '',
        interests: Array.isArray(targetAudience.interests) ? targetAudience.interests : [],
        lifestyle: Array.isArray(targetAudience.lifestyle) ? targetAudience.lifestyle : [],
        buyingMotivations: Array.isArray(targetAudience.buyingMotivations) ? targetAudience.buyingMotivations : [],
        decisionStyles: Array.isArray(targetAudience.decisionStyle) ? targetAudience.decisionStyle : [],
        brandPerceptions: Array.isArray(targetAudience.brandPerception) ? targetAudience.brandPerception : [],
      })
    }
    
    // Always populate content guidelines from Brand DNA
    if (brandDna.contentGuidelines) {
      const contentGuidelines = brandDna.contentGuidelines
      
      const themes = Array.isArray(contentGuidelines.contentThemes)
        ? contentGuidelines.contentThemes
        : typeof contentGuidelines.contentThemes === 'string'
        ? contentGuidelines.contentThemes.split(',').map(t => t.trim()).filter(t => t)
        : []
      
      const toneOfVoice: string[] = Array.isArray(contentGuidelines.toneOfVoice) 
        ? contentGuidelines.toneOfVoice 
        : typeof contentGuidelines.toneOfVoice === 'string'
        ? (contentGuidelines.toneOfVoice as string).split(',').map((t: string) => t.trim()).filter((t: string) => t)
        : []
      
      const contentLength = Array.isArray(contentGuidelines.length)
        ? contentGuidelines.length[0] || ''
        : contentGuidelines.length || ''
      
      const contentPurpose = Array.isArray(contentGuidelines.contentPurpose)
        ? contentGuidelines.contentPurpose
        : typeof contentGuidelines.contentPurpose === 'string'
        ? [contentGuidelines.contentPurpose]
        : []
      
      setContentGuidelinesData({
        contentPurpose,
        toneOfVoice,
        postStructure: Array.isArray(contentGuidelines.postStructure) ? contentGuidelines.postStructure : [],
        contentLength,
        postingFrequency: contentGuidelines.postingFrequency || '',
        contentThemes: themes,
        contentFormats: Array.isArray(contentGuidelines.formats) ? contentGuidelines.formats : [],
        doNotMention: contentGuidelines.doNotMention || '',
        includeHashtags: contentGuidelines.includeHashtags || '',
      })
    }
  }, [brandDna])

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

    // At least one platform must be selected
    if (campaignDetails.selectedPlatforms.length === 0) {
      return false
    }

    return true
  }, [campaignDetails, getMaxDate])

  // Validate step 2 (Target Audience) - check required fields
  const isStep2Valid = React.useMemo(() => {
    return !!(
      targetAudienceData.targetAudience?.trim() &&
      targetAudienceData.ageRange.length > 0 &&
      targetAudienceData.location.length > 0 &&
      targetAudienceData.painPoints?.trim() &&
      targetAudienceData.goals?.trim() &&
      targetAudienceData.interests.length > 0 &&
      targetAudienceData.lifestyle.length > 0 &&
      targetAudienceData.buyingMotivations.length > 0
    )
  }, [targetAudienceData])

  // Validate step 3 (Content Guidelines) - check required fields
  const isStep3Valid = React.useMemo(() => {
    return !!(
      contentGuidelinesData.toneOfVoice.length > 0 &&
      contentGuidelinesData.postStructure.length > 0 &&
      contentGuidelinesData.contentLength &&
      contentGuidelinesData.contentThemes.length > 0 &&
      contentGuidelinesData.contentFormats.length > 0
    )
  }, [contentGuidelinesData])

  // Validate if form is ready to submit (all steps valid)
  const isFormValid = React.useMemo(() => {
    // Check that all Brand DNA sections are at 100%
    if (brandDnaCompletion.brandIdentity < 100 || 
        brandDnaCompletion.targetAudience < 100 || 
        brandDnaCompletion.contentGuidelines < 100) {
      return false
    }

    return isStep1Valid && isStep2Valid && isStep3Valid
  }, [
    brandDnaCompletion.brandIdentity,
    brandDnaCompletion.targetAudience,
    brandDnaCompletion.contentGuidelines,
    isStep1Valid,
    isStep2Valid,
    isStep3Valid
  ])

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
        toast.error(t('errors.completeTargetAudience'))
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

  // Cleanup interval on unmount
  React.useEffect(() => {
    const intervalId = genIntervalRef.current
    return () => {
      if (intervalId) {
        window.clearInterval(intervalId)
      }
    }
  }, [])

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
      // Reset target audience and content guidelines will be repopulated from brand DNA when modal opens
      setIsSubmitting(false)
      setGenOpen(false)
      setIsGeneratingPlan(false)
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

    // Validate that all Brand DNA sections are at 100%
    if (brandDnaCompletion.brandIdentity < 100 || 
        brandDnaCompletion.targetAudience < 100 || 
        brandDnaCompletion.contentGuidelines < 100) {
      const incomplete: string[] = []
      if (brandDnaCompletion.brandIdentity < 100) {
        incomplete.push(t('brandDnaWarning.brandIdentity', { percent: brandDnaCompletion.brandIdentity }))
      }
      if (brandDnaCompletion.targetAudience < 100) {
        incomplete.push(t('brandDnaWarning.targetAudience', { percent: brandDnaCompletion.targetAudience }))
      }
      if (brandDnaCompletion.contentGuidelines < 100) {
        incomplete.push(t('brandDnaWarning.contentGuidelines', { percent: brandDnaCompletion.contentGuidelines }))
      }
      toast.error(t('errors.completeBrandDna', { sections: incomplete.join(', ') }))
      return
    }

    // Warn if Knowledge Base is empty (but don't block)
    if (!isLoadingKnowledgeBase && !knowledgeBaseHasData) {
      toast.warning(t('errors.knowledgeBaseEmpty'), {
        duration: 6000,
        action: {
          label: t('errors.syncKnowledgeBase'),
          onClick: () => {
            window.open(`/workspace/${workspaceId}/knowledge-base`, '_blank')
          }
        }
      })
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

    // Show loading modal IMMEDIATELY before any async operations
    flushSync(() => {
      setGenOpen(true)
      setIsGeneratingPlan(true)
      setIsSubmitting(true)
    })

    try {
      if (!campaignDetails.startDate || !campaignDetails.endDate) {
        toast.error(t('errors.selectDates'))
        setIsSubmitting(false)
        setGenOpen(false)
        setIsGeneratingPlan(false)
        return
      }
      
      const startDate = new Date(campaignDetails.startDate)
      const endDate = new Date(campaignDetails.endDate)
      
      if (startDate >= endDate) {
        toast.error(t('errors.endDateAfterStart'))
        setIsSubmitting(false)
        setGenOpen(false)
        setIsGeneratingPlan(false)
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
        setGenOpen(false)
        setIsGeneratingPlan(false)
        return
      }
      
      if (endDateOnly > maxDate) {
        toast.error(t('errors.endDateTooFar'))
        setIsSubmitting(false)
        setGenOpen(false)
        setIsGeneratingPlan(false)
        return
      }

      const settings: Record<string, unknown> = {}
      
      // Save Target Audience fields
      if (targetAudienceData.targetAudience && targetAudienceData.targetAudience.trim()) {
        settings.targetAudience = targetAudienceData.targetAudience.trim()
      }
      
      // Save demographics fields
      if (targetAudienceData.ageRange && targetAudienceData.ageRange.length > 0) {
        settings.ageRange = targetAudienceData.ageRange
      }
      if (targetAudienceData.gender) {
        settings.gender = targetAudienceData.gender
      }
      if (targetAudienceData.location && targetAudienceData.location.length > 0) {
        settings.location = targetAudienceData.location
      }
      if (targetAudienceData.incomeLevel) {
        settings.incomeLevel = targetAudienceData.incomeLevel
      }
      if (targetAudienceData.businessType) {
        settings.businessType = targetAudienceData.businessType
      }
      
      // Save Content Guidelines fields
      if (contentGuidelinesData.contentThemes && contentGuidelinesData.contentThemes.length > 0) {
        settings.contentTheme = contentGuidelinesData.contentThemes.join(', ')
      }
      
      if (contentGuidelinesData.doNotMention && contentGuidelinesData.doNotMention.trim()) {
        settings.doNotMention = contentGuidelinesData.doNotMention.trim()
      }
      
      if (contentGuidelinesData.toneOfVoice && contentGuidelinesData.toneOfVoice.length > 0) {
        settings.toneOfVoice = contentGuidelinesData.toneOfVoice
      }
      
      // Save campaign goals as both string (for backward compatibility) and array (for contentPurpose)
      if (campaignDetails.campaignGoals && campaignDetails.campaignGoals.length > 0) {
        // Join goals with comma for display/storage as string
        const goalsString = campaignDetails.campaignGoals.join(', ')
        settings.campaignGoals = goalsString
        // Store as array for contentPurpose to allow distribution across posts
        settings.contentPurpose = campaignDetails.campaignGoals
      }
      
      if (contentGuidelinesData.postStructure && contentGuidelinesData.postStructure.length > 0) {
        settings.postStructure = contentGuidelinesData.postStructure
      }
      
      if (contentGuidelinesData.contentFormats && contentGuidelinesData.contentFormats.length > 0) {
        settings.contentFormats = contentGuidelinesData.contentFormats
      }
      
      if (contentGuidelinesData.contentLength && contentGuidelinesData.contentLength.trim()) {
        settings.contentLength = contentGuidelinesData.contentLength.trim()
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
        setGenOpen(false)
        setIsGeneratingPlan(false)
        return
      }

      // Include platforms and language in initial campaign creation
      const campaignSettings = {
        ...settings,
        platforms: platforms,
        optimizeByPlatform: false,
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
      
      setIsSubmitting(false)
      
      // Start plan generation immediately after campaign creation
      const planGenerationPromise = fetch(`/api/ai/campaigns/${campaignId}/plan`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          userId: user.uid,
          workspaceId,
          platforms: platforms,
        }),
      })

      // Wait for plan generation
      try {
        const planResponse = await planGenerationPromise

        if (!planResponse.ok) {
          const errorData = await planResponse.json().catch(() => ({ error: 'Unknown error' }))
          throw new Error(errorData.error || 'Failed to generate plan')
        }

        // Close modal and redirect to plan page
        onOpenChange(false)
        window.location.href = `/workspace/${workspaceId}/campaigns/${campaignId}/plan`
      } catch (error) {
        console.error('Error generating plan:', error)
        toast.error(error instanceof Error ? error.message : t('errors.failedToGeneratePlan'))
        // Still redirect to plan page so user can generate manually
        onOpenChange(false)
        window.location.href = `/workspace/${workspaceId}/campaigns/${campaignId}/plan`
      }
      
    } catch (error) {
      console.error('Error creating campaign:', error)
      toast.error(t('errors.failedToCreate'))
      setIsSubmitting(false)
      setGenOpen(false)
      setIsGeneratingPlan(false)
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="!max-w-6xl sm:!max-w-6xl w-full max-h-[90vh] overflow-y-auto !border-0">
          <DialogHeader>
            <DialogTitle>{t('title')}</DialogTitle>
            <DialogDescription>
              {t('description')}
            </DialogDescription>
          </DialogHeader>

          {/* Brand DNA Completion Warning */}
          {!isLoadingBrandDna && (brandDnaCompletion.brandIdentity < 100 || 
                                  brandDnaCompletion.targetAudience < 100 || 
                                  brandDnaCompletion.contentGuidelines < 100) && (
            <div className="p-4 bg-gradient-to-br from-yellow-50 to-yellow-100 border-2 border-yellow-300 rounded-lg shadow-sm">
              <div className="flex items-start gap-3">
                <AlertCircle className="h-5 w-5 text-yellow-600 flex-shrink-0 mt-0.5" />
                <div className="flex-1">
                  <p className="text-sm font-semibold text-yellow-800 mb-2">
                    {t('brandDnaWarning.title')}
                  </p>
                  <div className="space-y-1 text-xs text-yellow-700">
                    {brandDnaCompletion.brandIdentity < 100 && (
                      <p>• {t('brandDnaWarning.brandIdentity', { percent: brandDnaCompletion.brandIdentity })}</p>
                    )}
                    {brandDnaCompletion.targetAudience < 100 && (
                      <p>• {t('brandDnaWarning.targetAudience', { percent: brandDnaCompletion.targetAudience })}</p>
                    )}
                    {brandDnaCompletion.contentGuidelines < 100 && (
                      <p>• {t('brandDnaWarning.contentGuidelines', { percent: brandDnaCompletion.contentGuidelines })}</p>
                    )}
                  </div>
                  <button 
                    onClick={() => {
                      setBrandDnaModalOpen(true)
                      onOpenChange(false)
                    }}
                    className="text-sm text-yellow-800 hover:text-yellow-900 underline font-semibold mt-2 inline-block"
                  >
                    {t('brandDnaWarning.completeButton')}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Knowledge Base Warning */}
          {!isLoadingKnowledgeBase && !knowledgeBaseHasData && 
           brandDnaCompletion.brandIdentity === 100 && 
           brandDnaCompletion.targetAudience === 100 && 
           brandDnaCompletion.contentGuidelines === 100 && (
            <div className="p-4 bg-gradient-to-br from-blue-50 to-blue-100 border-2 border-blue-300 rounded-lg shadow-sm">
              <div className="flex items-start gap-3">
                <AlertCircle className="h-5 w-5 text-blue-600 flex-shrink-0 mt-0.5" />
                <div className="flex-1">
                  <p className="text-sm font-semibold text-blue-800 mb-2">
                    {t('knowledgeBaseWarning.title')}
                  </p>
                  <p className="text-xs text-blue-700 mb-2">
                    {t('knowledgeBaseWarning.description')}
                  </p>
                  <Link 
                    href={`/workspace/${workspaceId}/knowledge-base`}
                    className="text-sm text-blue-800 hover:text-blue-900 underline font-semibold inline-block"
                  >
                    {t('knowledgeBaseWarning.syncButton')}
                  </Link>
                </div>
              </div>
            </div>
          )}

          {isLoadingBrandDna || isGeneratingPlan ? (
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
                <p className="text-palette-navy font-medium text-xl">
                  {isGeneratingPlan ? tLoaders('generatingCampaignPlan') : tLoaders('loading')}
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
                          ? 'bg-palette-navy text-white border-palette-navy'
                          : currentStep > step
                          ? 'bg-green-500 text-white border-green-500'
                          : 'bg-white text-gray-400 border-gray-300'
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
                        currentStep === step ? 'text-palette-navy' : currentStep > step ? 'text-green-600' : 'text-gray-400'
                      }`}>
                        {step === 1 ? t('steps.campaignDetails') : step === 2 ? t('steps.targetAudience') : t('steps.contentGuidelines')}
                      </span>
                    </div>
                    {step < totalSteps && (
                      <div className={`flex-1 h-0.5 mx-4 ${
                        currentStep > step ? 'bg-green-500' : 'bg-gray-300'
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
                  <div className="bg-white rounded-xl p-5 shadow-sm border border-gray-200">
                      <div className="flex items-center justify-between mb-5">
                      <div className="flex items-center gap-2">
                        <div className="p-1.5 bg-gradient-to-br from-blue-50 to-blue-100 rounded-lg">
                          <Sparkles className="h-4 w-4 text-blue-600" />
                        </div>
                        <h2 className="text-lg font-semibold text-palette-navy">{t('step1.campaignDetails')}</h2>
                      </div>
                      {postCount > 0 && campaignDetails.startDate && campaignDetails.endDate && campaignDetails.postingFrequency && (
                        <div className="flex items-center gap-2 px-3 py-2 bg-blue-50 border border-blue-200 rounded-lg">
                          <div className="flex items-center gap-2">
                            <div className="w-2 h-2 bg-blue-500 rounded-full"></div>
                            <p className="text-sm text-blue-700 font-medium">
                              {t('step1.postsWillBeGenerated', { 
                                count: postCount, 
                                post: postCount === 1 ? t('step1.posts') : t('step1.postsPlural')
                              })}
                            </p>
                          </div>
                        </div>
                      )}
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <div className="space-y-2 md:col-span-3">
                        <Label htmlFor="name" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                          <FileText className="h-3.5 w-3.5 text-gray-600" />
                          {t('step1.name')} <span className="text-red-500">*</span>
                        </Label>
                        <Input
                          id="name"
                          placeholder={t('step1.namePlaceholder')}
                          value={campaignDetails.name}
                          onChange={(e) => setCampaignDetails({ ...campaignDetails, name: e.target.value })}
                          maxLength={FORM_CONSTANTS.MAX_LENGTHS.CAMPAIGN_NAME}
                          required
                          className="bg-white border-2 border-gray-200 hover:border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 placeholder:text-gray-400 transition-all h-10"
                        />
                        <p className="text-xs text-gray-500">
                          {t('step1.nameCharacters', { current: campaignDetails.name.length, max: FORM_CONSTANTS.MAX_LENGTHS.CAMPAIGN_NAME })}
                        </p>
                      </div>

                      <div className="space-y-2 md:col-span-3">
                        <Label htmlFor="campaignGoals" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                          <Target className="h-3.5 w-3.5 text-gray-600" />
                          {t('step1.goals')} <span className="text-red-500">*</span>
                        </Label>
                        
                        {/* Predefined purposes as selectable chips */}
                        <div className="mb-3">
                          <p className="text-xs text-gray-600 mb-2 font-medium">{t('step1.quickAdd')}</p>
                          <div className="flex flex-wrap gap-2">
                            {CAMPAIGN_GOALS_OPTIONS.map((purpose) => {
                              const isSelected = campaignDetails.campaignGoals.includes(purpose)
                              return (
                                <button
                                  key={purpose}
                                  type="button"
                                  onClick={() => {
                                    if (isSelected) {
                                      setCampaignDetails({
                                        ...campaignDetails,
                                        campaignGoals: campaignDetails.campaignGoals.filter(g => g !== purpose)
                                      })
                                    } else {
                                      setCampaignDetails({
                                        ...campaignDetails,
                                        campaignGoals: [...campaignDetails.campaignGoals, purpose]
                                      })
                                    }
                                  }}
                                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-all border ${
                                    isSelected
                                      ? 'bg-palette-navy text-white border-palette-navy hover:bg-palette-navy/90'
                                      : 'bg-white text-gray-700 border-gray-300 hover:border-gray-400 hover:bg-gray-50'
                                  }`}
                                >
                                  {purpose}
                                </button>
                              )
                            })}
                          </div>
                        </div>
                        
                        <div className="bg-gray-50 border-2 border-gray-200 hover:border-gray-300 focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500/20 transition-all rounded-md min-h-[100px]">
                          <ChipInput
                            value={campaignDetails.campaignGoals}
                            onChange={(goals) => setCampaignDetails({ ...campaignDetails, campaignGoals: goals })}
                            placeholder={t('step1.goalsPlaceholder')}
                            className="border-0 shadow-none bg-transparent"
                          />
                        </div>
                        <p className="text-xs text-gray-500">
                          {t('step1.goalsHelp')}
                        </p>
                      </div>

                      <div className="space-y-2 md:col-span-3">
                        <Label htmlFor="language" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                          <FileText className="h-3.5 w-3.5 text-gray-600" />
                          {t('step1.language')}
                        </Label>
                        <Select
                          value={campaignDetails.language}
                          onValueChange={(value) => setCampaignDetails({ ...campaignDetails, language: value })}
                        >
                          <SelectTrigger className="bg-white border-2 border-gray-200 hover:border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all h-10">
                            <SelectValue>
                              {(() => {
                                const lang = getLanguageByCode(campaignDetails.language) || getDefaultLanguage()
                                return `${lang.name}${lang.nativeName !== lang.name ? ` (${lang.nativeName})` : ''}`
                              })()}
                            </SelectValue>
                          </SelectTrigger>
                          <SelectContent className="max-h-[300px]">
                            {SUPPORTED_LANGUAGES.map((lang) => (
                              <SelectItem key={lang.code} value={lang.code}>
                                <div className="flex items-center justify-between w-full">
                                  <span>{lang.name}</span>
                                  {lang.nativeName !== lang.name && (
                                    <span className="text-gray-500 ml-2">{lang.nativeName}</span>
                                  )}
                                </div>
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <p className="text-xs text-gray-500">
                          {t('step1.languageHelp')}
                        </p>
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="startDate" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                          <CalendarDays className="h-3.5 w-3.5 text-gray-600" />
                          {t('step1.startDate')} <span className="text-red-500">*</span>
                        </Label>
                        <Popover>
                          <PopoverTrigger asChild>
                            <Button
                              id="startDate"
                              variant="outline"
                              className="w-full justify-start text-left font-normal bg-white border-2 border-gray-200 hover:border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all h-10"
                            >
                              <Calendar className="h-4 w-4 mr-2 text-gray-600" />
                              {campaignDetails.startDate ? (
                                new Date(campaignDetails.startDate + 'T00:00:00').toLocaleDateString(locale === 'es' ? 'es-ES' : 'en-US', {
                                  weekday: 'short',
                                  month: 'short',
                                  day: 'numeric',
                                  year: 'numeric'
                                })
                              ) : (
                                <span className="text-gray-400">{t('step1.selectStartDate')}</span>
                              )}
                            </Button>
                          </PopoverTrigger>
                          <PopoverContent className="w-auto p-0 bg-white border border-gray-200" align="start">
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
                              className="rounded-md border-0 bg-white"
                            />
                          </PopoverContent>
                        </Popover>
                      </div>

                      <div className="space-y-2">
                        <Label htmlFor="endDate" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                          <CalendarDays className="h-3.5 w-3.5 text-gray-600" />
                          {t('step1.endDate')} <span className="text-red-500">*</span>
                        </Label>
                        <Popover>
                          <PopoverTrigger asChild>
                            <Button
                              id="endDate"
                              variant="outline"
                              className="w-full justify-start text-left font-normal bg-white border-2 border-gray-200 hover:border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all h-10"
                            >
                              <Calendar className="h-4 w-4 mr-2 text-gray-600" />
                              {campaignDetails.endDate ? (
                                new Date(campaignDetails.endDate + 'T00:00:00').toLocaleDateString(locale === 'es' ? 'es-ES' : 'en-US', {
                                  weekday: 'short',
                                  month: 'short',
                                  day: 'numeric',
                                  year: 'numeric'
                                })
                              ) : (
                                <span className="text-gray-400">{t('step1.selectEndDate')}</span>
                              )}
                            </Button>
                          </PopoverTrigger>
                          <PopoverContent className="w-auto p-0 bg-white border border-gray-200" align="start">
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
                              className="rounded-md border-0 bg-white"
                            />
                          </PopoverContent>
                        </Popover>
                      </div>

                      <div className="space-y-2">
                        <Label className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                          <Repeat className="h-3.5 w-3.5 text-gray-600" />
                          {t('step1.postingFrequency')} <span className="text-red-500">*</span>
                        </Label>
                        <Select
                          value={campaignDetails.postingFrequency}
                          onValueChange={(value) => setCampaignDetails({ ...campaignDetails, postingFrequency: value })}
                        >
                          <SelectTrigger className="bg-white border-2 border-gray-200 hover:border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 h-10 transition-all">
                            <SelectValue placeholder={t('step1.selectFrequency')} />
                          </SelectTrigger>
                          <SelectContent>
                            {POSTING_FREQUENCY_OPTIONS.map((option) => (
                              <SelectItem key={option} value={option}>
                                {option}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                  </div>

                  {/* Target Platforms Section */}
                  <div className="bg-white rounded-xl p-5 shadow-sm border border-gray-200">
                    <div className="flex items-center gap-2 mb-4">
                      <div className="p-1.5 bg-gradient-to-br from-pink-50 to-pink-100 rounded-lg">
                        <Megaphone className="h-4 w-4 text-pink-600" />
                      </div>
                      <Label className="text-lg font-semibold text-palette-navy">
                        {t('step1.targetPlatforms')} <span className="text-red-500">*</span>
                      </Label>
                    </div>
                    {socialAccounts.length === 0 ? (
                      <div className="p-4 bg-gradient-to-br from-yellow-50 to-yellow-100 border-2 border-yellow-300 rounded-lg shadow-sm">
                        <p className="text-sm text-yellow-800 font-medium">
                          {t('step1.noAccounts')}{' '}
                          <Link 
                            href={`/workspace/${workspaceId}/socials`}
                            className="text-palette-gold hover:underline font-semibold"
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
                        contentFormats={contentGuidelinesData.contentFormats}
                        excludePlatforms={['tiktok', 'youtube']}
                        alwaysSelectable={true}
                      />
                    )}
                  </div>
                </div>
              )}

              {currentStep === 2 && (
                <div className="space-y-5">
                  <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 mb-4">
                    <p className="text-sm text-blue-800">
                      <strong>{t('step2.note')}</strong> {t('step2.noteText')}
                    </p>
                  </div>
                  <TargetAudienceForm
                    data={targetAudienceData}
                    onChange={setTargetAudienceData}
                    showFullForm={true}
                  />
                </div>
              )}

              {currentStep === 3 && (
                <div className="space-y-5">
                  <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 mb-4">
                    <p className="text-sm text-blue-800">
                      <strong>{t('step3.note')}</strong> {t('step3.noteText')}
                    </p>
                  </div>
                  <ContentGuidelinesForm
                    data={contentGuidelinesData}
                    onChange={setContentGuidelinesData}
                    showCampaignFields={true}
                  />
                </div>
              )}

              {/* Navigation Buttons */}
              <div className="flex justify-between gap-3 pt-4 border-t border-gray-200">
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
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => onOpenChange(false)}
                    disabled={isSubmitting}
                  >
                    {t('navigation.cancel')}
                  </Button>
                </div>
                <div className="flex gap-3">
                  {currentStep < totalSteps ? (
                    <Button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        handleNext(e)
                      }}
                      disabled={isSubmitting || (currentStep === 1 && !isStep1Valid) || (currentStep === 2 && !isStep2Valid)}
                      className="bg-palette-navy hover:bg-palette-navy/90 text-white"
                    >
                      {t('navigation.next')}
                      <ChevronRight className="h-4 w-4 ml-2" />
                    </Button>
                  ) : (
                    <Button
                      type="submit"
                      disabled={isSubmitting || !isFormValid}
                      className="bg-palette-navy hover:bg-palette-navy/90 text-white"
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

      <CampaignGenerationOverlay
        open={genOpen}
        totalPosts={genTotal}
        currentCount={genCount}
        message={tLoaders('generatingCampaignPlanMessage')}
      />
      
      {/* Brand DNA Modal */}
      <BrandDnaModal
        open={brandDnaModalOpen}
        onOpenChange={setBrandDnaModalOpen}
      />
    </>
  )
}
