"use client"

import React from 'react'
import { flushSync } from 'react-dom'
import { useAuth } from '@/components/auth/auth-context'
import { useRouter, useParams } from 'next/navigation'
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
import { Sparkles, ArrowLeft, CalendarDays, Target, FileText, Megaphone, Layout, Type, Repeat, UserCircle, MessageSquare } from 'lucide-react'
import { FixedActionButton } from '@/components/ui/fixed-action-button'
import { CampaignGenerationOverlay } from '@/components/ui/campaign-generation-overlay'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { calculateBrandDnaCompletion } from '@/lib/brand-dna-completion'
import { Badge } from '@/components/ui/badge'
import { X } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'

// Multi-select chip component (matching brand DNA page)
interface MultiSelectChipsProps {
  options: string[]
  selected: string[]
  onChange: (selected: string[]) => void
  colorClass?: string
  bypassLimitOptions?: string[]
  disabledOptions?: string[]
  size?: 'sm' | 'md' | 'lg'
}

function MultiSelectChips({ options, selected, onChange, colorClass = 'bg-palette-navy', bypassLimitOptions = [], disabledOptions = [], size = 'md' }: MultiSelectChipsProps) {
  const MAX_SELECTIONS = 5
  
  const toggleOption = (option: string) => {
    if (disabledOptions.includes(option)) return
    
    if (selected.includes(option)) {
      onChange(selected.filter(item => item !== option))
    } else {
      const canBypassLimit = bypassLimitOptions.includes(option)
      if (selected.length < MAX_SELECTIONS || canBypassLimit) {
        onChange([...selected, option])
      }
    }
  }

  const allItems = Array.from(new Set([...options, ...selected]))

  // Size classes
  const sizeClasses = {
    sm: 'px-2.5 py-1 text-xs',
    md: 'px-3 py-1.5 text-sm',
    lg: 'px-4 py-2 text-base'
  }

  const iconSizes = {
    sm: 'h-3 w-3',
    md: 'h-3.5 w-3.5',
    lg: 'h-4 w-4'
  }

  return (
    <TooltipProvider delayDuration={200}>
      <div className="flex flex-wrap gap-2.5">
        {allItems.map((item) => {
          const isSelected = selected.includes(item)
          const isDisabled = disabledOptions.includes(item)
          return (
            <Tooltip key={item}>
              <TooltipTrigger asChild>
                <Badge
                  variant="outline"
                  className={`transition-all duration-200 border ${
                    isDisabled
                      ? 'bg-gray-100 border-gray-200 text-gray-400 cursor-not-allowed opacity-60'
                      : isSelected 
                        ? `${colorClass} text-white hover:brightness-110 border-transparent shadow-sm cursor-pointer hover:scale-105 active:scale-95` 
                        : 'bg-white border-gray-300 text-palette-navy hover:border-gray-400 hover:bg-gray-50/80 hover:shadow-sm cursor-pointer hover:scale-105 active:scale-95'
                  } ${sizeClasses[size]} font-medium`}
                  onClick={() => toggleOption(item)}
                >
                  {item}
                  {isSelected && !isDisabled && <X className={`ml-1.5 ${iconSizes[size]} inline-flex items-center`} />}
                </Badge>
              </TooltipTrigger>
              {isDisabled && (
                <TooltipContent className="bg-gray-800 text-white" side="top">
                  <p>Coming soon</p>
                </TooltipContent>
              )}
            </Tooltip>
          )
        })}
      </div>
    </TooltipProvider>
  )
}

// Content Guidelines options (matching brand DNA page)
const CONTENT_PURPOSE_OPTIONS = [
  'Educate', 'Inspire', 'Entertain', 'Sell', 'Build community', 'Build brand awareness',
  'Generate leads', 'Showcase products',
]

const POST_STRUCTURE_OPTIONS = [
  'Hook → Value → CTA',
  'Story → Lesson → Invite',
  'Problem → Solution → Benefit',
  'Question → Insight → Call to Action',
  'Fact → Explanation → Takeaway',
  'Tip → Why it Works → CTA',
  'Quote → Reflection → Engagement',
  'Hook → Story → CTA',
  'Problem → Agitation → Solution (PAS)',
  'Before → After → Bridge (BAB)'
]

const CONTENT_FORMAT_OPTIONS = [
  'Text',
  'Image',
  'Video',
  'Carousel'
]

const DISABLED_CONTENT_FORMATS = ['Image', 'Video', 'Carousel']

const CONTENT_LENGTH_OPTIONS = [
  'All lengths',
  'Very Short (1-2 sentences)',
  'Short (2-3 sentences)',
  'Medium (1-2 paragraphs)',
  'Long (3+ paragraphs)',
  'Varies by platform'
]

