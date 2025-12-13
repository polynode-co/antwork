"use client"

import React from 'react'
import { flushSync } from 'react-dom'
import { useAuth } from '@/components/auth/auth-context'
import Link from 'next/link'
import { toast } from 'sonner'
import { DatabaseService } from '@/services/database-service'
import { Campaign, BrandDNA } from '@/types/database'
import { FORM_CONSTANTS } from '@/components/forms/shared/form-constants'
import { collection, query, where, getDocs } from 'firebase/firestore'
import { db } from '@/lib/firebase'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { PlatformSelector, useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { Sparkles, CalendarDays, Target, FileText, Megaphone, Repeat, Calendar, AlertCircle } from 'lucide-react'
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

// Content Guidelines options (matching brand DNA page) - kept for reference but not used in this component

const POSTING_FREQUENCY_OPTIONS = [
  'Multiple times per day',
  'Once per day',
  '3-5 times per week',
  '2-3 times per week',
  'Once per week',
  'A few times per month',
  'Varies'
]

interface CreateCampaignModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  workspaceId: string
}

export function CreateCampaignModal({ open, onOpenChange, workspaceId }: CreateCampaignModalProps) {
  const { user } = useAuth()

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

  // Form state
  const [formData, setFormData] = React.useState({
    name: '',
    startDate: '',
    endDate: '',
    // Target Audience fields (matching TargetAudienceFormData)
    targetAudience: '',
    ageRange: [] as string[],
    gender: '',
    location: [] as string[],
    incomeLevel: '',
    businessType: '',
    platforms: [] as string[],
    painPoints: '',
    goals: '',
    influencers: '',
    interests: [] as string[],
    lifestyle: [] as string[],
    buyingMotivations: [] as string[],
    decisionStyles: [] as string[],
    brandPerceptions: [] as string[],
    // Content Guidelines fields (matching ContentGuidelinesFormData)
    contentTheme: [] as string[],
    doNotMention: '',
    toneOfVoice: [] as string[],
    campaignGoals: '',
    postStructure: [] as string[],
    contentFormats: [] as string[],
    contentLength: '',
    postingFrequency: '',
    includeHashtags: '',
    selectedPlatforms: [] as string[],
    optimizeByPlatform: false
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

  // Populate form data from Brand DNA by default
  React.useEffect(() => {
    if (!brandDna) return
    
    // Always populate target audience from Brand DNA
    if (brandDna.targetAudience) {
      const targetAudience = brandDna.targetAudience
      setFormData(prev => ({
        ...prev,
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
      }))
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
      
      // Convert contentPurpose array to a string for campaignGoals
      const campaignGoals = Array.isArray(contentGuidelines.contentPurpose)
        ? contentGuidelines.contentPurpose.join(', ')
        : contentGuidelines.contentPurpose || ''
      
      setFormData(prev => ({
        ...prev,
        contentTheme: themes,
        doNotMention: contentGuidelines.doNotMention || '',
        toneOfVoice,
        campaignGoals,
        postStructure: Array.isArray(contentGuidelines.postStructure) ? contentGuidelines.postStructure : [],
        contentFormats: Array.isArray(contentGuidelines.formats) ? contentGuidelines.formats : [],
        contentLength,
      }))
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
    
    if (excludedAccountIds.length > 0 && formData.selectedPlatforms.some(id => excludedAccountIds.includes(id))) {
      setFormData(prev => ({
        ...prev,
        selectedPlatforms: prev.selectedPlatforms.filter(id => !excludedAccountIds.includes(id))
      }))
    }
  }, [socialAccounts, open, formData.selectedPlatforms])

  // Helper function to get max date (30 days from today) - reused from compose page
  const getMaxDate = React.useCallback(() => {
    const maxDate = new Date()
    maxDate.setHours(0, 0, 0, 0)
    maxDate.setDate(maxDate.getDate() + 30)
    return maxDate
  }, [])

  // Calculate number of posts to be generated
  const postCount = React.useMemo(() => {
    if (!formData.startDate || !formData.endDate || !formData.postingFrequency) {
      return 0
    }
    return calculatePostCount(
      formData.startDate,
      formData.endDate,
      formData.postingFrequency
    )
  }, [formData.startDate, formData.endDate, formData.postingFrequency])

  // Validate if form is ready to submit
  const isFormValid = React.useMemo(() => {
    // Check that all Brand DNA sections are at 100%
    if (brandDnaCompletion.brandIdentity < 100 || 
        brandDnaCompletion.targetAudience < 100 || 
        brandDnaCompletion.contentGuidelines < 100) {
      return false
    }

    // Required fields: name, startDate, endDate, campaignGoals
    if (!formData.name?.trim() || !formData.startDate || !formData.endDate || !formData.campaignGoals?.trim()) {
      return false
    }

    // Validate date range
    try {
      const startDate = new Date(formData.startDate)
      const endDate = new Date(formData.endDate)
      if (startDate >= endDate) {
        return false
      }

      // Validate that dates are not more than 30 days from today (same as compose page schedule functionality)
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
    if (formData.selectedPlatforms.length === 0) {
      return false
    }

    return true
  }, [
    brandDnaCompletion.brandIdentity,
    brandDnaCompletion.targetAudience,
    brandDnaCompletion.contentGuidelines,
    formData.name, 
    formData.startDate, 
    formData.endDate,
    formData.campaignGoals,
    formData.selectedPlatforms,
    getMaxDate
  ])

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
      setFormData({
        name: '',
        startDate: '',
        endDate: '',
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
        contentTheme: [],
        doNotMention: '',
        toneOfVoice: [],
        campaignGoals: '',
        postStructure: [],
        contentFormats: [],
        contentLength: '',
        postingFrequency: '',
        includeHashtags: '',
        selectedPlatforms: [],
        optimizeByPlatform: false
      })
      setIsSubmitting(false)
      setGenOpen(false)
      setIsGeneratingPlan(false)
    }
  }, [open])

  const handleCreateCampaign = async (e?: React.FormEvent) => {
    if (e) {
      e.preventDefault()
    }
    
    if (!user?.uid) {
      toast.error('You must be logged in to create a campaign')
      return
    }

    // Validate that all Brand DNA sections are at 100%
    if (brandDnaCompletion.brandIdentity < 100 || 
        brandDnaCompletion.targetAudience < 100 || 
        brandDnaCompletion.contentGuidelines < 100) {
      const incomplete: string[] = []
      if (brandDnaCompletion.brandIdentity < 100) {
        incomplete.push(`Brand Identity (${brandDnaCompletion.brandIdentity}%)`)
      }
      if (brandDnaCompletion.targetAudience < 100) {
        incomplete.push(`Target Audience (${brandDnaCompletion.targetAudience}%)`)
      }
      if (brandDnaCompletion.contentGuidelines < 100) {
        incomplete.push(`Content Guidelines (${brandDnaCompletion.contentGuidelines}%)`)
      }
      toast.error(`Please complete all Brand DNA sections before creating a campaign. Incomplete: ${incomplete.join(', ')}`)
      return
    }

    // Validate all required fields
    if (!formData.name?.trim() || !formData.startDate || !formData.endDate || !formData.campaignGoals?.trim()) {
      toast.error('Please fill in all required fields')
      return
    }
    
    if (formData.selectedPlatforms.length === 0) {
      toast.error('Please select at least one social media account')
      return
    }

    // Show loading modal IMMEDIATELY before any async operations
    flushSync(() => {
      setGenOpen(true)
      setIsGeneratingPlan(true)
      setIsSubmitting(true)
    })

    try {
      if (!formData.startDate || !formData.endDate) {
        toast.error('Please select start and end dates')
        setIsSubmitting(false)
        setGenOpen(false)
        setIsGeneratingPlan(false)
        return
      }
      
      const startDate = new Date(formData.startDate)
      const endDate = new Date(formData.endDate)
      
      if (startDate >= endDate) {
        toast.error('End date must be after start date')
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
        toast.error('Campaign start date cannot be more than 30 days from today')
        setIsSubmitting(false)
        setGenOpen(false)
        setIsGeneratingPlan(false)
        return
      }
      
      if (endDateOnly > maxDate) {
        toast.error('Campaign end date cannot be more than 30 days from today')
        setIsSubmitting(false)
        setGenOpen(false)
        setIsGeneratingPlan(false)
        return
      }

      const settings: Record<string, unknown> = {}
      
      if (formData.targetAudience && formData.targetAudience.trim()) {
        settings.targetAudience = formData.targetAudience.trim()
      }
      
      // Save demographics fields
      if (formData.ageRange && formData.ageRange.length > 0) {
        settings.ageRange = formData.ageRange
      }
      if (formData.gender) {
        settings.gender = formData.gender
      }
      if (formData.location && formData.location.length > 0) {
        settings.location = formData.location
      }
      if (formData.incomeLevel) {
        settings.incomeLevel = formData.incomeLevel
      }
      if (formData.businessType) {
        settings.businessType = formData.businessType
      }
      
      if (formData.contentTheme && formData.contentTheme.length > 0) {
        settings.contentTheme = formData.contentTheme.join(', ')
      }
      
      // Save all Content Guidelines fields
      if (formData.doNotMention && formData.doNotMention.trim()) {
        settings.doNotMention = formData.doNotMention.trim()
      }
      
      if (formData.toneOfVoice && formData.toneOfVoice.length > 0) {
        settings.toneOfVoice = formData.toneOfVoice
      }
      
      if (formData.campaignGoals && formData.campaignGoals.trim()) {
        settings.campaignGoals = formData.campaignGoals.trim()
        // Also set contentPurpose for backward compatibility
        settings.contentPurpose = formData.campaignGoals.trim()
      }
      
      if (formData.postStructure && formData.postStructure.length > 0) {
        settings.postStructure = formData.postStructure
      }
      
      if (formData.contentFormats && formData.contentFormats.length > 0) {
        settings.contentFormats = formData.contentFormats
      }
      
      if (formData.contentLength && formData.contentLength.trim()) {
        settings.contentLength = formData.contentLength.trim()
      }
      
      if (formData.postingFrequency && formData.postingFrequency.trim()) {
        settings.postingFrequency = formData.postingFrequency.trim()
      }

      // Use postingFrequency from Content Guidelines if available, otherwise default to 'weekly'
      const postFrequency = formData.postingFrequency 
        ? (formData.postingFrequency.toLowerCase().includes('daily') ? 'daily' :
           formData.postingFrequency.toLowerCase().includes('weekly') ? 'weekly' :
           formData.postingFrequency.toLowerCase().includes('bi-weekly') ? 'bi-weekly' :
           formData.postingFrequency.toLowerCase().includes('monthly') ? 'monthly' :
           'weekly') as Campaign['postFrequency']
        : 'weekly' as Campaign['postFrequency']

      // Convert selected account IDs to platform names (before campaign creation)
      const selectedAccounts = socialAccounts.filter(account => 
        formData.selectedPlatforms.includes(account.id)
      )
      const platforms = Array.from(new Set(selectedAccounts.map(account => account.platform))) as Array<'x' | 'linkedin' | 'facebook' | 'threads'>
      
      if (platforms.length === 0) {
        toast.error('No valid platforms selected')
        setIsSubmitting(false)
        setGenOpen(false)
        setIsGeneratingPlan(false)
        return
      }

      // Include platforms in initial campaign creation
      const campaignSettings = {
        ...settings,
        platforms: platforms,
        optimizeByPlatform: formData.optimizeByPlatform || false,
      } as Campaign['settings']

      const campaignId = await DatabaseService.createCampaign(user.uid, {
        name: formData.name,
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
        toast.error(error instanceof Error ? error.message : 'Failed to generate plan. You can generate it manually from the plan page.')
        // Still redirect to plan page so user can generate manually
        onOpenChange(false)
        window.location.href = `/workspace/${workspaceId}/campaigns/${campaignId}/plan`
      }
      
    } catch (error) {
      console.error('Error creating campaign:', error)
      toast.error('Failed to create campaign. Please try again.')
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
            <DialogTitle>Create New Campaign</DialogTitle>
            <DialogDescription>
              Create a new campaign to organize your social media posts.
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
                    Complete your Brand DNA to create campaigns
                  </p>
                  <div className="space-y-1 text-xs text-yellow-700">
                    {brandDnaCompletion.brandIdentity < 100 && (
                      <p>• Brand Identity: {brandDnaCompletion.brandIdentity}% complete</p>
                    )}
                    {brandDnaCompletion.targetAudience < 100 && (
                      <p>• Target Audience: {brandDnaCompletion.targetAudience}% complete</p>
                    )}
                    {brandDnaCompletion.contentGuidelines < 100 && (
                      <p>• Content Guidelines: {brandDnaCompletion.contentGuidelines}% complete</p>
                    )}
                  </div>
                  <button 
                    onClick={() => {
                      setBrandDnaModalOpen(true)
                      onOpenChange(false)
                    }}
                    className="text-sm text-yellow-800 hover:text-yellow-900 underline font-semibold mt-2 inline-block"
                  >
                    Complete Brand DNA →
                  </button>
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
                  {isGeneratingPlan ? "Generating campaign plan..." : "Loading..."}
                </p>
              </div>
            </div>
          ) : (
            <form className="space-y-5" onSubmit={handleCreateCampaign}>
              {/* Campaign Details Section */}
              <div className="bg-white rounded-xl p-5 shadow-sm">
                <div className="flex items-center justify-between mb-5">
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 bg-gradient-to-br from-blue-50 to-blue-100 rounded-lg">
                      <Sparkles className="h-4 w-4 text-blue-600" />
                    </div>
                    <h2 className="text-lg font-semibold text-palette-navy">Campaign Details</h2>
                  </div>
                  {postCount > 0 && formData.startDate && formData.endDate && formData.postingFrequency && (
                    <div className="flex items-center gap-2 px-3 py-2 bg-blue-50 border border-blue-200 rounded-lg">
                      <div className="flex items-center gap-2">
                        <div className="w-2 h-2 bg-blue-500 rounded-full"></div>
                        <p className="text-sm text-blue-700 font-medium">
                          {postCount} {postCount === 1 ? 'post' : 'posts'} will be generated
                        </p>
                      </div>
                    </div>
                  )}
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="space-y-2 md:col-span-3">
                    <Label htmlFor="name" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                      <FileText className="h-3.5 w-3.5 text-gray-600" />
                      Campaign Name <span className="text-red-500">*</span>
                    </Label>
                    <Input
                      id="name"
                      placeholder="Enter campaign name"
                      value={formData.name}
                      onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                      maxLength={FORM_CONSTANTS.MAX_LENGTHS.CAMPAIGN_NAME}
                      required
                      className="bg-white border-2 border-gray-200 hover:border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 placeholder:text-gray-400 transition-all h-10"
                    />
                    <p className="text-xs text-gray-500">
                      {formData.name.length}/{FORM_CONSTANTS.MAX_LENGTHS.CAMPAIGN_NAME} characters
                    </p>
                  </div>

                  <div className="space-y-2 md:col-span-3">
                    <Label htmlFor="campaignGoals" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                      <Target className="h-3.5 w-3.5 text-gray-600" />
                      Describe campaign goals <span className="text-red-500">*</span>
                    </Label>
                    <Textarea
                      id="campaignGoals"
                      placeholder="Describe your campaign goals in detail..."
                      value={formData.campaignGoals}
                      onChange={(e) => setFormData({ ...formData, campaignGoals: e.target.value })}
                      className="bg-white border-2 border-gray-200 hover:border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 placeholder:text-gray-400 transition-all min-h-[100px] resize-y"
                      required
                    />
                    <p className="text-xs text-gray-500">
                      The more specific you are, the better the AI will generate the posts for that objective.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="startDate" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                      <CalendarDays className="h-3.5 w-3.5 text-gray-600" />
                      Start Date <span className="text-red-500">*</span>
                    </Label>
                    <Popover>
                      <PopoverTrigger asChild>
                        <Button
                          id="startDate"
                          variant="outline"
                          className="w-full justify-start text-left font-normal bg-white border-2 border-gray-200 hover:border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all h-10"
                        >
                          <Calendar className="h-4 w-4 mr-2 text-gray-600" />
                          {formData.startDate ? (
                            new Date(formData.startDate + 'T00:00:00').toLocaleDateString('en-US', {
                              weekday: 'short',
                              month: 'short',
                              day: 'numeric',
                              year: 'numeric'
                            })
                          ) : (
                            <span className="text-gray-400">Select start date</span>
                          )}
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-auto p-0 bg-white border border-gray-200" align="start">
                        <CalendarComponent
                          mode="single"
                          selected={formData.startDate ? new Date(formData.startDate + 'T00:00:00') : undefined}
                          onSelect={(date) => {
                            if (date) {
                              const year = date.getFullYear()
                              const month = String(date.getMonth() + 1).padStart(2, '0')
                              const day = String(date.getDate()).padStart(2, '0')
                              const dateStr = `${year}-${month}-${day}`
                              setFormData({ ...formData, startDate: dateStr })
                            }
                          }}
                          disabled={(date) => {
                            const today = new Date()
                            today.setHours(0, 0, 0, 0)
                            const compareDate = new Date(date)
                            compareDate.setHours(0, 0, 0, 0)
                            // Maximum 30 days from today (same as compose page schedule functionality)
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
                      End Date <span className="text-red-500">*</span>
                    </Label>
                    <Popover>
                      <PopoverTrigger asChild>
                        <Button
                          id="endDate"
                          variant="outline"
                          className="w-full justify-start text-left font-normal bg-white border-2 border-gray-200 hover:border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all h-10"
                        >
                          <Calendar className="h-4 w-4 mr-2 text-gray-600" />
                          {formData.endDate ? (
                            new Date(formData.endDate + 'T00:00:00').toLocaleDateString('en-US', {
                              weekday: 'short',
                              month: 'short',
                              day: 'numeric',
                              year: 'numeric'
                            })
                          ) : (
                            <span className="text-gray-400">Select end date</span>
                          )}
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-auto p-0 bg-white border border-gray-200" align="start">
                        <CalendarComponent
                          mode="single"
                          selected={formData.endDate ? new Date(formData.endDate + 'T00:00:00') : undefined}
                          onSelect={(date) => {
                            if (date) {
                              const year = date.getFullYear()
                              const month = String(date.getMonth() + 1).padStart(2, '0')
                              const day = String(date.getDate()).padStart(2, '0')
                              const dateStr = `${year}-${month}-${day}`
                              setFormData({ ...formData, endDate: dateStr })
                            }
                          }}
                          disabled={(date) => {
                            const today = new Date()
                            today.setHours(0, 0, 0, 0)
                            const compareDate = new Date(date)
                            compareDate.setHours(0, 0, 0, 0)
                            // Maximum 30 days from today (same as compose page schedule functionality)
                            const maxDate = getMaxDate()
                            if (compareDate < today || compareDate > maxDate) return true
                            if (formData.startDate) {
                              const startDate = new Date(formData.startDate + 'T00:00:00')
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
                      Posting Frequency <span className="text-red-500">*</span>
                    </Label>
                    <Select
                      value={formData.postingFrequency}
                      onValueChange={(value) => setFormData({ ...formData, postingFrequency: value })}
                    >
                      <SelectTrigger className="bg-white border-2 border-gray-200 hover:border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 h-10 transition-all">
                        <SelectValue placeholder="Select..." />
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
              <div className="bg-white rounded-xl p-5 shadow-sm">
                <div className="flex items-center gap-2 mb-4">
                  <div className="p-1.5 bg-gradient-to-br from-pink-50 to-pink-100 rounded-lg">
                    <Megaphone className="h-4 w-4 text-pink-600" />
                  </div>
                  <Label className="text-lg font-semibold text-palette-navy">
                    Target Platforms <span className="text-red-500">*</span>
                  </Label>
                </div>
                {socialAccounts.length === 0 ? (
                  <div className="p-4 bg-gradient-to-br from-yellow-50 to-yellow-100 border-2 border-yellow-300 rounded-lg shadow-sm">
                    <p className="text-sm text-yellow-800 font-medium">
                      No social media accounts connected.{' '}
                      <Link 
                        href={`/workspace/${workspaceId}/socials`}
                        className="text-palette-gold hover:underline font-semibold"
                      >
                        Please connect accounts in your workspace settings first.
                      </Link>
                    </p>
                  </div>
                ) : (
                  <PlatformSelector
                    selectedPlatforms={formData.selectedPlatforms}
                    onSelectedPlatformsChange={(accountIds) => setFormData({ ...formData, selectedPlatforms: accountIds })}
                    mode="detailed"
                    size="sm"
                    contentFormats={formData.contentFormats}
                    excludePlatforms={['tiktok', 'youtube']}
                    alwaysSelectable={true}
                  />
                )}
              </div>

              {/* Submit Button */}
              <div className="flex justify-end gap-3 pt-4">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => onOpenChange(false)}
                  disabled={isSubmitting}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={isSubmitting || !isFormValid}
                  className="bg-palette-navy hover:bg-palette-navy/90 text-white"
                >
                  {isSubmitting ? (
                    <>
                      <Sparkles className="h-4 w-4 mr-2 animate-spin" />
                      Creating...
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4 mr-2" />
                      Create Campaign Plan
                    </>
                  )}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <CampaignGenerationOverlay
        open={genOpen}
        totalPosts={genTotal}
        currentCount={genCount}
        message="Generating campaign plan..."
      />
      
      {/* Brand DNA Modal */}
      <BrandDnaModal
        open={brandDnaModalOpen}
        onOpenChange={setBrandDnaModalOpen}
      />
    </>
  )
}
