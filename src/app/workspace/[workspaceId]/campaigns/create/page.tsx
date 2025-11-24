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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { PlatformSelector, useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { Sparkles, ArrowLeft, CalendarDays, Target, FileText, Megaphone, Repeat, Users, FileText as FileTextIcon, Calendar } from 'lucide-react'
import { FixedActionButton } from '@/components/ui/fixed-action-button'
import { CampaignGenerationOverlay } from '@/components/ui/campaign-generation-overlay'
import { BrandedLoading } from '@/components/ui/branded-loading'
import Image from 'next/image'
import { calculateBrandDnaCompletion, calculateTargetAudienceCompletion, calculateContentGuidelinesCompletion } from '@/lib/brand-dna-completion'
import { Badge } from '@/components/ui/badge'
import { X, ChevronDown } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { Checkbox } from '@/components/ui/checkbox'
import { TargetAudienceForm, type TargetAudienceFormData } from '@/components/forms/brand-dna/target-audience-form'
import { ContentGuidelinesForm, type ContentGuidelinesFormData } from '@/components/forms/brand-dna/content-guidelines-form'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Calendar as CalendarComponent } from '@/components/ui/calendar'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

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

const POSTING_FREQUENCY_OPTIONS = [
  'Multiple times per day',
  'Once per day',
  '3-5 times per week',
  '2-3 times per week',
  'Once per week',
  'A few times per month',
  'Varies'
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
  const [brandDna, setBrandDna] = React.useState<BrandDNA | null>(null)
  
  // Completion percentages for each section
  const [targetAudienceCompletion, setTargetAudienceCompletion] = React.useState<number>(0)
  const [contentGuidelinesCompletion, setContentGuidelinesCompletion] = React.useState<number>(0)
  
  // Collapsible states - open by default if completion < 100%
  const [isTargetAudienceOpen, setIsTargetAudienceOpen] = React.useState(false)
  const [isContentGuidelinesOpen, setIsContentGuidelinesOpen] = React.useState(false)
  
  // Checkbox states for using Brand DNA (checked by default)
  const [useBrandDnaTargetAudience, setUseBrandDnaTargetAudience] = React.useState(true)
  const [useBrandDnaContentGuidelines, setUseBrandDnaContentGuidelines] = React.useState(true)
  const [optimizeByPlatform, setOptimizeByPlatform] = React.useState(false)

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
    contentPurpose: [] as string[], // Changed to array to match component
    postStructure: [] as string[],
    contentFormats: [] as string[],
    contentLength: '', // Changed to string to match component
    postingFrequency: '',
    includeHashtags: '',
    selectedPlatforms: [] as string[], // Account IDs
    optimizeByPlatform: false
  })
  
  // Input states for custom chip creation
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
          
          // Calculate section-specific completion percentages
          const targetAudienceCompletionPercent = calculateTargetAudienceCompletion(loadedBrandDna)
          const contentGuidelinesCompletionPercent = calculateContentGuidelinesCompletion(loadedBrandDna)
          
          setIsProfileComplete(complete)
          setProfileCompletion(completion)
          setBrandDna(loadedBrandDna) // Store brand DNA for checkbox usage
          setTargetAudienceCompletion(targetAudienceCompletionPercent)
          setContentGuidelinesCompletion(contentGuidelinesCompletionPercent)
          
          // Auto-expand sections if completion < 100%
          setIsTargetAudienceOpen(targetAudienceCompletionPercent < 100)
          setIsContentGuidelinesOpen(contentGuidelinesCompletionPercent < 100)
          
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
              ? contentGuidelines.contentPurpose
              : contentGuidelines.contentPurpose
                ? [contentGuidelines.contentPurpose]
                : []
            if (purpose.length > 0) {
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
            // Convert to string (single value)
            const contentLength = Array.isArray(contentGuidelines.length)
              ? contentGuidelines.length[0] || ''
              : contentGuidelines.length || ''
            setFormData(prev => ({ ...prev, contentLength }))
          }
          
          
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

  // Populate form data when brandDna loads and checkboxes are checked by default
  React.useEffect(() => {
    if (!brandDna) return
    
    // Always populate target audience from Brand DNA (whether checkbox is checked or not)
    // This allows users to see and edit the values when checkbox is unchecked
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
    
    // Populate content guidelines if checkbox is checked
    if (useBrandDnaContentGuidelines && brandDna.contentGuidelines) {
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
      
      const purpose = Array.isArray(contentGuidelines.contentPurpose) 
        ? contentGuidelines.contentPurpose
        : contentGuidelines.contentPurpose
          ? [contentGuidelines.contentPurpose]
        : []
      
      const contentLength = Array.isArray(contentGuidelines.length)
        ? contentGuidelines.length[0] || ''
        : contentGuidelines.length || ''
      
      setFormData(prev => ({
        ...prev,
        contentTheme: themes,
        doNotMention: contentGuidelines.doNotMention || '',
        toneOfVoice,
        contentPurpose: purpose,
        postStructure: Array.isArray(contentGuidelines.postStructure) ? contentGuidelines.postStructure : [],
        contentFormats: Array.isArray(contentGuidelines.formats) ? contentGuidelines.formats : [],
        contentLength,
      }))
    }
  }, [brandDna, useBrandDnaTargetAudience, useBrandDnaContentGuidelines])

  // Get available social accounts
  const { socialAccounts } = useSocialAccounts()
  
  // Helper to convert formData to TargetAudienceFormData
  const getTargetAudienceFormData = (): TargetAudienceFormData => ({
    targetAudience: formData.targetAudience,
    ageRange: formData.ageRange,
    gender: formData.gender,
    location: formData.location,
    incomeLevel: formData.incomeLevel,
    businessType: formData.businessType,
    platforms: formData.platforms,
    painPoints: formData.painPoints,
    goals: formData.goals,
    influencers: formData.influencers,
    interests: formData.interests,
    lifestyle: formData.lifestyle,
    buyingMotivations: formData.buyingMotivations,
    decisionStyles: formData.decisionStyles,
    brandPerceptions: formData.brandPerceptions,
  })

  // Helper to convert formData to ContentGuidelinesFormData
  const getContentGuidelinesFormData = (): ContentGuidelinesFormData => ({
    contentPurpose: formData.contentPurpose,
    toneOfVoice: formData.toneOfVoice,
    postStructure: formData.postStructure,
    contentLength: formData.contentLength,
    postingFrequency: formData.postingFrequency,
    contentThemes: formData.contentTheme,
    contentFormats: formData.contentFormats,
    doNotMention: formData.doNotMention,
    includeHashtags: formData.includeHashtags,
  })
  
  // Handle checkbox changes - populate from Brand DNA when checked or unchecked
  const handleUseBrandDnaTargetAudience = (checked: boolean | 'indeterminate') => {
    const isChecked = checked === true
    setUseBrandDnaTargetAudience(isChecked)
    
    // Always populate form with Brand DNA values when Brand DNA exists
    // This allows users to edit the values when checkbox is unchecked
    if (brandDna?.targetAudience) {
      const targetAudience = brandDna.targetAudience
      
      // Populate all target audience fields from Brand DNA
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
  }
  
  const handleUseBrandDnaContentGuidelines = (checked: boolean | 'indeterminate') => {
    const isChecked = checked === true
    setUseBrandDnaContentGuidelines(isChecked)
    
    if (isChecked && brandDna?.contentGuidelines) {
      const contentGuidelines = brandDna.contentGuidelines
      
      // Populate all content guidelines fields from Brand DNA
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
      
      const purpose = Array.isArray(contentGuidelines.contentPurpose) 
        ? contentGuidelines.contentPurpose
        : contentGuidelines.contentPurpose
          ? [contentGuidelines.contentPurpose]
          : []
      
      const contentLength = Array.isArray(contentGuidelines.length)
        ? contentGuidelines.length[0] || ''
        : contentGuidelines.length || ''
      
      setFormData(prev => ({
        ...prev,
        contentTheme: themes,
        doNotMention: contentGuidelines.doNotMention || '',
        toneOfVoice,
        contentPurpose: purpose,
        postStructure: Array.isArray(contentGuidelines.postStructure) ? contentGuidelines.postStructure : [],
        contentFormats: Array.isArray(contentGuidelines.formats) ? contentGuidelines.formats : [],
        contentLength,
      }))
    }
  }
  

  // Validate if form is ready to submit
  const isFormValid = React.useMemo(() => {
    // Required fields: name, startDate, endDate
    if (!formData.name?.trim() || !formData.startDate || !formData.endDate) {
      return false
    }
    
    // Target audience is required unless using Brand DNA
    if (!useBrandDnaTargetAudience && !formData.targetAudience?.trim()) {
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

    // Required Content Guidelines fields (only if not using Brand DNA)
    if (!useBrandDnaContentGuidelines) {
    if (formData.contentPurpose.length === 0 || 
        formData.toneOfVoice.length === 0 || 
        formData.postStructure.length === 0 || 
        !formData.contentLength?.trim() || 
        !formData.postingFrequency?.trim() || 
        formData.contentTheme.length === 0 || 
        formData.contentFormats.length === 0 ||
        !formData.includeHashtags?.trim()) {
      return false
      }
    } else {
      // When using Brand DNA, still need basic validation
      if (formData.contentPurpose.length === 0 || 
          formData.toneOfVoice.length === 0 || 
          formData.postStructure.length === 0 || 
          !formData.contentLength?.trim() || 
          !formData.postingFrequency?.trim() || 
          formData.contentTheme.length === 0 ||
          !formData.includeHashtags?.trim()) {
        return false
      }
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
    formData.contentTheme,
    formData.contentFormats,
    formData.selectedPlatforms,
    useBrandDnaTargetAudience,
    useBrandDnaContentGuidelines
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
    if (!formData.name?.trim() || !formData.startDate || !formData.endDate) {
      toast.error('Please fill in all required fields')
      return
    }

    // Target audience is required unless using Brand DNA
    if (!useBrandDnaTargetAudience && !formData.targetAudience?.trim()) {
      toast.error('Please fill in target audience or use Brand DNA Target Audience')
      return
    }

    // Validate Content Guidelines required fields (only if not using Brand DNA)
    if (!useBrandDnaContentGuidelines) {
    if (formData.contentPurpose.length === 0 || 
        formData.toneOfVoice.length === 0 || 
        formData.postStructure.length === 0 || 
        !formData.contentLength?.trim() || 
        !formData.postingFrequency?.trim() || 
        formData.contentTheme.length === 0 || 
        formData.contentFormats.length === 0) {
      toast.error('Please fill in all required Content Guidelines fields')
      return
      }
    } else {
      // When using Brand DNA, still need basic validation
      if (formData.contentPurpose.length === 0 || 
          formData.toneOfVoice.length === 0 || 
          formData.postStructure.length === 0 || 
          !formData.contentLength?.trim() || 
          !formData.postingFrequency?.trim() || 
          formData.contentTheme.length === 0) {
        toast.error('Please ensure Brand DNA Content Guidelines are complete')
        return
      }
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
      <div className="flex-1 overflow-hidden bg-sidebar">
        <div className="flex items-center justify-center h-screen w-full">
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
      </div>
    )
  }

  return (
    <>
      <div className="flex-1 overflow-auto px-8 xl:px-12 2xl:px-16 py-6 bg-sidebar">
        <div className="max-w-[1600px] mx-auto space-y-8">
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
          <form className="space-y-5">
            {/* Campaign Details Section */}
            <div className="bg-white border border-gray-200 rounded-xl p-5 shadow-sm">
              <div className="flex items-center gap-2 mb-5">
                <div className="p-1.5 bg-gradient-to-br from-blue-50 to-blue-100 rounded-lg">
                  <Sparkles className="h-4 w-4 text-blue-600" />
                </div>
                <h2 className="text-lg font-semibold text-palette-navy">Campaign Details</h2>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="space-y-2 md:col-span-2">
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
                            // Format date in local timezone to avoid timezone issues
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
                          return compareDate < today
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
                            // Format date in local timezone to avoid timezone issues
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
                          // Disable dates before today or before start date
                          if (compareDate < today) return true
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

                <div className="space-y-2 md:col-span-2">
                  <Label className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                    <Target className="h-3.5 w-3.5 text-gray-600" />
                    Primary Purpose <span className="text-red-500">*</span>
                  </Label>
                  <MultiSelectChips
                    options={CONTENT_PURPOSE_OPTIONS}
                    selected={formData.contentPurpose}
                    onChange={(selected) => setFormData({ ...formData, contentPurpose: selected })}
                    colorClass="bg-palette-navy"
                    size="sm"
                  />
                  <Input
                    value={contentPurposeInput}
                    onChange={(e) => setContentPurposeInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        if (contentPurposeInput.trim() && !formData.contentPurpose.includes(contentPurposeInput.trim())) {
                          setFormData({ ...formData, contentPurpose: [...formData.contentPurpose, contentPurposeInput.trim()] })
                          setContentPurposeInput('')
                        }
                      }
                    }}
                    placeholder="Type and press Enter to add custom purpose..."
                    className="bg-white border-2 border-gray-200 hover:border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 placeholder:text-gray-400 transition-all h-9 mt-1.5"
                  />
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


            {/* Target Audience Section */}
            <div className="bg-white border border-gray-200 rounded-xl p-5 shadow-sm">
              <div className="flex items-center gap-2 mb-4">
                <div className="p-1.5 bg-gradient-to-br from-purple-50 to-purple-100 rounded-lg">
                  <Users className="h-4 w-4 text-purple-600" />
                </div>
                <h2 className="text-lg font-semibold text-palette-navy">Target Audience</h2>
              </div>

              {/* Use Brand DNA Target Audience Checkbox */}
              {brandDna?.targetAudience && (
                <Collapsible 
                  open={isTargetAudienceOpen} 
                  onOpenChange={setIsTargetAudienceOpen}
                >
                  <div className="flex items-center space-x-2 p-3 bg-gradient-to-br from-gray-50 to-white rounded-lg border border-gray-200 hover:border-gray-300 transition-all mb-3">
                    <Checkbox
                      id="useBrandDnaTargetAudience"
                      checked={useBrandDnaTargetAudience}
                      onCheckedChange={handleUseBrandDnaTargetAudience}
                    />
                    <Label
                      htmlFor="useBrandDnaTargetAudience"
                      className="text-sm font-semibold text-palette-navy cursor-pointer flex-1"
                    >
                      Use Brand DNA Target Audience
                      {targetAudienceCompletion < 100 && (
                        <Badge variant="outline" className="ml-2 text-xs border-orange-300 bg-orange-50 text-orange-700">
                          {targetAudienceCompletion}% complete
                        </Badge>
                      )}
                    </Label>
                    <CollapsibleTrigger asChild>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 w-7 p-0 hover:bg-gray-100"
                      >
                        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${isTargetAudienceOpen ? 'rotate-180' : ''}`} />
                      </Button>
                    </CollapsibleTrigger>
                  </div>
                  <CollapsibleContent>
                    <div className="mb-4">
                      {useBrandDnaTargetAudience && brandDna.targetAudience && (
                        <div className="bg-gradient-to-br from-blue-50/50 to-white border border-blue-200 rounded-lg p-4 shadow-sm">
                          <div className="flex items-center gap-2 mb-4">
                            <div className="p-1.5 bg-gradient-to-br from-blue-100 to-blue-200 rounded-lg">
                              <Users className="h-4 w-4 text-blue-600" />
                            </div>
                            <h3 className="text-base font-semibold text-palette-navy">Brand DNA Target Audience</h3>
                          </div>
                            <div className="space-y-2 text-xs">
                              {brandDna.targetAudience.targetAudience && (
                    <div>
                                <span className="font-medium text-palette-navy text-sm">Description:</span>
                                <p className="mt-0.5 text-palette-navy/70 text-xs">{brandDna.targetAudience.targetAudience}</p>
                              </div>
                            )}
                            {((brandDna.targetAudience.ageRange && brandDna.targetAudience.ageRange.length > 0) || brandDna.targetAudience.gender || (brandDna.targetAudience.location && brandDna.targetAudience.location.length > 0) || brandDna.targetAudience.incomeLevel || brandDna.targetAudience.businessType) && (
                              <div>
                                <span className="font-medium text-palette-navy text-sm">Demographics:</span>
                                <div className="mt-0.5 space-y-0.5 text-palette-navy/70 text-xs">
                                  {brandDna.targetAudience.ageRange && brandDna.targetAudience.ageRange.length > 0 && (
                                    <div>Age Range: {brandDna.targetAudience.ageRange.join(', ')}</div>
                                  )}
                                  {brandDna.targetAudience.gender && (
                                    <div>Gender: {brandDna.targetAudience.gender}</div>
                                  )}
                                  {brandDna.targetAudience.location && brandDna.targetAudience.location.length > 0 && (
                                    <div>Location: {brandDna.targetAudience.location.join(', ')}</div>
                                  )}
                                  {brandDna.targetAudience.incomeLevel && (
                                    <div>Income Level: {brandDna.targetAudience.incomeLevel}</div>
                                  )}
                                  {brandDna.targetAudience.businessType && (
                                    <div>Business Type: {brandDna.targetAudience.businessType}</div>
                                  )}
                                </div>
                              </div>
                            )}
                            {((brandDna.targetAudience.interests && brandDna.targetAudience.interests.length > 0) || (brandDna.targetAudience.lifestyle && brandDna.targetAudience.lifestyle.length > 0)) && (
                              <div>
                                <span className="font-medium text-palette-navy text-sm">Psychographics:</span>
                                <div className="mt-1 flex flex-wrap gap-1.5">
                                  {brandDna.targetAudience.interests?.map((interest, idx) => (
                                    <Badge key={idx} variant="outline" className="bg-blue-50 border-blue-200 text-palette-navy text-xs px-2 py-0.5">
                                      {interest}
                                    </Badge>
                                  ))}
                                  {brandDna.targetAudience.lifestyle?.map((item, idx) => (
                                    <Badge key={idx} variant="outline" className="bg-blue-50 border-blue-200 text-palette-navy text-xs px-2 py-0.5">
                                      {item}
                                    </Badge>
                                  ))}
                                </div>
                              </div>
                            )}
                            {(brandDna.targetAudience.painPoints || brandDna.targetAudience.goals) && (
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                                {brandDna.targetAudience.painPoints && (
                                  <div>
                                    <span className="font-medium text-palette-navy text-sm">Pain Points:</span>
                                    <p className="mt-0.5 text-palette-navy/70 text-xs">{brandDna.targetAudience.painPoints}</p>
                                  </div>
                                )}
                                {brandDna.targetAudience.goals && (
                                  <div>
                                    <span className="font-medium text-palette-navy text-sm">Goals:</span>
                                    <p className="mt-0.5 text-palette-navy/70 text-xs">{brandDna.targetAudience.goals}</p>
                                  </div>
                                )}
                              </div>
                            )}
                            {brandDna.targetAudience.buyingMotivations && brandDna.targetAudience.buyingMotivations.length > 0 && (
                              <div>
                                <span className="font-medium text-palette-navy text-sm">Buying Motivations:</span>
                                <div className="mt-1 flex flex-wrap gap-1.5">
                                  {brandDna.targetAudience.buyingMotivations.map((motivation, idx) => (
                                    <Badge key={idx} variant="outline" className="bg-blue-50 border-blue-200 text-palette-navy text-xs px-2 py-0.5">
                                      {motivation}
                                    </Badge>
                                  ))}
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  </CollapsibleContent>
                </Collapsible>
              )}

              {!useBrandDnaTargetAudience && (
                <div className="mt-3">
                  <TargetAudienceForm
                    data={getTargetAudienceFormData()}
                    onChange={(data) => {
                      setFormData(prev => ({
                        ...prev,
                        targetAudience: data.targetAudience,
                        ageRange: data.ageRange,
                        gender: data.gender,
                        location: data.location,
                        incomeLevel: data.incomeLevel,
                        businessType: data.businessType,
                        platforms: data.platforms,
                        painPoints: data.painPoints,
                        goals: data.goals,
                        influencers: data.influencers,
                        interests: data.interests,
                        lifestyle: data.lifestyle,
                        buyingMotivations: data.buyingMotivations,
                        decisionStyles: data.decisionStyles,
                        brandPerceptions: data.brandPerceptions,
                      }))
                    }}
                    showFullForm={true}
                  />
                </div>
              )}
            </div>

            {/* Content Guidelines Section */}
            <div className="bg-white border border-gray-200 rounded-xl p-5 shadow-sm">
              <div className="flex items-center gap-2 mb-4">
                <div className="p-1.5 bg-gradient-to-br from-green-50 to-green-100 rounded-lg">
                  <FileTextIcon className="h-4 w-4 text-green-600" />
                </div>
                <h2 className="text-lg font-semibold text-palette-navy">Content Guidelines</h2>
              </div>

              {useBrandDnaContentGuidelines && brandDna && (
                <div>
                  {/* Use Brand DNA Content Guidelines Checkbox */}
                  {brandDna?.contentGuidelines && (
                    <Collapsible 
                      open={isContentGuidelinesOpen} 
                      onOpenChange={setIsContentGuidelinesOpen}
                    >
                      <div className="flex items-center space-x-2 p-3 bg-gradient-to-br from-gray-50 to-white rounded-lg border border-gray-200 hover:border-gray-300 transition-all mb-3">
                        <Checkbox
                          id="useBrandDnaContentGuidelines"
                          checked={useBrandDnaContentGuidelines}
                          onCheckedChange={handleUseBrandDnaContentGuidelines}
                        />
                        <Label
                          htmlFor="useBrandDnaContentGuidelines"
                          className="text-sm font-semibold text-palette-navy cursor-pointer flex-1"
                        >
                          Use Brand DNA Content Guidelines
                          {contentGuidelinesCompletion < 100 && (
                            <Badge variant="outline" className="ml-2 text-xs border-orange-300 bg-orange-50 text-orange-700">
                              {contentGuidelinesCompletion}% complete
                            </Badge>
                          )}
                        </Label>
                        <CollapsibleTrigger asChild>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 w-7 p-0 hover:bg-gray-100"
                          >
                            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${isContentGuidelinesOpen ? 'rotate-180' : ''}`} />
                          </Button>
                        </CollapsibleTrigger>
                      </div>
                      <CollapsibleContent>
                        <div className="mb-4">
                          {/* Content Guidelines Card */}
                          {useBrandDnaContentGuidelines && brandDna.contentGuidelines && (
                            <div className="bg-gradient-to-br from-green-50/50 to-white border border-green-200 rounded-lg p-4 shadow-sm">
                              <div className="flex items-center gap-2 mb-4">
                                <div className="p-1.5 bg-gradient-to-br from-green-100 to-green-200 rounded-lg">
                                  <FileTextIcon className="h-4 w-4 text-green-600" />
                                </div>
                                <h3 className="text-base font-semibold text-palette-navy">Brand DNA Content Guidelines</h3>
                              </div>
                          <div className="space-y-2 text-xs">
                            {brandDna.contentGuidelines.contentThemes && (
                              <div>
                                <span className="font-medium text-palette-navy text-sm">Content Themes:</span>
                                <div className="mt-1 flex flex-wrap gap-1.5">
                                  {Array.isArray(brandDna.contentGuidelines.contentThemes) ? (
                                    brandDna.contentGuidelines.contentThemes.map((theme, idx) => (
                                      <Badge key={idx} variant="outline" className="bg-purple-50 border-purple-200 text-palette-navy text-xs px-2 py-0.5">
                                        {theme}
                                      </Badge>
                                    ))
                                  ) : (
                                    <Badge variant="outline" className="bg-purple-50 border-purple-200 text-palette-navy text-xs px-2 py-0.5">
                                      {brandDna.contentGuidelines.contentThemes}
                                    </Badge>
                                  )}
                                </div>
                              </div>
                            )}
                            {brandDna.contentGuidelines.toneOfVoice && (
                              <div>
                                <span className="font-medium text-palette-navy text-sm">Tone of Voice:</span>
                                <div className="mt-1 flex flex-wrap gap-1.5">
                                  {Array.isArray(brandDna.contentGuidelines.toneOfVoice) ? (
                                    brandDna.contentGuidelines.toneOfVoice.map((tone, idx) => (
                                      <Badge key={idx} variant="outline" className="bg-purple-50 border-purple-200 text-palette-navy text-xs px-2 py-0.5">
                                        {tone}
                                      </Badge>
                                    ))
                                  ) : (
                                    <Badge variant="outline" className="bg-purple-50 border-purple-200 text-palette-navy text-xs px-2 py-0.5">
                                      {brandDna.contentGuidelines.toneOfVoice}
                                    </Badge>
                                  )}
                                </div>
                              </div>
                            )}
                            {brandDna.contentGuidelines.postStructure && brandDna.contentGuidelines.postStructure.length > 0 && (
                              <div>
                                <span className="font-medium text-palette-navy text-sm">Post Structure:</span>
                                <div className="mt-1 flex flex-wrap gap-1.5">
                                  {brandDna.contentGuidelines.postStructure.map((structure, idx) => (
                                    <Badge key={idx} variant="outline" className="bg-purple-50 border-purple-200 text-palette-navy text-xs px-2 py-0.5">
                                      {structure}
                                    </Badge>
                                  ))}
                                </div>
                              </div>
                            )}
                            {brandDna.contentGuidelines.formats && brandDna.contentGuidelines.formats.length > 0 && (
                              <div>
                                <span className="font-medium text-palette-navy text-sm">Content Formats:</span>
                                <div className="mt-1 flex flex-wrap gap-1.5">
                                  {brandDna.contentGuidelines.formats.map((format, idx) => (
                                    <Badge key={idx} variant="outline" className="bg-purple-50 border-purple-200 text-palette-navy text-xs px-2 py-0.5">
                                      {format}
                                    </Badge>
                                  ))}
                                </div>
                              </div>
                            )}
                            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                              {brandDna.contentGuidelines.length && (
                                <div>
                                  <span className="font-medium text-palette-navy text-sm">Content Length:</span>
                                  <p className="mt-0.5 text-palette-navy/70 text-xs">
                                    {Array.isArray(brandDna.contentGuidelines.length) 
                                      ? brandDna.contentGuidelines.length.join(', ')
                                      : brandDna.contentGuidelines.length}
                                  </p>
                                </div>
                              )}
                              {brandDna.contentGuidelines.includeHashtags && (
                                <div>
                                  <span className="font-medium text-palette-navy text-sm">Hashtags:</span>
                                  <p className="mt-0.5 text-palette-navy/70 text-xs capitalize">{brandDna.contentGuidelines.includeHashtags}</p>
                                </div>
                              )}
                            </div>
                            {brandDna.contentGuidelines.doNotMention && (
                              <div>
                                <span className="font-medium text-palette-navy text-sm">Topics to Avoid:</span>
                                <p className="mt-0.5 text-palette-navy/70 text-xs">{brandDna.contentGuidelines.doNotMention}</p>
                              </div>
                            )}
                            </div>
                          </div>
                        )}
                      </div>
                    </CollapsibleContent>
                  </Collapsible>
                )}
              </div>
              )}

              {!useBrandDnaContentGuidelines && (
                <div className="mt-3">
                  <ContentGuidelinesForm
                    data={getContentGuidelinesFormData()}
                    onChange={(data) => {
                      setFormData(prev => ({
                        ...prev,
                        contentPurpose: data.contentPurpose,
                        toneOfVoice: data.toneOfVoice,
                        postStructure: data.postStructure,
                        contentLength: data.contentLength,
                        postingFrequency: data.postingFrequency,
                        contentTheme: data.contentThemes,
                        contentFormats: data.contentFormats,
                        doNotMention: data.doNotMention,
                        includeHashtags: data.includeHashtags || '',
                      }))
                    }}
                    showFullForm={true}
                    showCampaignFields={true}
                  />
                </div>
              )}

              {/* Optimize by Platform Checkbox */}
              <div className="mt-4 p-3 bg-gradient-to-br from-blue-50 to-white rounded-lg border border-blue-200">
                <div className="flex items-center space-x-2">
                  <Checkbox
                    id="optimizeByPlatform"
                    checked={optimizeByPlatform}
                    onCheckedChange={(checked) => {
                      setOptimizeByPlatform(checked === true)
                      setFormData(prev => ({ ...prev, optimizeByPlatform: checked === true }))
                    }}
                  />
                  <Label
                    htmlFor="optimizeByPlatform"
                    className="text-sm font-semibold text-palette-navy cursor-pointer flex-1"
                  >
                    Optimize by platform
                  </Label>
                </div>
                <p className="text-xs text-palette-navy/70 mt-2 ml-6">
                  AI will automatically create post guidelines optimized for each selected platform when you approve the campaign plan.
                </p>
              </div>
            </div>

            {/* Target Platforms Section */}
            <div className="bg-white border border-gray-200 rounded-xl p-5 shadow-sm">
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
                />
              )}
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