const POSTING_FREQUENCY_OPTIONS = [
  'Multiple times per day',
  'Once per day',
  '3-5 times per week',
  '2-3 times per week',
  'Once per week',
  'A few times per month',
  'Varies'
]

// Demographics Options
const AGE_RANGE_OPTIONS = [
  'All ages', '18-24', '25-34', '35-44', '45-54', '55-64', '65+'
]

const LOCATION_OPTIONS = [
  'Global', 'Urban', 'Suburban', 'Rural', 'North America', 'Europe', 'Asia', 'Latin America', 'Africa', 'Oceania'
]

const TONE_OPTIONS = [
  'Professional', 'Casual', 'Friendly', 'Authoritative', 'Conversational',
  'Playful', 'Inspirational', 'Educational', 'Empathetic', 'Bold'
]

// Content theme options (matching brand DNA page)
const CONTENT_THEME_OPTIONS = [
  'Product Education', 'Industry Insights', 'Customer Stories', 'Behind-the-scenes',
  'Tips & How-tos', 'Company News', 'Case Studies', 'Trends & Analysis'
]

export default function CreateCampaignPage() {
  const params = useParams()
  const workspaceId = params.workspaceId as string
  const { user } = useAuth()
  const router = useRouter()

  // Brand profile state
  const [, setIsProfileComplete] = React.useState<boolean>(false)
  const [, setProfileCompletion] = React.useState<number>(0)
  const [isLoadingBrandDna, setIsLoadingBrandDna] = React.useState(true)

  // Form state
  const [formData, setFormData] = React.useState({
    name: '',
    startDate: '',
    endDate: '',
    targetAudience: '',
    // Demographics fields
    ageRange: [] as string[],
    gender: '',
    location: [] as string[],
    incomeLevel: '',
    businessType: '',
    contentTheme: [] as string[], // Changed to array for chips
    // Content Guidelines fields
    keyMessages: '',
    doNotMention: '',
    toneOfVoice: [] as string[],
    contentPurpose: '',
    postStructure: [] as string[],
    contentFormats: [] as string[],
    contentLength: [] as string[],
    postingFrequency: '',
    includeHashtags: '',
    selectedPlatforms: [] as string[] // Account IDs
  })
  
  // Input states for custom chip creation
  const [contentThemeInput, setContentThemeInput] = React.useState('')
  const [toneOfVoiceInput, setToneOfVoiceInput] = React.useState('')
  const [locationInput, setLocationInput] = React.useState('')
  const [postStructureInput, setPostStructureInput] = React.useState('')
  const [contentPurposeInput, setContentPurposeInput] = React.useState('')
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
          const complete = completion === 100
          
          setIsProfileComplete(complete)
          setProfileCompletion(completion)
          
          // Prefill form with brand DNA data
          const targetAudience = loadedBrandDna.targetAudience
          const contentGuidelines = loadedBrandDna.contentGuidelines || {}
          
          // Prefill target audience with just the main description from Brand DNA
          if (targetAudience?.targetAudience?.trim()) {
            setFormData(prev => ({ ...prev, targetAudience: targetAudience.targetAudience!.trim() }))
          }
          
          // Prefill demographics fields
          if (targetAudience?.ageRange && Array.isArray(targetAudience.ageRange)) {
            setFormData(prev => ({ ...prev, ageRange: targetAudience.ageRange! }))
          }
          if (targetAudience?.gender) {
            setFormData(prev => ({ ...prev, gender: targetAudience.gender! }))
          }
          if (targetAudience?.location && Array.isArray(targetAudience.location)) {
            setFormData(prev => ({ ...prev, location: targetAudience.location! }))
          }
          if (targetAudience?.incomeLevel) {
            setFormData(prev => ({ ...prev, incomeLevel: targetAudience.incomeLevel! }))
          }
          if (targetAudience?.businessType) {
            setFormData(prev => ({ ...prev, businessType: targetAudience.businessType! }))
          }
          
          // Prefill all Content Guidelines fields
          if (contentGuidelines.contentThemes) {
            const themes = Array.isArray(contentGuidelines.contentThemes)
              ? contentGuidelines.contentThemes
              : typeof contentGuidelines.contentThemes === 'string'
              ? contentGuidelines.contentThemes.split(',').map(t => t.trim()).filter(t => t)
              : []
            if (themes.length > 0) {
              setFormData(prev => ({ ...prev, contentTheme: themes }))
            }
          }
          
          if (contentGuidelines.keyMessages) {
            setFormData(prev => ({ ...prev, keyMessages: contentGuidelines.keyMessages! }))
          }
          
          if (contentGuidelines.doNotMention) {
            setFormData(prev => ({ ...prev, doNotMention: contentGuidelines.doNotMention! }))
          }
          
          if (contentGuidelines.toneOfVoice) {
            const toneOfVoice: string[] = Array.isArray(contentGuidelines.toneOfVoice) 
              ? contentGuidelines.toneOfVoice 
              : typeof contentGuidelines.toneOfVoice === 'string'
              ? (contentGuidelines.toneOfVoice as string).split(',').map((t: string) => t.trim()).filter((t: string) => t)
              : []
            if (toneOfVoice.length > 0) {
              setFormData(prev => ({ ...prev, toneOfVoice }))
            }
          }
          
          if (contentGuidelines.contentPurpose) {
            const purpose = Array.isArray(contentGuidelines.contentPurpose) 
              ? contentGuidelines.contentPurpose[0] 
              : contentGuidelines.contentPurpose
            if (purpose) {
              setFormData(prev => ({ ...prev, contentPurpose: purpose }))
            }
          }
          
          if (contentGuidelines.postStructure && Array.isArray(contentGuidelines.postStructure)) {
            setFormData(prev => ({ ...prev, postStructure: contentGuidelines.postStructure! }))
          }
          
          if (contentGuidelines.formats && Array.isArray(contentGuidelines.formats)) {
            setFormData(prev => ({ ...prev, contentFormats: contentGuidelines.formats! }))
          }
          
          if (contentGuidelines.length) {
            // Convert single length to array if it's a string
            const lengthValue = contentGuidelines.length
            const lengthArray = Array.isArray(lengthValue) ? lengthValue : [lengthValue].filter(Boolean)
            setFormData(prev => ({ ...prev, contentLength: lengthArray }))
          }
          
          if (contentGuidelines.postingFrequency) {
            setFormData(prev => ({ ...prev, postingFrequency: contentGuidelines.postingFrequency! }))
          }
          
          if (contentGuidelines.includeHashtags) {
            setFormData(prev => ({ ...prev, includeHashtags: contentGuidelines.includeHashtags! }))
          }
          
        } else {
          setIsProfileComplete(false)
          setProfileCompletion(0)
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

  // Get available social accounts
  const { socialAccounts } = useSocialAccounts()
  
  // Chip handlers for custom input
  const MAX_CHIP_SELECTIONS = 5
  
  const handleAddChip = (
    input: string,
    setInput: (value: string) => void,
    selected: string[],
    setSelected: (value: string[]) => void
  ) => {
    if (input.trim() && !selected.includes(input.trim()) && selected.length < MAX_CHIP_SELECTIONS) {
      setSelected([...selected, input.trim()])
      setInput('')
    }
  }
  
  const handleChipKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    input: string,
    setInput: (value: string) => void,
    selected: string[],
    setSelected: (value: string[]) => void
  ) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      handleAddChip(input, setInput, selected, setSelected)
    }
  }

  // Validate if form is ready to submit
  const isFormValid = React.useMemo(() => {
    // Required fields: name, startDate, endDate, targetAudience
    if (!formData.name?.trim() || !formData.startDate || !formData.endDate || !formData.targetAudience?.trim()) {
      return false
    }

    // Validate date range
    try {
      const startDate = new Date(formData.startDate)
      const endDate = new Date(formData.endDate)
      if (startDate >= endDate) {
        return false
      }
    } catch {
      return false
    }

    // Required Content Guidelines fields
    if (!formData.contentPurpose || 
        formData.toneOfVoice.length === 0 || 
        formData.postStructure.length === 0 || 
        formData.contentLength.length === 0 || 
        !formData.postingFrequency?.trim() || 
        !formData.includeHashtags?.trim() || 
        formData.contentTheme.length === 0 || 
        formData.contentFormats.length === 0) {
      return false
    }

    // At least one platform must be selected (AI is always enabled)
    if (formData.selectedPlatforms.length === 0) {
      return false
    }

    return true
  }, [
    formData.name, 
    formData.startDate, 
    formData.endDate, 
    formData.targetAudience,
    formData.contentPurpose,
    formData.toneOfVoice,
    formData.postStructure,
    formData.contentLength,
    formData.postingFrequency,
    formData.includeHashtags,
    formData.contentTheme,
    formData.contentFormats,
    formData.selectedPlatforms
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

  const handleCreateCampaign = async (e?: React.FormEvent) => {
    if (e) {
      e.preventDefault()
    }
    
    if (!user?.uid) {
      toast.error('You must be logged in to create a campaign')
      return
    }

    // Validate all required fields
    if (!formData.name?.trim() || !formData.startDate || !formData.endDate || !formData.targetAudience?.trim()) {
      toast.error('Please fill in all required fields')
      return
    }

    // Validate Content Guidelines required fields
    if (!formData.contentPurpose || 
        formData.toneOfVoice.length === 0 || 
        formData.postStructure.length === 0 || 
        formData.contentLength.length === 0 || 
        !formData.postingFrequency?.trim() || 
        !formData.includeHashtags?.trim() || 
        formData.contentTheme.length === 0 || 
        formData.contentFormats.length === 0) {
      toast.error('Please fill in all required Content Guidelines fields')
      return
    }
    
    if (formData.selectedPlatforms.length === 0) {
      toast.error('Please select at least one social media account')
      return
    }

    // Show loading modal IMMEDIATELY before any async operations
    // Use flushSync to force React to render synchronously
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
      if (formData.keyMessages && formData.keyMessages.trim()) {
        settings.keyMessages = formData.keyMessages.trim()
      }
      
      if (formData.doNotMention && formData.doNotMention.trim()) {
        settings.doNotMention = formData.doNotMention.trim()
      }
      
      if (formData.toneOfVoice && formData.toneOfVoice.length > 0) {
        settings.toneOfVoice = formData.toneOfVoice
      }
      
      if (formData.contentPurpose) {
        settings.contentPurpose = formData.contentPurpose
      }
      
      if (formData.postStructure && formData.postStructure.length > 0) {
        settings.postStructure = formData.postStructure
      }
      
      if (formData.contentFormats && formData.contentFormats.length > 0) {
        settings.contentFormats = formData.contentFormats
      }
      
      if (formData.contentLength && formData.contentLength.length > 0) {
        settings.contentLength = formData.contentLength
      }
      
      if (formData.postingFrequency && formData.postingFrequency.trim()) {
        settings.postingFrequency = formData.postingFrequency.trim()
      }
      
      if (formData.includeHashtags && formData.includeHashtags.trim()) {
        settings.includeHashtags = formData.includeHashtags.trim()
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
      
      // Start plan generation immediately after campaign creation (don't wait for other updates)
      // This makes the POST request appear instant
      const planGenerationPromise = fetch(`/api/campaigns/${campaignId}/plan`, {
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

      // Wait for plan generation (this is what the user is waiting for)
      try {
        const planResponse = await planGenerationPromise

        if (!planResponse.ok) {
          const errorData = await planResponse.json().catch(() => ({ error: 'Unknown error' }))
          throw new Error(errorData.error || 'Failed to generate plan')
        }

        // Don't refresh data here - let the plan page handle it to avoid re-renders
        // Keep loading state true and navigate immediately
        // Use window.location for immediate navigation that doesn't cause re-renders
        window.location.href = `/workspace/${workspaceId}/campaigns/${campaignId}/plan`
      } catch (error) {
        console.error('Error generating plan:', error)
        toast.error(error instanceof Error ? error.message : 'Failed to generate plan. You can generate it manually from the plan page.')
        // Still redirect to plan page so user can generate manually
        // Keep loading state true and navigate immediately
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

  if (isLoadingBrandDna || isGeneratingPlan) {
    return (
      <div className="min-h-screen bg-palette-cream flex items-center justify-center">
        <BrandedLoading message={isGeneratingPlan ? "Generating campaign plan..." : "Loading..."} />
      </div>
    )
  }

  return (
    <>
      <div className="flex-1 overflow-auto p-6 bg-sidebar">
        <div className="max-w-7xl mx-auto space-y-8 pr-24">
          {/* Header */}
          <div className="mb-6">
            <Button
              variant="ghost"
              onClick={() => router.push(`/workspace/${workspaceId}/campaigns`)}
              className="mb-4 text-palette-navy hover:bg-black/5"
            >
              <ArrowLeft className="w-4 h-4 mr-2" />
              Back to Campaigns
            </Button>
            <h1 className="text-3xl font-bold text-palette-navy">Create New Campaign</h1>
            <p className="text-palette-navy/70 mt-2">
              Create a new campaign to organize your social media posts.
            </p>
          </div>

          {/* Form */}
          <form className="space-y-8">
            {/* Campaign Details Section */}
            <div className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                <div className="space-y-2.5">
                  <Label htmlFor="name" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                    <FileText className="h-4 w-4 text-black" />
                    Campaign Name <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    id="name"
                    placeholder="Enter campaign name"
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    maxLength={FORM_CONSTANTS.MAX_LENGTHS.CAMPAIGN_NAME}
                    required
                    className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-gray-400 focus:ring-2 focus:ring-gray-400/20 placeholder:text-gray-400 transition-all shadow-sm"
                  />
                  <p className="text-xs text-gray-500">
                    {formData.name.length}/{FORM_CONSTANTS.MAX_LENGTHS.CAMPAIGN_NAME} characters
                  </p>
                </div>

                <div className="space-y-2.5">
                  <Label htmlFor="startDate" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                    <CalendarDays className="h-4 w-4 text-black" />
                    Start Date <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    id="startDate"
                    type="date"
                    value={formData.startDate}
                    onChange={(e) => setFormData({ ...formData, startDate: e.target.value })}
                    className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-gray-400 focus:ring-2 focus:ring-gray-400/20 shadow-sm transition-all"
                    required
                  />
                </div>

                <div className="space-y-2.5">
                  <Label htmlFor="endDate" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                    <CalendarDays className="h-4 w-4 text-black" />
                    End Date <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    id="endDate"
                    type="date"
                    value={formData.endDate}
                    onChange={(e) => setFormData({ ...formData, endDate: e.target.value })}
                    className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-gray-400 focus:ring-2 focus:ring-gray-400/20 shadow-sm transition-all"
                    required
                  />
                </div>

                <div className="space-y-2.5">
                  <Label className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                    <Target className="h-4 w-4 text-black" />
                    Primary Purpose for this campaign <span className="text-red-500">*</span>
                  </Label>
                  <Select
                    value={formData.contentPurpose}
                    onValueChange={(value) => setFormData({ ...formData, contentPurpose: value })}
                  >
                    <SelectTrigger className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-gray-400 focus:ring-2 focus:ring-gray-400/20 shadow-sm transition-all hover:bg-white/60 hover:text-inherit">
                      <SelectValue placeholder="Select primary purpose..." />
                    </SelectTrigger>
                    <SelectContent>
                      {CONTENT_PURPOSE_OPTIONS.map((option) => (
                        <SelectItem key={option} value={option} className="hover:bg-white focus:bg-white">
                          {option}
                        </SelectItem>
                      ))}
                      {/* Show custom value if it's not in the options */}
                      {formData.contentPurpose && !CONTENT_PURPOSE_OPTIONS.includes(formData.contentPurpose) && (
                        <SelectItem key={formData.contentPurpose} value={formData.contentPurpose} className="hover:bg-white focus:bg-white">
                          {formData.contentPurpose}
                        </SelectItem>
                      )}
                    </SelectContent>
                  </Select>
                  <Input
                    value={contentPurposeInput}
                    onChange={(e) => setContentPurposeInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        if (contentPurposeInput.trim()) {
                          setFormData({ ...formData, contentPurpose: contentPurposeInput.trim() })
                          setContentPurposeInput('')
                        }
                      }
                    }}
                    placeholder="Type and press Enter to add custom purpose..."
                    className="bg-transparent border-0 hover:border-0 focus:border-0 focus:ring-0 placeholder:text-gray-400 text-sm transition-all shadow-none"
                  />
                </div>

                <div className="space-y-2">
                  <Label className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                    <Repeat className="h-4 w-4 text-black" />
                    Posting Frequency for this campaign <span className="text-red-500">*</span>
                  </Label>
                  <Select
                    value={formData.postingFrequency}
                    onValueChange={(value) => setFormData({ ...formData, postingFrequency: value })}
                  >
                    <SelectTrigger className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-gray-400 focus:ring-2 focus:ring-gray-400/20 shadow-sm transition-all hover:bg-white/60 hover:text-inherit">
                      <SelectValue placeholder="Select posting frequency..." />
                    </SelectTrigger>
                    <SelectContent>
                      {POSTING_FREQUENCY_OPTIONS.map((option) => (
                        <SelectItem key={option} value={option} className="hover:bg-white focus:bg-white">
                          {option}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                    <span className="text-palette-navy">#</span>
                    Include Hashtags <span className="text-red-500">*</span>
                  </Label>
                  <Select
                    value={formData.includeHashtags}
                    onValueChange={(value) => setFormData({ ...formData, includeHashtags: value })}
                  >
                    <SelectTrigger className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-gray-400 focus:ring-2 focus:ring-gray-400/20 shadow-sm transition-all hover:bg-white/60 hover:text-inherit">
                      <SelectValue placeholder="Select..." />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="always" className="hover:bg-white focus:bg-white">Always</SelectItem>
                      <SelectItem value="sometimes" className="hover:bg-white focus:bg-white">Sometimes</SelectItem>
                      <SelectItem value="never" className="hover:bg-white focus:bg-white">Never</SelectItem>
                    </SelectContent>
                  </Select>
                </div>


                <div className="md:col-span-2 lg:col-span-3 space-y-2.5">
                  <Label htmlFor="targetAudience" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                    <Target className="h-4 w-4 text-black" />
                    Target Audience <span className="text-red-500">*</span>
                  </Label>
                  <Textarea
                    id="targetAudience"
                    placeholder="Describe your target audience - who you're speaking to"
                    value={formData.targetAudience}
                    onChange={(e) => setFormData({ ...formData, targetAudience: e.target.value })}
                    className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-gray-400 focus:ring-2 focus:ring-gray-400/20 min-h-[100px] placeholder:text-gray-400 transition-all resize-y shadow-sm"
                  />
                  <p className="text-xs text-gray-500">
                    Prepopulated from Brand DNA
                  </p>
                </div>

                {/* Target Platforms Section - Moved below Target Audience */}
                <div className="md:col-span-2 lg:col-span-3 space-y-2.5">
                  <Label className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                    <Megaphone className="h-4 w-4 text-black" />
                    Target Platforms <span className="text-red-500">*</span>
                  </Label>
                  {socialAccounts.length === 0 ? (
                    <div className="p-4 bg-yellow-50 border-2 border-yellow-200 rounded-lg shadow-sm">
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
                    />
                  )}
                </div>
              </div>

              {/* Demographics Section */}
              <div className="space-y-4 pt-6 border-t border-gray-200/60">
                <h4 className="text-sm font-semibold text-gray-700 flex items-center gap-2">
                  <UserCircle className="h-4 w-4 text-black" />
                  Demographics
                </h4>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="gender" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                      Gender (if relevant)
                    </Label>
                    <Select
                      value={formData.gender}
                      onValueChange={(value) => setFormData({ ...formData, gender: value })}
                    >
                      <SelectTrigger className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-gray-400 focus:ring-2 focus:ring-gray-400/20 shadow-sm transition-all">
                        <SelectValue placeholder="Select gender" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="male">Male</SelectItem>
                        <SelectItem value="female">Female</SelectItem>
                        <SelectItem value="both">Both</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="incomeLevel" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                      Income Level
                    </Label>
                    <Select
                      value={formData.incomeLevel}
                      onValueChange={(value) => setFormData({ ...formData, incomeLevel: value })}
                    >
                      <SelectTrigger className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-gray-400 focus:ring-2 focus:ring-gray-400/20 shadow-sm transition-all">
                        <SelectValue placeholder="Select income level" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="under-25k">Under $25,000</SelectItem>
                        <SelectItem value="25k-50k">$25,000 - $50,000</SelectItem>
                        <SelectItem value="50k-75k">$50,000 - $75,000</SelectItem>
                        <SelectItem value="75k-100k">$75,000 - $100,000</SelectItem>
                        <SelectItem value="100k-150k">$100,000 - $150,000</SelectItem>
                        <SelectItem value="150k-200k">$150,000 - $200,000</SelectItem>
                        <SelectItem value="200k-plus">$200,000+</SelectItem>
                        <SelectItem value="varies">Varies</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="businessType" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                      Business Type
                    </Label>
                    <Select
                      value={formData.businessType}
                      onValueChange={(value) => setFormData({ ...formData, businessType: value })}
                    >
                      <SelectTrigger className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-gray-400 focus:ring-2 focus:ring-gray-400/20 shadow-sm transition-all">
                        <SelectValue placeholder="Select business type" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="b2c">B2C (Business to Consumer)</SelectItem>
                        <SelectItem value="b2b">B2B (Business to Business)</SelectItem>
                        <SelectItem value="b2b2c">B2B2C (Business to Business to Consumer)</SelectItem>
                        <SelectItem value="both">Both B2C & B2B</SelectItem>
                        <SelectItem value="neither">Neither / N/A</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2.5 md:col-span-2 lg:col-span-3">
                    <Label className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                      Age Range <span className="text-gray-500 font-normal text-xs">{formData.ageRange.length} / {MAX_CHIP_SELECTIONS}</span>
                    </Label>
                    <MultiSelectChips
                      options={AGE_RANGE_OPTIONS}
                      selected={formData.ageRange}
                      onChange={(value) => {
                        const wasAllSelected = formData.ageRange.includes('All ages')
                        const isAllSelected = value.includes('All ages')
                        
                        // If "All ages" was selected and user selects a specific age range
                        if (wasAllSelected && !isAllSelected) {
                          // Remove "All ages" and keep the new selection
                          const withoutAll = value.filter(v => v !== 'All ages')
                          setFormData({ ...formData, ageRange: withoutAll })
                        } else if (!wasAllSelected && isAllSelected) {
                          // User selected "All ages" - deselect all others
                          setFormData({ ...formData, ageRange: ['All ages'] })
                        } else if (isAllSelected && value.length > 1) {
                          // "All ages" is selected and user selected another option, deselect "All ages"
                          const withoutAll = value.filter(v => v !== 'All ages')
                          setFormData({ ...formData, ageRange: withoutAll })
                        } else {
                          // Normal selection
                          setFormData({ ...formData, ageRange: value })
                        }
                      }}
                      colorClass="bg-palette-navy"
                      bypassLimitOptions={['All ages']}
                    />
                  </div>

                  <div className="space-y-2.5 md:col-span-2 lg:col-span-3">
                    <Label className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                      Location <span className="text-gray-500 font-normal text-xs">{formData.location.length} / {MAX_CHIP_SELECTIONS}</span>
                    </Label>
                    <MultiSelectChips
                      options={LOCATION_OPTIONS}
                      selected={formData.location}
                      onChange={(value) => {
                        const wasGlobalSelected = formData.location.includes('Global')
                        const isGlobalSelected = value.includes('Global')
                        
                        // If "Global" was selected and user selects a specific location
                        if (wasGlobalSelected && !isGlobalSelected) {
                          // Remove "Global" and keep the new selection
                          const withoutGlobal = value.filter(v => v !== 'Global')
                          setFormData({ ...formData, location: withoutGlobal })
                        } else if (!wasGlobalSelected && isGlobalSelected) {
                          // User selected "Global" - deselect all others
                          setFormData({ ...formData, location: ['Global'] })
                        } else if (isGlobalSelected && value.length > 1) {
                          // "Global" is selected and user selected another option, deselect "Global"
                          const withoutGlobal = value.filter(v => v !== 'Global')
                          setFormData({ ...formData, location: withoutGlobal })
                        } else {
                          // Normal selection
                          setFormData({ ...formData, location: value })
                        }
                      }}
                      colorClass="bg-palette-navy"
                      bypassLimitOptions={['Global']}
                    />
                    <Input
                      value={locationInput}
                      onChange={(e) => setLocationInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          if (locationInput.trim() && !formData.location.includes(locationInput.trim()) && formData.location.length < MAX_CHIP_SELECTIONS) {
                            // If "Global" is selected, remove it when adding custom location
                            const newLocation = formData.location.includes('Global')
                              ? [locationInput.trim()]
                              : [...formData.location, locationInput.trim()]
                            setFormData({ ...formData, location: newLocation })
                            setLocationInput('')
                          }
                        }
                      }}
                      placeholder="Type and press Enter to add custom location..."
                      className="bg-transparent border-0 hover:border-0 focus:border-0 focus:ring-0 placeholder:text-gray-400 text-sm transition-all shadow-none"
                    />
                  </div>

                  <div className="space-y-2.5 md:col-span-2 lg:col-span-3">
                    <Label className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                      <Layout className="h-4 w-4 text-black" />
                      Post Structure for this campaign <span className="text-red-500">*</span>
                    </Label>
                    <MultiSelectChips
                      options={POST_STRUCTURE_OPTIONS}
                      selected={formData.postStructure}
                      onChange={(value) => {
                        setFormData({ ...formData, postStructure: value })
                      }}
                      colorClass="bg-palette-navy"
                    />
                    <Input
                      value={postStructureInput}
                      onChange={(e) => setPostStructureInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          if (postStructureInput.trim() && !formData.postStructure.includes(postStructureInput.trim())) {
                            setFormData({ ...formData, postStructure: [...formData.postStructure, postStructureInput.trim()] })
                            setPostStructureInput('')
                          }
                        }
                      }}
                      placeholder="Type and press Enter to add custom post structure..."
                      className="bg-transparent border-0 hover:border-0 focus:border-0 focus:ring-0 placeholder:text-gray-400 text-sm transition-all shadow-none"
                    />
                  </div>

                  {/* Content Length - Below Post Structure */}
                  <div className="space-y-2.5 md:col-span-2 lg:col-span-3">
                    <Label className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                      <Type className="h-4 w-4 text-black" />
                      Content Length for the posts of this campaign <span className="text-red-500">*</span> <span className="text-gray-500 font-normal text-xs">{formData.contentLength.length} / {MAX_CHIP_SELECTIONS}</span>
                    </Label>
                    <MultiSelectChips
                      options={CONTENT_LENGTH_OPTIONS.filter(opt => opt !== 'Varies by platform')}
                      selected={formData.contentLength}
                      onChange={(value) => {
                        const wasAllSelected = formData.contentLength.includes('All lengths')
                        const isAllSelected = value.includes('All lengths')
                        
                        // If "All lengths" was selected and user selects a specific option
                        if (wasAllSelected && !isAllSelected) {
                          // Remove "All lengths" and keep the new selection
                          const withoutAll = value.filter(v => v !== 'All lengths')
                          setFormData({ ...formData, contentLength: withoutAll })
                        } else if (!wasAllSelected && isAllSelected) {
                          // User selected "All lengths" - deselect all others
                          setFormData({ ...formData, contentLength: ['All lengths'] })
                        } else if (isAllSelected && value.length > 1) {
                          // "All lengths" is selected and user selected another option, deselect "All lengths"
                          const withoutAll = value.filter(v => v !== 'All lengths')
                          setFormData({ ...formData, contentLength: withoutAll })
                        } else {
                          // Normal selection
                          setFormData({ ...formData, contentLength: value })
                        }
                      }}
                      colorClass="bg-palette-navy"
                      bypassLimitOptions={['All lengths']}
                    />
                  </div>
                </div>
              </div>

            </div>

            {/* Content Guidelines Section */}
            <div className="space-y-5">
              <div className="space-y-6">
                {/* Tone of Voice - Full Width */}
                <div className="space-y-2.5">
                  <Label className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                    <MessageSquare className="h-4 w-4 text-black" />
                    Tone of Voice for this campaign <span className="text-red-500">*</span> <span className="text-gray-500 font-normal text-xs">{formData.toneOfVoice.length} / {MAX_CHIP_SELECTIONS}</span>
                  </Label>
                  <MultiSelectChips
                    options={TONE_OPTIONS}
                    selected={formData.toneOfVoice}
                    onChange={(value) => setFormData({ ...formData, toneOfVoice: value })}
                    colorClass="bg-palette-navy"
                  />
                  <Input
                    value={toneOfVoiceInput}
                    onChange={(e) => setToneOfVoiceInput(e.target.value)}
                    onKeyDown={(e) => handleChipKeyDown(e, toneOfVoiceInput, setToneOfVoiceInput, formData.toneOfVoice, (value) => setFormData({ ...formData, toneOfVoice: value }))}
                    placeholder="Type and press Enter to add a custom tone..."
                    className="bg-transparent border-0 hover:border-0 focus:border-0 focus:ring-0 placeholder:text-gray-400 text-sm transition-all shadow-none"
                  />
                </div>


                {/* Preferred Content Themes */}
                <div className="space-y-2.5">
                  <Label htmlFor="contentTheme" className="text-xs text-gray-600 font-medium">
                    Content Themes for this campaign <span className="text-red-500">*</span> <span className="text-gray-500 font-normal">{formData.contentTheme.length} / {MAX_CHIP_SELECTIONS}</span>
                  </Label>
                  <MultiSelectChips
                    options={CONTENT_THEME_OPTIONS}
                    selected={formData.contentTheme}
                    onChange={(value) => setFormData({ ...formData, contentTheme: value })}
                    colorClass="bg-palette-navy"
                  />
                  <Input
                    id="contentTheme"
                    value={contentThemeInput}
                    onChange={(e) => setContentThemeInput(e.target.value)}
                    onKeyDown={(e) => handleChipKeyDown(e, contentThemeInput, setContentThemeInput, formData.contentTheme, (value) => setFormData({ ...formData, contentTheme: value }))}
                    placeholder="Type and press Enter to add a custom content theme..."
                    className="bg-transparent border-0 hover:border-0 focus:border-0 focus:ring-0 placeholder:text-gray-400 text-sm transition-all shadow-none"
                  />
                </div>

                {/* Preferred Content Formats */}
                <div className="space-y-2.5">
                  <Label className="text-xs text-gray-600 font-medium">
                    Content Formats for this campaign <span className="text-red-500">*</span> <span className="text-gray-500 font-normal">{formData.contentFormats.length} / {MAX_CHIP_SELECTIONS}</span>
                  </Label>
                  <MultiSelectChips
                    options={CONTENT_FORMAT_OPTIONS}
                    selected={formData.contentFormats}
                    onChange={(value) => setFormData({ ...formData, contentFormats: value })}
                    colorClass="bg-palette-navy"
                    disabledOptions={DISABLED_CONTENT_FORMATS}
                  />
                </div>

                {/* Topics to Avoid - Bottom */}
                <div className="space-y-2.5">
                  <Label htmlFor="doNotMention" className="text-xs text-gray-600 font-medium flex items-center justify-between">
                    Topics to Avoid in this campaign
                    <Badge variant="outline" className="text-xs bg-white/50 text-gray-500 border-gray-200/50 font-normal">
                      Optional
                    </Badge>
                  </Label>
                  <Textarea
                    id="doNotMention"
                    value={formData.doNotMention}
                    onChange={(e) => setFormData({ ...formData, doNotMention: e.target.value })}
                    placeholder="Sensitive topics, competitors, or subjects you prefer not to discuss"
                    className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-gray-400 focus:ring-2 focus:ring-gray-400/20 min-h-[80px] placeholder:text-gray-400 transition-all resize-y shadow-sm"
                  />
                </div>
              </div>
            </div>

            {/* Fixed Action Button - Bottom Right */}
            <FixedActionButton
              onClick={handleCreateCampaign}
              disabled={isSubmitting || !isFormValid}
              loading={isSubmitting}
              icon={<Sparkles className="h-6 w-6" />}
              title="Create campaign plan"
            >
              {isSubmitting ? 'Creating...' : 'Campaign Plan'}
            </FixedActionButton>
          </form>
        </div>
      </div>

      <CampaignGenerationOverlay
        open={genOpen}
        totalPosts={genTotal}
        currentCount={genCount}
        message="Generating campaign plan..."
      />
    </>
  )
}

