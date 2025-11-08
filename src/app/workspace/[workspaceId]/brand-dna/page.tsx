"use client"

import React, { useState, useEffect, useRef, useMemo } from 'react'
import { useWorkspace } from '@/contexts/workspace-context'
import { useSearchParams } from 'next/navigation'
import { useAuth } from '@/components/auth/auth-context'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { MultiSelect } from '@/components/ui/multi-select'
import { DatabaseService } from '@/services/database-service'
import { BrandProfile } from '@/types/database'
import { UserProfileUpdate } from '@/types/user'
import { toast } from 'sonner'
import { Save, Globe, Building2, Heart, Users, FileText, Target, Briefcase, Tag, Lightbulb, Shield, Megaphone, Palette, X, Camera, Image as ImageIcon, Loader2, User, Copy, Check, Brain, AlertCircle, UserCircle } from 'lucide-react'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { StorageService } from '@/services/storage-service'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import Image from 'next/image'
import { getPlatformLogo } from '@/lib/platform-utils'

// Industry options for dropdown
const INDUSTRY_OPTIONS = [
  'Technology',
  'Healthcare',
  'Finance',
  'E-commerce',
  'SaaS',
  'Education',
  'Real Estate',
  'Fashion',
  'Food & Beverage',
  'Travel',
  'Entertainment',
  'Professional Services',
  'Manufacturing',
  'Marketing & Advertising',
  'Non-profit',
  'Other'
]

const TONE_OPTIONS = [
  'Professional', 'Casual', 'Friendly', 'Authoritative', 'Conversational',
  'Playful', 'Inspirational', 'Educational', 'Empathetic', 'Bold'
]

const VALUES_OPTIONS = [
  'Innovation', 'Integrity', 'Sustainability', 'Customer-first', 'Quality',
  'Transparency', 'Collaboration', 'Excellence', 'Diversity', 'Growth'
]

const CONTENT_THEMES_OPTIONS = [
  'Product Education', 'Industry Insights', 'Customer Stories', 'Behind-the-scenes',
  'Tips & How-tos', 'Company News', 'Case Studies', 'Trends & Analysis'
]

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
  'Single Image', 'Carousel', 'Video', 'Reels/Short-form Video', 'Stories', 
  'Text-only', 'Link Preview', 'Poll', 'Live Video', 'IGTV/Long-form Video'
]

const CONTENT_LENGTH_OPTIONS = [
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

// Target Audience Options
const AGE_RANGE_OPTIONS = [
  'All ages', '18-24', '25-34', '35-44', '45-54', '55-64', '65+'
]

const LOCATION_OPTIONS = [
  'Global', 'Urban', 'Suburban', 'Rural', 'North America', 'Europe', 'Asia', 'Latin America', 'Africa', 'Oceania'
]

const LIFESTYLE_OPTIONS = [
  'Career-driven', 'Family-focused', 'Eco-conscious', 'Health & Wellness', 'Tech-savvy', 
  'Creative', 'Entrepreneurial', 'Minimalist', 'Luxury-oriented', 'Budget-conscious'
]

const INTERESTS_OPTIONS = [
  'Fitness & Exercise', 'Reading', 'Travel', 'Cooking', 'Photography', 'Music', 
  'Gaming', 'Sports', 'Art & Design', 'Technology', 'Fashion', 'Food & Dining',
  'Movies & TV', 'Outdoor Activities', 'Yoga & Meditation', 'Writing', 
]

const BUYING_MOTIVATION_OPTIONS = [
  'Price', 'Quality', 'Status', 'Convenience', 'Innovation', 'Sustainability', 
  'Brand reputation', 'Customer service', 'Customization', 'Speed'
]

const DECISION_STYLE_OPTIONS = [
  'Research-oriented', 'Emotional', 'Spontaneous', 'Analytical', 'Intuitive', 
  'Risk-averse', 'Early adopter', 'Follower', 'Independent'
]

const PLATFORM_OPTIONS = [
  'Instagram', 'LinkedIn', 'TikTok', 'YouTube', 'Twitter/X', 'Facebook', 
  'Pinterest', 'Reddit', 'Discord', 'Threads'
]

const BRAND_PERCEPTION_OPTIONS = [
  'Innovative', 'Trustworthy', 'Premium', 'Accessible', 'Expert', 'Trendy', 
  'Reliable', 'Cutting-edge', 'Traditional', 'Modern', 'Eco-friendly', 'Luxury'
]

// Platform logo mapping for display names
const getPlatformLogoFromDisplayName = (displayName: string): string | null => {
  const nameMap: Record<string, string> = {
    'Instagram': 'instagram',
    'LinkedIn': 'linkedin',
    'TikTok': 'tiktok',
    'YouTube': 'youtube',
    'Twitter/X': 'x',
    'Facebook': 'facebook',
    'Pinterest': 'pinterest',
    'Reddit': 'reddit',
    'Discord': 'discord',
    'Threads': 'threads'
  }
  const platformKey = nameMap[displayName]
  if (!platformKey) return null
  
  // Use getPlatformLogo for known platforms, or return null for unknown
  return getPlatformLogo(platformKey)
}

// Custom platform selector with logos
interface PlatformLogoSelectorProps {
  options: string[]
  selected: string[]
  onChange: (selected: string[]) => void
}

function PlatformLogoSelector({ options, selected, onChange }: PlatformLogoSelectorProps) {
  const togglePlatform = (platform: string) => {
    if (selected.includes(platform)) {
      onChange(selected.filter(item => item !== platform))
    } else {
      // No limit - allow all platforms to be selected
      onChange([...selected, platform])
    }
  }

  return (
    <div className="flex flex-wrap gap-3">
      {options.map((platform) => {
        const isSelected = selected.includes(platform)
        const logoPath = getPlatformLogoFromDisplayName(platform)
        
        return (
          <button
            key={platform}
            type="button"
            onClick={() => togglePlatform(platform)}
            className={`relative w-12 h-12 rounded-lg flex items-center justify-center transition-all duration-200 hover:scale-110 active:scale-95 border-2 ${
              isSelected
                ? 'border-green-500 bg-green-50 shadow-md ring-2 ring-green-500/20'
                : 'border-gray-200 bg-white hover:border-gray-300 hover:shadow-sm'
            }`}
            title={platform}
          >
            {logoPath ? (
              <Image
                src={logoPath}
                alt={platform}
                width={32}
                height={32}
                className="object-contain w-8 h-8"
              />
            ) : (
              <span className="text-xs font-medium text-gray-600">{platform.charAt(0)}</span>
            )}
            {isSelected && (
              <div className="absolute -top-1 -right-1 w-5 h-5 bg-green-500 rounded-full flex items-center justify-center border-2 border-white">
                <Check className="w-3 h-3 text-white" />
              </div>
            )}
          </button>
        )
      })}
    </div>
  )
}

// Multi-select chip component
interface MultiSelectChipsProps {
  options: string[]
  selected: string[]
  onChange: (selected: string[]) => void
  colorClass?: string
  bypassLimitOptions?: string[] // Options that can bypass the selection limit
}

function MultiSelectChips({ options, selected, onChange, colorClass = 'bg-palette-blue', bypassLimitOptions = [] }: MultiSelectChipsProps) {
  const MAX_SELECTIONS = 5
  
  const toggleOption = (option: string) => {
    if (selected.includes(option)) {
      onChange(selected.filter(item => item !== option))
    } else {
      // Allow adding if under the limit OR if this option bypasses the limit
      const canBypassLimit = bypassLimitOptions.includes(option)
      if (selected.length < MAX_SELECTIONS || canBypassLimit) {
      onChange([...selected, option])
      }
    }
  }

  // Combine options with custom selected items that aren't in options
  const allItems = Array.from(new Set([...options, ...selected]))

  return (
    <div className="flex flex-wrap gap-2.5">
      {allItems.map((item) => {
        const isSelected = selected.includes(item)
        return (
          <Badge
            key={item}
            variant="outline"
            className={`cursor-pointer transition-all duration-200 hover:scale-105 active:scale-95 border ${
              isSelected 
                ? `${colorClass} text-white hover:brightness-110 border-transparent shadow-sm` 
                : 'bg-white border-gray-300 text-palette-navy hover:border-gray-400 hover:bg-gray-50/80 hover:shadow-sm'
            } px-3 py-1.5 text-sm font-medium`}
            onClick={() => toggleOption(item)}
          >
            {item}
            {isSelected && <X className="ml-1.5 h-3.5 w-3.5 inline-flex items-center" />}
          </Badge>
        )
      })}
    </div>
  )
}

export default function BrandProfilePage() {
  const { currentWorkspace, refreshData } = useWorkspace()
  const searchParams = useSearchParams()
  const { user, userProfile, updateUserProfile, refreshUserProfile } = useAuth()
  
  const [isSaving, setIsSaving] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [isFromOnboarding, setIsFromOnboarding] = useState(false)
  const [logoUrl, setLogoUrl] = useState<string | undefined>(undefined)
  const [logoPreview, setLogoPreview] = useState<string | null>(null)
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [shouldDeleteLogo, setShouldDeleteLogo] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [initialBrandProfile, setInitialBrandProfile] = useState<BrandProfile | null>(null)
  const [initialLogoUrl, setInitialLogoUrl] = useState<string | undefined>(undefined)
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false)
  const hasShownPrepopulatedToast = useRef(false)
  const [brandProfile, setBrandProfile] = useState<BrandProfile>({
    workspaceId: '',
    website: '',
    brandName: '',
    brandType: undefined,
    industry: '',
    tagline: '',
    mission: '',
    values: '',
    toneOfVoice: '',
    keyMessages: '',
    competitiveDifferentiators: '',
    contentThemes: '',
    doNotMention: '',
    branding: undefined
  })

  // Selected chips state (for other multi-select fields)
  const [selectedTones, setSelectedTones] = useState<string[]>([])
  const [selectedValues, setSelectedValues] = useState<string[]>([])
  const [selectedContentThemes, setSelectedContentThemes] = useState<string[]>([])
  const [industryOtherValue, setIndustryOtherValue] = useState<string>('')
  const [copiedHex, setCopiedHex] = useState<string | null>(null)
  
  // Input states for custom chip creation
  const [valuesInput, setValuesInput] = useState<string>('')
  const [tonesInput, setTonesInput] = useState<string>('')
  const [contentThemesInput, setContentThemesInput] = useState<string>('')
  
  // Target Audience structured fields - Chip-based (arrays)
  // Demographics
  const [selectedAgeRanges, setSelectedAgeRanges] = useState<string[]>([])
  const [audienceGender, setAudienceGender] = useState<string>('')
  const [selectedLocations, setSelectedLocations] = useState<string[]>([])
  const [audienceIncomeLevel, setAudienceIncomeLevel] = useState<string>('')
  const [audienceBusinessType, setAudienceBusinessType] = useState<string>('')
  
  // Psychographics
  const [selectedInterests, setSelectedInterests] = useState<string[]>([])
  const [selectedLifestyles, setSelectedLifestyles] = useState<string[]>([])
  
  // Pain Points & Goals
  const [audiencePainPoints, setAudiencePainPoints] = useState<string>('')
  const [audienceGoals, setAudienceGoals] = useState<string>('')
  
  // Behavior & Habits
  const [selectedBuyingMotivations, setSelectedBuyingMotivations] = useState<string[]>([])
  const [selectedDecisionStyles, setSelectedDecisionStyles] = useState<string[]>([])
  
  // Digital Behavior
  const [selectedPlatforms, setSelectedPlatforms] = useState<string[]>([])
  const [audienceInfluencers, setAudienceInfluencers] = useState<string>('')
  
  // Brand Relationship
  const [selectedBrandPerceptions, setSelectedBrandPerceptions] = useState<string[]>([])
  
  // Input states for custom chip creation
  const [locationInput, setLocationInput] = useState<string>('')
  const [interestsInput, setInterestsInput] = useState<string>('')
  const [lifestyleInput, setLifestyleInput] = useState<string>('')
  const [buyingMotivationsInput, setBuyingMotivationsInput] = useState<string>('')
  const [decisionStyleInput, setDecisionStyleInput] = useState<string>('')
  const [brandPerceptionInput, setBrandPerceptionInput] = useState<string>('')
  
  // Content Guidelines structured fields
  const [selectedContentPurposes, setSelectedContentPurposes] = useState<string[]>([])
  const [contentPurposeInput, setContentPurposeInput] = useState<string>('')
  const [selectedPostStructures, setSelectedPostStructures] = useState<string[]>([])
  const [contentFormats, setContentFormats] = useState<string[]>([])
  const [contentLength, setContentLength] = useState<string>('')
  const [postingFrequency, setPostingFrequency] = useState<string>('')

  // Calculate progress for each section
  const progress = useMemo(() => {
    // Brand Identity Section (weight: 33%)
    const brandIdentityFields = {
      brandName: (brandProfile.brandName?.trim() || '') ? 1 : 0,
      brandType: brandProfile.brandType ? 1 : 0,
      industry: (brandProfile.industry?.trim() || '') ? 1 : 0,
      mission: (brandProfile.mission?.trim() || '') ? 1 : 0,
      values: selectedValues.length > 0 ? 1 : 0,
    }
    const brandIdentityProgress = Object.values(brandIdentityFields).reduce((a, b) => a + b, 0) / Object.keys(brandIdentityFields).length

    // Target Audience Section (weight: 33%)
    const targetAudienceFields = {
      ageRange: selectedAgeRanges.length > 0 ? 1 : 0,
      location: selectedLocations.length > 0 ? 1 : 0,
      platforms: selectedPlatforms.length > 0 ? 1 : 0,
      painPoints: (audiencePainPoints?.trim() || '') ? 1 : 0,
      goals: (audienceGoals?.trim() || '') ? 1 : 0,
      interests: selectedInterests.length > 0 ? 1 : 0,
      lifestyles: selectedLifestyles.length > 0 ? 1 : 0,
      buyingMotivations: selectedBuyingMotivations.length > 0 ? 1 : 0,
    }
    const targetAudienceProgress = Object.values(targetAudienceFields).reduce((a, b) => a + b, 0) / Object.keys(targetAudienceFields).length

    // Content Guidelines Section (weight: 34%)
    const contentGuidelinesFields = {
      contentPurpose: selectedContentPurposes.length > 0 ? 1 : 0,
      toneOfVoice: selectedTones.length > 0 ? 1 : 0,
      postStructure: selectedPostStructures.length > 0 ? 1 : 0,
      contentLength: (contentLength?.trim() || '') ? 1 : 0,
      postingFrequency: (postingFrequency?.trim() || '') ? 1 : 0,
      contentThemes: selectedContentThemes.length > 0 ? 1 : 0,
      contentFormats: contentFormats.length > 0 ? 1 : 0,
    }
    const contentGuidelinesProgress = Object.values(contentGuidelinesFields).reduce((a, b) => a + b, 0) / Object.keys(contentGuidelinesFields).length

    // Overall progress (weighted average)
    const overallProgress = (brandIdentityProgress * 0.33 + targetAudienceProgress * 0.33 + contentGuidelinesProgress * 0.34)

    return {
      overall: Math.round(overallProgress * 100),
      brandIdentity: Math.round(brandIdentityProgress * 100),
      targetAudience: Math.round(targetAudienceProgress * 100),
      contentGuidelines: Math.round(contentGuidelinesProgress * 100),
    }
  }, [
    brandProfile.brandName,
    brandProfile.brandType,
    brandProfile.industry,
    brandProfile.mission,
    selectedValues,
    selectedAgeRanges,
    selectedLocations,
    selectedPlatforms,
    audiencePainPoints,
    audienceGoals,
    selectedInterests,
    selectedLifestyles,
    selectedBuyingMotivations,
    selectedContentPurposes,
    selectedTones,
    selectedPostStructures,
    contentLength,
    postingFrequency,
    selectedContentThemes,
    contentFormats,
  ])

  // Helper function to parse comma-separated values
  const parseValues = (value: string): string[] => {
    return value ? value.split(',').map(v => v.trim()).filter(v => v) : []
  }

  // Check if coming from onboarding
  useEffect(() => {
    const onboarding = searchParams.get('onboarding')
    if (onboarding === 'true') {
      setIsFromOnboarding(true)
      // Remove query param from URL
      const newUrl = new URL(window.location.href)
      newUrl.searchParams.delete('onboarding')
      window.history.replaceState({}, '', newUrl.pathname + newUrl.search)
    }
  }, [searchParams])

  // Update chip selections when brand profile changes
  useEffect(() => {
    setSelectedTones(parseValues(brandProfile.toneOfVoice))
    setSelectedValues(parseValues(brandProfile.values))
    setSelectedContentThemes(parseValues(brandProfile.contentThemes))
    
    // Only set industryOtherValue if industry is actually "Other" or a custom value not in options
    // If it's a valid option, clear the other value
    if (brandProfile.industry === 'Other') {
      // Keep existing other value or empty string
      if (!industryOtherValue) {
        setIndustryOtherValue('')
      }
    } else if (brandProfile.industry && !INDUSTRY_OPTIONS.includes(brandProfile.industry)) {
      // Custom value not in options - set it as the other value
      setIndustryOtherValue(brandProfile.industry)
    } else {
      // Valid option selected - clear other value
      setIndustryOtherValue('')
    }
  }, [brandProfile.toneOfVoice, brandProfile.values, brandProfile.contentThemes, brandProfile.industry, industryOtherValue])

  useEffect(() => {
    const loadBrandProfile = async () => {
      if (!currentWorkspace) return
      
      // Reset toast flag when workspace changes (localStorage is workspace-specific via the key)
      hasShownPrepopulatedToast.current = false
      
      setIsLoading(true)
      
      // Reset brand profile state to default values first
      setBrandProfile({
        workspaceId: currentWorkspace.id,
        website: '',
        brandName: '',
        brandType: undefined,
        industry: '',
        tagline: '',
        mission: '',
        values: '',
        toneOfVoice: '',
        keyMessages: '',
        competitiveDifferentiators: '',
        contentThemes: '',
        doNotMention: '',
        branding: undefined
      })
      
      try {
        // Load brand profile from standalone collection
        const brandProfileDoc = await DatabaseService.getDoc(
          `brand_profiles/${currentWorkspace.id}`
        )
        
        let loadedProfile: BrandProfile
        
        if (brandProfileDoc.exists()) {
          loadedProfile = brandProfileDoc.data() as BrandProfile
        } else {
          // Initialize with workspace name if no profile exists
          loadedProfile = {
            workspaceId: currentWorkspace.id,
            website: '',
            brandName: currentWorkspace.name || '',
            brandType: undefined,
            industry: '',
            tagline: '',
            mission: '',
            values: '',
            toneOfVoice: '',
            keyMessages: '',
            competitiveDifferentiators: '',
            contentThemes: '',
            doNotMention: '',
            branding: undefined
          }
        }
        
        setBrandProfile(loadedProfile)

        // Load target audience data from individual fields
        if (loadedProfile.targetAudienceFields) {
          const audienceFields = loadedProfile.targetAudienceFields;
          
          // Demographics
          setSelectedAgeRanges(Array.isArray(audienceFields.ageRange) ? audienceFields.ageRange : [])
          setAudienceGender(audienceFields.gender || '')
          setSelectedLocations(Array.isArray(audienceFields.location) ? audienceFields.location : [])
          setAudienceIncomeLevel(audienceFields.incomeLevel || '')
          setAudienceBusinessType(audienceFields.businessType || '')
          
          // Psychographics
          setSelectedInterests(Array.isArray(audienceFields.interests) ? audienceFields.interests : [])
          setSelectedLifestyles(Array.isArray(audienceFields.lifestyle) ? audienceFields.lifestyle : [])
          
          // Pain Points & Goals
          setAudiencePainPoints(audienceFields.painPoints || '')
          setAudienceGoals(audienceFields.goals || '')
          
          // Behavior & Habits
          setSelectedBuyingMotivations(Array.isArray(audienceFields.buyingMotivations) ? audienceFields.buyingMotivations : [])
          setSelectedDecisionStyles(Array.isArray(audienceFields.decisionStyle) ? audienceFields.decisionStyle : [])
          
          // Digital Behavior
          setSelectedPlatforms(Array.isArray(audienceFields.favoritePlatforms) ? audienceFields.favoritePlatforms : [])
          setAudienceInfluencers(audienceFields.influencers || '')
          
          // Brand Relationship
          setSelectedBrandPerceptions(Array.isArray(audienceFields.brandPerception) ? audienceFields.brandPerception : [])
        }

        // Parse content guidelines if stored as structured data
        // First check the new contentGuidelines field, then fall back to competitiveDifferentiators for backward compatibility
        const contentGuidelinesSource = loadedProfile.contentGuidelines || loadedProfile.competitiveDifferentiators
        if (contentGuidelinesSource) {
          try {
            const parsed = JSON.parse(contentGuidelinesSource)
            if (typeof parsed === 'object' && parsed !== null && Array.isArray(parsed.formats)) {
              // It's our structured content guidelines data
              setSelectedContentPurposes(Array.isArray(parsed.contentPurpose) ? parsed.contentPurpose : (parsed.contentPurpose ? parsed.contentPurpose.split(',').map((p: string) => p.trim()) : []))
              setSelectedPostStructures(Array.isArray(parsed.postStructure) ? parsed.postStructure : (parsed.postStructure ? parsed.postStructure.split(',').map((p: string) => p.trim()) : []))
              setContentFormats(parsed.formats || [])
              setContentLength(Array.isArray(parsed.length) ? (parsed.length[0] || '') : (parsed.length || ''))
              setPostingFrequency(Array.isArray(parsed.postingFrequency) ? (parsed.postingFrequency[0] || '') : (parsed.postingFrequency || ''))
              
              // If we loaded from competitiveDifferentiators, migrate it to contentGuidelines
              if (loadedProfile.competitiveDifferentiators && !loadedProfile.contentGuidelines) {
                // This will be saved on next save, migrating the data
              }
            }
          } catch {
            // If not JSON, it's plain text - only treat as content guidelines if it's in contentGuidelines field
            // If it's in competitiveDifferentiators and not JSON, it's the "What Makes You Unique?" text
          }
        }

        // Load workspace logo, or use extracted logo from branding if available
        if (currentWorkspace.logoUrl) {
          setLogoUrl(currentWorkspace.logoUrl)
          setLogoPreview(currentWorkspace.logoUrl)
          setInitialLogoUrl(currentWorkspace.logoUrl)
        } else if (loadedProfile.branding?.logo) {
          // Use extracted logo from branding if workspace logo doesn't exist
          setLogoUrl(loadedProfile.branding.logo)
          setLogoPreview(loadedProfile.branding.logo)
          setInitialLogoUrl(loadedProfile.branding.logo)
        } else {
          setInitialLogoUrl(undefined)
        }

        // Store initial state for change detection (use the loaded profile)
        setInitialBrandProfile({ ...loadedProfile })
        setHasUnsavedChanges(false)
        
        // Check if profile was prepopulated (has extracted data)
        const hasExtractedData = 
          loadedProfile.brandName ||
          loadedProfile.branding?.logo ||
          loadedProfile.branding?.colors ||
          loadedProfile.branding?.fonts ||
          loadedProfile.tagline ||
          loadedProfile.mission ||
          loadedProfile.targetAudienceFields ||
          loadedProfile.industry;
        
        // Check if coming from onboarding (check searchParams directly to avoid timing issues)
        const comingFromOnboarding = searchParams.get('onboarding') === 'true' || isFromOnboarding;
        
        // Check if we've already shown the toast for this workspace (persist across refreshes)
        const toastKey = `prepopulated_toast_shown_${currentWorkspace.id}`;
        const hasShownBefore = typeof window !== 'undefined' && localStorage.getItem(toastKey) === 'true';
        
        // Show toast notification only once after initial prepopulation (not on every save or refresh)
        if (!hasShownBefore && (comingFromOnboarding || hasExtractedData)) {
          toast.info('Brand information has been prepopulated. Please double-check all fields and fill in any missing information.', {
            duration: 6000,
          })
          // Mark as shown in localStorage so it doesn't show again on refresh
          if (typeof window !== 'undefined') {
            localStorage.setItem(toastKey, 'true');
          }
          hasShownPrepopulatedToast.current = true
        }
      } catch (error) {
        console.error('Error loading brand profile:', error)
        toast.error('Failed to load brand DNA')
      } finally {
        setIsLoading(false)
      }
    }

    loadBrandProfile()
  }, [currentWorkspace, isFromOnboarding, searchParams])

  // Reset state when workspace becomes null (cleanup effect)
  useEffect(() => {
    if (!currentWorkspace) {
      setBrandProfile({
        workspaceId: '',
        website: '',
        brandName: '',
        brandType: undefined,
        industry: '',
        tagline: '',
        mission: '',
        values: '',
        toneOfVoice: '',
        brandPersonality: '',
        keyMessages: '',
        competitiveDifferentiators: '',
        contentThemes: '',
        doNotMention: '',
        branding: undefined
      })
      setIsLoading(false)
    }
  }, [currentWorkspace])

  const handleChange = (field: keyof BrandProfile, value: string) => {
    setBrandProfile(prev => ({
      ...prev,
      [field]: value
    }))
    // Mark as having unsaved changes
    setHasUnsavedChanges(true)
  }

  // Check for unsaved changes whenever brand profile, logo, or file selection changes
  useEffect(() => {
    if (!initialBrandProfile) return

    // Check if brand profile has changed
    const profileChanged = Object.keys(brandProfile).some(key => {
      const field = key as keyof BrandProfile
      return brandProfile[field] !== initialBrandProfile[field]
    })

    // Check if audience fields have changed (by comparing the combined JSON)
    const currentAudienceData = JSON.stringify({
      // Demographics
      ageRange: selectedAgeRanges,
      gender: audienceGender,
      location: selectedLocations,
      incomeLevel: audienceIncomeLevel,
      businessType: audienceBusinessType,
      
        // Psychographics
        interests: selectedInterests,
        lifestyle: selectedLifestyles,
      
      // Pain Points & Goals
      painPoints: audiencePainPoints,
      goals: audienceGoals,
      
      // Behavior & Habits
      buyingMotivations: selectedBuyingMotivations,
      decisionStyle: selectedDecisionStyles,
      
      // Digital Behavior
      favoritePlatforms: selectedPlatforms,
      influencers: audienceInfluencers,
      
        // Brand Relationship
        brandPerception: selectedBrandPerceptions
    })
    const initialAudienceData = initialBrandProfile.targetAudienceFields 
      ? JSON.stringify(initialBrandProfile.targetAudienceFields)
      : ''
    const audienceChanged = currentAudienceData !== initialAudienceData

    // Check if content guidelines fields have changed
    const currentContentGuidelinesData = JSON.stringify({
      formats: contentFormats,
      length: contentLength,
      postingFrequency: postingFrequency,
      contentPurpose: selectedContentPurposes,
      postStructure: selectedPostStructures
    })
    const contentGuidelinesChanged = currentContentGuidelinesData !== (initialBrandProfile.contentGuidelines || '')

    // Check if logo has changed
    const logoChanged = (logoPreview !== null && logoPreview !== initialLogoUrl) || 
                       (selectedFile !== null) || 
                       (shouldDeleteLogo && initialLogoUrl !== undefined)

    setHasUnsavedChanges(profileChanged || audienceChanged || contentGuidelinesChanged || logoChanged)
  }, [brandProfile, logoPreview, selectedFile, shouldDeleteLogo, initialBrandProfile, initialLogoUrl, selectedAgeRanges, audienceGender, selectedLocations, audienceIncomeLevel, audienceBusinessType, selectedInterests, selectedLifestyles, audiencePainPoints, audienceGoals, selectedBuyingMotivations, selectedDecisionStyles, selectedPlatforms, audienceInfluencers, selectedBrandPerceptions, selectedContentPurposes, selectedPostStructures, contentFormats, contentLength, postingFrequency])

  // Handler for industry dropdown
  const handleIndustryChange = (value: string) => {
    if (value === 'Other') {
      // If switching to Other, keep the existing custom value if it exists
      if (industryOtherValue) {
        handleChange('industry', industryOtherValue)
      } else {
        handleChange('industry', 'Other')
      }
    } else {
      // Clear the "Other" input value when selecting a standard option
      setIndustryOtherValue('')
      handleChange('industry', value)
    }
  }

  // Handler for "Other" industry input
  const handleIndustryOtherChange = (value: string) => {
    setIndustryOtherValue(value)
    handleChange('industry', value)
  }

  // Handlers for chip selections
  // Maximum chip selections limit
  const MAX_CHIP_SELECTIONS = 5

  const handleTonesChipsChange = (selected: string[]) => {
    // Limit to 5 selections
    const limited = selected.slice(0, MAX_CHIP_SELECTIONS)
    setSelectedTones(limited)
    handleChange('toneOfVoice', limited.join(', '))
    if (selected.length > MAX_CHIP_SELECTIONS) {
      toast.error('Maximum of 5 selections allowed')
    }
  }

  const handleValuesChipsChange = (selected: string[]) => {
    // Limit to 5 selections
    const limited = selected.slice(0, MAX_CHIP_SELECTIONS)
    setSelectedValues(limited)
    handleChange('values', limited.join(', '))
    if (selected.length > MAX_CHIP_SELECTIONS) {
      toast.error('Maximum of 5 selections allowed')
    }
  }

  const handleContentPurposesChipsChange = (selected: string[]) => {
    const limited = selected.slice(0, MAX_CHIP_SELECTIONS)
    setSelectedContentPurposes(limited)
    setHasUnsavedChanges(true)
    if (selected.length > MAX_CHIP_SELECTIONS) {
      toast.error('Maximum of 5 selections allowed')
    }
  }

  const handlePostStructuresChipsChange = (selected: string[]) => {
    const MAX_POST_STRUCTURE_SELECTIONS = 3
    const limited = selected.slice(0, MAX_POST_STRUCTURE_SELECTIONS)
    setSelectedPostStructures(limited)
    setHasUnsavedChanges(true)
    if (selected.length > MAX_POST_STRUCTURE_SELECTIONS) {
      toast.error('Maximum of 3 selections allowed')
    }
  }

  const handleContentThemesChipsChange = (selected: string[]) => {
    // Limit to 5 selections
    const limited = selected.slice(0, MAX_CHIP_SELECTIONS)
    setSelectedContentThemes(limited)
    handleChange('contentThemes', limited.join(', '))
    if (selected.length > MAX_CHIP_SELECTIONS) {
      toast.error('Maximum of 5 selections allowed')
    }
  }

  // Handle adding custom chips via Enter key (with 5 selection limit)
  const handleAddValueChip = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && valuesInput.trim()) {
      e.preventDefault()
      const newValue = valuesInput.trim()
      if (!selectedValues.includes(newValue) && selectedValues.length < MAX_CHIP_SELECTIONS) {
        const updated = [...selectedValues, newValue]
        setSelectedValues(updated)
        handleChange('values', updated.join(', '))
        setValuesInput('')
      } else if (selectedValues.length >= MAX_CHIP_SELECTIONS) {
        toast.error('Maximum of 5 selections allowed')
        setValuesInput('')
      } else {
        setValuesInput('')
      }
    }
  }

  const handleAddToneChip = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && tonesInput.trim()) {
      e.preventDefault()
      const newTone = tonesInput.trim()
      if (!selectedTones.includes(newTone) && selectedTones.length < MAX_CHIP_SELECTIONS) {
        const updated = [...selectedTones, newTone]
        setSelectedTones(updated)
        handleChange('toneOfVoice', updated.join(', '))
        setTonesInput('')
      } else if (selectedTones.length >= MAX_CHIP_SELECTIONS) {
        toast.error('Maximum of 5 selections allowed')
        setTonesInput('')
      } else {
        setTonesInput('')
      }
    }
  }

  const handleAddContentThemeChip = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && contentThemesInput.trim()) {
      e.preventDefault()
      const newTheme = contentThemesInput.trim()
      if (!selectedContentThemes.includes(newTheme) && selectedContentThemes.length < MAX_CHIP_SELECTIONS) {
        const updated = [...selectedContentThemes, newTheme]
        setSelectedContentThemes(updated)
        handleChange('contentThemes', updated.join(', '))
        setContentThemesInput('')
      } else if (selectedContentThemes.length >= MAX_CHIP_SELECTIONS) {
        toast.error('Maximum of 5 selections allowed')
        setContentThemesInput('')
      } else {
        setContentThemesInput('')
      }
    }
  }

  // Generic handler for chip-based audience fields
  const createChipHandler = (
    selected: string[],
    setSelected: (value: string[]) => void,
    input: string,
    setInput: (value: string) => void
  ) => {
    return (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter' && input.trim()) {
        e.preventDefault()
        const newItem = input.trim()
        if (!selected.includes(newItem) && selected.length < MAX_CHIP_SELECTIONS) {
          const updated = [...selected, newItem]
          setSelected(updated)
          setHasUnsavedChanges(true)
          setInput('')
        } else if (selected.length >= MAX_CHIP_SELECTIONS) {
          toast.error('Maximum of 5 selections allowed')
          setInput('')
        } else {
          setInput('')
        }
      }
    }
  }

  // Handlers for audience chip fields
  const handleAgeRangeChipsChange = (selected: string[]) => {
    // Check if "All ages" was just clicked (is in new selection but wasn't in previous)
    const wasAllAgesSelected = selectedAgeRanges.includes('All ages')
    const isAllAgesSelected = selected.includes('All ages')
    
    // If "All ages" is being newly selected (clicked when other options are selected)
    if (isAllAgesSelected && !wasAllAgesSelected) {
      // Deselect all others and keep only "All ages"
      setSelectedAgeRanges(['All ages'])
    } else if (isAllAgesSelected && wasAllAgesSelected && selected.length > 1) {
      // If "All ages" was already selected and user selected another option, deselect "All ages"
      const withoutAllAges = selected.filter(item => item !== 'All ages')
      const limited = withoutAllAges.slice(0, MAX_CHIP_SELECTIONS)
      setSelectedAgeRanges(limited)
      if (withoutAllAges.length > MAX_CHIP_SELECTIONS) {
        toast.error('Maximum of 5 selections allowed')
      }
    } else if (isAllAgesSelected && selected.length === 1) {
      // "All ages" is selected alone
      setSelectedAgeRanges(['All ages'])
    } else {
      // Normal selection without "All ages"
      const limited = selected.slice(0, MAX_CHIP_SELECTIONS)
      setSelectedAgeRanges(limited)
      if (selected.length > MAX_CHIP_SELECTIONS) {
        toast.error('Maximum of 5 selections allowed')
      }
    }
    setHasUnsavedChanges(true)
  }


  const handleLocationChipsChange = (selected: string[]) => {
    // Check if "Global" was just clicked (is in new selection but wasn't in previous)
    const wasGlobalSelected = selectedLocations.includes('Global')
    const isGlobalSelected = selected.includes('Global')
    
    // If "Global" is being newly selected (clicked when other options are selected)
    if (isGlobalSelected && !wasGlobalSelected) {
      // Deselect all others and keep only "Global"
      setSelectedLocations(['Global'])
    } else if (isGlobalSelected && wasGlobalSelected && selected.length > 1) {
      // If "Global" was already selected and user selected another option, deselect "Global"
      const withoutGlobal = selected.filter(item => item !== 'Global')
      const limited = withoutGlobal.slice(0, MAX_CHIP_SELECTIONS)
      setSelectedLocations(limited)
      if (withoutGlobal.length > MAX_CHIP_SELECTIONS) {
        toast.error('Maximum of 5 selections allowed')
      }
    } else if (isGlobalSelected && selected.length === 1) {
      // "Global" is selected alone
      setSelectedLocations(['Global'])
    } else {
      // Normal selection without "Global"
      const limited = selected.slice(0, MAX_CHIP_SELECTIONS)
      setSelectedLocations(limited)
      if (selected.length > MAX_CHIP_SELECTIONS) {
        toast.error('Maximum of 5 selections allowed')
      }
    }
    setHasUnsavedChanges(true)
  }

  const handleInterestsChipsChange = (selected: string[]) => {
    const limited = selected.slice(0, MAX_CHIP_SELECTIONS)
    setSelectedInterests(limited)
    setHasUnsavedChanges(true)
    if (selected.length > MAX_CHIP_SELECTIONS) {
      toast.error('Maximum of 5 selections allowed')
    }
  }

  const handleLifestylesChipsChange = (selected: string[]) => {
    const limited = selected.slice(0, MAX_CHIP_SELECTIONS)
    setSelectedLifestyles(limited)
    setHasUnsavedChanges(true)
    if (selected.length > MAX_CHIP_SELECTIONS) {
      toast.error('Maximum of 5 selections allowed')
    }
  }

  const handleBuyingMotivationsChipsChange = (selected: string[]) => {
    const limited = selected.slice(0, MAX_CHIP_SELECTIONS)
    setSelectedBuyingMotivations(limited)
    setHasUnsavedChanges(true)
    if (selected.length > MAX_CHIP_SELECTIONS) {
      toast.error('Maximum of 5 selections allowed')
    }
  }

  const handleDecisionStylesChipsChange = (selected: string[]) => {
    const limited = selected.slice(0, MAX_CHIP_SELECTIONS)
    setSelectedDecisionStyles(limited)
    setHasUnsavedChanges(true)
    if (selected.length > MAX_CHIP_SELECTIONS) {
      toast.error('Maximum of 5 selections allowed')
    }
  }


  const handlePlatformsChipsChange = (selected: string[]) => {
    // No limit - allow all platforms to be selected
    setSelectedPlatforms(selected)
    setHasUnsavedChanges(true)
  }

  const handleBrandPerceptionsChipsChange = (selected: string[]) => {
    const limited = selected.slice(0, MAX_CHIP_SELECTIONS)
    setSelectedBrandPerceptions(limited)
    setHasUnsavedChanges(true)
    if (selected.length > MAX_CHIP_SELECTIONS) {
      toast.error('Maximum of 5 selections allowed')
    }
  }

  // Enter key handlers for custom chips
  const handleAddLocationChip = createChipHandler(selectedLocations, setSelectedLocations, locationInput, setLocationInput)
  const handleAddInterestsChip = createChipHandler(selectedInterests, setSelectedInterests, interestsInput, setInterestsInput)
  const handleAddLifestyleChip = createChipHandler(selectedLifestyles, setSelectedLifestyles, lifestyleInput, setLifestyleInput)
  const handleAddBuyingMotivationsChip = createChipHandler(selectedBuyingMotivations, setSelectedBuyingMotivations, buyingMotivationsInput, setBuyingMotivationsInput)
  const handleAddDecisionStyleChip = createChipHandler(selectedDecisionStyles, setSelectedDecisionStyles, decisionStyleInput, setDecisionStyleInput)
  const handleAddBrandPerceptionChip = createChipHandler(selectedBrandPerceptions, setSelectedBrandPerceptions, brandPerceptionInput, setBrandPerceptionInput)
  const handleAddContentPurposeChip = createChipHandler(selectedContentPurposes, setSelectedContentPurposes, contentPurposeInput, setContentPurposeInput)

  const handleCopyHex = async (hexCode: string) => {
    try {
      await navigator.clipboard.writeText(hexCode)
      setCopiedHex(hexCode)
      toast.success(`Copied ${hexCode} to clipboard`)
      setTimeout(() => setCopiedHex(null), 2000)
    } catch {
      toast.error('Failed to copy hex code')
    }
  }


  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    // Validate file type
    if (!file.type.startsWith('image/')) {
      toast.error('Please select an image file')
      return
    }

    // Validate file size (max 5MB)
    if (file.size > 5 * 1024 * 1024) {
      toast.error('Image size must be less than 5MB')
      return
    }

    setSelectedFile(file)
    setShouldDeleteLogo(false)
    
    // Create preview
    const reader = new FileReader()
    reader.onloadend = () => {
      setLogoPreview(reader.result as string)
    }
    reader.readAsDataURL(file)
  }

  const handleSave = async () => {
    if (!currentWorkspace) return

    // Validate required fields (logo is optional but recommended for AI content)
    if (!brandProfile.brandName?.trim()) {
      toast.error('Brand name is required')
      return
    }

    setIsSaving(true)
    try {
      // Handle logo upload/removal
      if (shouldDeleteLogo && logoUrl) {
        // Delete from storage
        await StorageService.deleteWorkspaceLogo(logoUrl)
        // Update workspace to remove logo
        await DatabaseService.updateWorkspace(currentWorkspace.id, {
          logoUrl: ''
        })
        setLogoUrl(undefined)
        setShouldDeleteLogo(false)
      } else if (selectedFile) {
        // Delete old logo if it exists
        if (logoUrl) {
          await StorageService.deleteWorkspaceLogo(logoUrl)
        }
        
        // Upload new logo
        const newLogoUrl = await StorageService.uploadWorkspaceLogo(currentWorkspace.id, selectedFile)
        
        // Update workspace with new logo URL
        await DatabaseService.updateWorkspace(currentWorkspace.id, {
          logoUrl: newLogoUrl
        })
        
        setLogoUrl(newLogoUrl)
        setLogoPreview(newLogoUrl)
        setSelectedFile(null)
      }

      // Combine structured audience fields into individual fields (not JSON string)
      const targetAudienceFields = {
        // Demographics
        ageRange: selectedAgeRanges,
        gender: audienceGender || undefined,
        location: selectedLocations,
        incomeLevel: audienceIncomeLevel || undefined,
        businessType: audienceBusinessType || undefined,
        
        // Psychographics
        interests: selectedInterests,
        lifestyle: selectedLifestyles,
        
        // Pain Points & Goals
        painPoints: audiencePainPoints || undefined,
        goals: audienceGoals || undefined,
        
        // Behavior & Habits
        buyingMotivations: selectedBuyingMotivations,
        decisionStyle: selectedDecisionStyles,
        
        // Digital Behavior
        favoritePlatforms: selectedPlatforms,
        influencers: audienceInfluencers || undefined,
        
        // Brand Relationship
        brandPerception: selectedBrandPerceptions
      }
      
      // Combine structured content guidelines into JSON
      const contentGuidelinesData = {
        formats: contentFormats,
        length: contentLength,
        postingFrequency: postingFrequency,
        contentPurpose: selectedContentPurposes,
        postStructure: selectedPostStructures
      }

      // Clean targetAudienceFields - remove undefined values (Firebase doesn't allow undefined)
      const cleanedTargetAudienceFields = Object.fromEntries(
        Object.entries(targetAudienceFields).filter(([, value]) => value !== undefined)
      ) as typeof targetAudienceFields;
      
      // Save brand profile to standalone collection with individual target audience fields
      const profileToSave = {
        ...brandProfile,
        targetAudienceFields: Object.keys(cleanedTargetAudienceFields).length > 0 ? cleanedTargetAudienceFields : undefined,
        contentGuidelines: JSON.stringify(contentGuidelinesData)
      }
      
      // Remove any undefined values from the entire profile before saving
      const cleanedProfile = Object.fromEntries(
        Object.entries(profileToSave).filter(([, value]) => value !== undefined)
      )
      
      // Migration: If competitiveDifferentiators contains JSON (old format), clear it
      // Only clear if it's actually JSON content guidelines, not user text
      if (cleanedProfile.competitiveDifferentiators) {
        try {
          const parsed = JSON.parse(cleanedProfile.competitiveDifferentiators as string)
          if (typeof parsed === 'object' && parsed !== null && Array.isArray(parsed.formats)) {
            // It's old content guidelines data - clear it since we're moving to contentGuidelines
            cleanedProfile.competitiveDifferentiators = ''
          }
        } catch {
          // Not JSON, so it's user text for "What Makes You Unique?" - keep it
        }
      }
      
      await DatabaseService.setDoc(
        `brand_profiles/${currentWorkspace.id}`,
        cleanedProfile as unknown as Record<string, unknown>
      )
      
      // Update initial state to reflect saved data
      setInitialBrandProfile({
        ...cleanedProfile,
        branding: brandProfile.branding
      } as BrandProfile)
      
      // Trigger document import to Discovery Engine
      try {
        const importResponse = await fetch('/api/import-documents', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
        })

        if (!importResponse.ok) {
          const errorData = await importResponse.json()
          console.warn('Document import failed:', errorData.message)
          // Don't fail the entire save operation if import fails
        } else {
          console.log('Document import completed successfully')
        }
      } catch (importError) {
        console.warn('Document import error:', importError)
        // Don't fail the entire save operation if import fails
      }
      
      toast.success('Brand DNA saved successfully!')
      
      // If coming from onboarding, complete the onboarding flow
      // Note: onboardingCompleted may already be true if set during payment setup,
      // but we still need to clean up and redirect
      if (isFromOnboarding && user?.uid) {
        try {
          // Only set onboardingCompleted if it's not already true
          // (it may have been set during payment setup)
          if (!userProfile?.onboardingCompleted) {
            await updateUserProfile({
              onboardingCompleted: true
            } as UserProfileUpdate)
            
            await refreshUserProfile()
          }
          
          // Clean up onboarding localStorage
          if (typeof window !== 'undefined') {
            localStorage.removeItem('antwork_tour_completed')
            if (user.uid) {
              localStorage.removeItem(`onboarding_workspace_id_${user.uid}`)
              localStorage.removeItem(`is_onboarding_${user.uid}`)
            }
            // Clear old non-scoped keys
            localStorage.removeItem('onboarding_workspace_id')
            localStorage.removeItem('is_onboarding')
          }
          
          // Onboarding is complete - user stays on brand profile page
          // No redirect or welcome message since user is already in the app
          setIsFromOnboarding(false)
          return
        } catch (onboardingError) {
          console.error('[Brand DNA] Error completing onboarding:', onboardingError)
          // Continue with normal save flow even if onboarding completion fails
        }
      }
      
      // Refresh workspace data to update logo in context
      await refreshData()

      // Update initial state to reflect saved changes
      setInitialBrandProfile({ ...brandProfile })
      if (logoPreview) {
        setInitialLogoUrl(logoPreview)
        setLogoUrl(logoPreview)
      } else if (shouldDeleteLogo) {
        setInitialLogoUrl(undefined)
        setLogoUrl(undefined)
      }
      
      // Reset file selection state
      setSelectedFile(null)
      setShouldDeleteLogo(false)
      setHasUnsavedChanges(false)
      setIsFromOnboarding(false)
    } catch (error) {
      console.error('Error saving brand profile:', error)
      toast.error('Failed to save brand DNA')
    } finally {
      setIsSaving(false)
    }
  }

  if (!currentWorkspace || isLoading) {
    return (
      <div className="flex items-center justify-center h-full">
        <BrandedLoading />
      </div>
    )
  }

  return (
    <div className="flex-1 overflow-auto p-6 bg-sidebar relative">
      {/* Vertical Progress Bar - Fixed on Right Side */}
      <div className="fixed right-8 top-0 bottom-24 w-20 flex items-center justify-center z-40 pointer-events-none">
        <div className="flex flex-col items-center gap-3 h-full py-6">
          {/* Progress Percentage */}
          <div className="flex flex-col items-center gap-1 mb-2 mt-4 bg-white/80 backdrop-blur-sm rounded-lg px-3 py-2 shadow-sm border border-gray-200/50">
            <div className="text-2xl font-bold text-palette-navy">{progress.overall}%</div>
            <div className="text-xs text-gray-600 font-medium">Complete</div>
          </div>

          {/* Progress Bar - Larger height */}
          <div className="h-[calc(100vh-280px)] max-h-[700px] w-4 bg-gray-200/70 rounded-full relative overflow-hidden shadow-inner border border-gray-300/30">
            <div 
              className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-green-600 via-green-500 to-green-400 rounded-full transition-all duration-500 ease-out shadow-md"
              style={{ height: `${progress.overall}%` }}
            />
          </div>

          {/* Section Status with Labels - Positioned higher */}
          <div className="flex flex-col items-center gap-2.5 mt-4">
            <div className="flex items-center gap-2 bg-white/80 backdrop-blur-sm rounded-lg px-2 py-1.5 shadow-sm border border-gray-200/50">
              <div className={`w-2.5 h-2.5 rounded-full transition-all duration-300 ${progress.brandIdentity === 100 ? 'bg-blue-500 shadow-sm' : progress.brandIdentity > 0 ? 'bg-blue-300' : 'bg-gray-300'}`} />
              <div className="text-[10px] font-medium text-gray-700 min-w-[50px]">
                Identity <span className="text-gray-500">({progress.brandIdentity}%)</span>
              </div>
            </div>
            <div className="flex items-center gap-2 bg-white/80 backdrop-blur-sm rounded-lg px-2 py-1.5 shadow-sm border border-gray-200/50">
              <div className={`w-2.5 h-2.5 rounded-full transition-all duration-300 ${progress.targetAudience === 100 ? 'bg-green-500 shadow-sm' : progress.targetAudience > 0 ? 'bg-green-300' : 'bg-gray-300'}`} />
              <div className="text-[10px] font-medium text-gray-700 min-w-[50px]">
                Audience <span className="text-gray-500">({progress.targetAudience}%)</span>
              </div>
            </div>
            <div className="flex items-center gap-2 bg-white/80 backdrop-blur-sm rounded-lg px-2 py-1.5 shadow-sm border border-gray-200/50">
              <div className={`w-2.5 h-2.5 rounded-full transition-all duration-300 ${progress.contentGuidelines === 100 ? 'bg-purple-500 shadow-sm' : progress.contentGuidelines > 0 ? 'bg-purple-300' : 'bg-gray-300'}`} />
              <div className="text-[10px] font-medium text-gray-700 min-w-[50px]">
                Content <span className="text-gray-500">({progress.contentGuidelines}%)</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto space-y-8 pr-24">
        {/* Single Column Layout */}
        <div className="space-y-8">
          {/* Brand Identity */}
          <div className="space-y-5">
            <div className="flex items-center gap-3 pb-2 border-b border-gray-200/60">
              <div className="w-9 h-9 bg-gradient-to-br from-red-500 to-red-600 rounded-lg flex items-center justify-center">
                <Heart className="h-5 w-5 text-white" />
                </div>
                <div>
                <h3 className="text-palette-navy text-lg font-semibold">Brand Identity</h3>
                <p className="text-xs text-gray-500 mt-0.5">What your brand stands for</p>
                </div>
              </div>
            <div className="space-y-5">
              {/* Brand Logo */}
              {brandProfile.branding && (
              <div className="space-y-2.5">
                <Label className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                    <ImageIcon className="h-4 w-4 text-indigo-500" />
                  Brand Logo
                </Label>
                <div className="flex items-center gap-4">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleFileSelect}
                    className="hidden"
                    id="brand-logo-upload"
                  />
                  <div 
                    className="relative cursor-pointer group"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    {logoPreview ? (
                    <div className="relative w-24 h-24 rounded-lg overflow-hidden bg-white shadow-md hover:shadow-lg transition-all group-hover:opacity-90">
                        {/* Use regular img for external URLs (from brand extraction), Next.js Image for Firebase Storage */}
                        {(() => {
                          // Check if it's a Firebase Storage URL (already configured in next.config)
                          const isFirebaseStorage = logoPreview.includes('firebasestorage.googleapis.com');
                          if (isFirebaseStorage) {
                            // Firebase Storage URL - use Next.js Image
                            return (
                              <Image
                                src={logoPreview}
                                alt="Brand logo"
                                fill
                                className="object-contain"
                              />
                            );
                          } else {
                            // External URL (from brand extraction) - use Next.js Image with unoptimized for external URLs
                            return (
                              <Image
                                src={logoPreview}
                                alt="Brand logo"
                                fill
                                className="object-contain"
                                unoptimized
                                onError={(e) => {
                                  // Fallback if image fails to load
                                  const target = e.target as HTMLImageElement;
                                  target.style.display = 'none';
                                }}
                              />
                            );
                          }
                        })()}
                        <div className="absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-colors flex items-center justify-center">
                          <Camera className="w-6 h-6 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                        </div>
                      </div>
                    ) : (
                    <Avatar className="w-24 h-24 border border-gray-300/50 hover:border-gray-400/70 transition-colors cursor-pointer shadow-sm bg-white">
                      <AvatarFallback className="bg-white text-gray-400 hover:text-gray-500 border border-dashed border-gray-300/50">
                          <Camera className="w-8 h-8" />
                        </AvatarFallback>
                      </Avatar>
                    )}
                  </div>
                </div>
                <p className="text-xs text-gray-500">
                  Click to upload. Square image, max 5MB, PNG or JPG.
                </p>
              </div>
              )}

              {/* Text-based Questions */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {/* Website URL */}
                <div className="space-y-2.5">
                  <Label htmlFor="website" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                    <Globe className="h-4 w-4 text-blue-500" />
                    Website URL
                    <Badge variant="outline" className="ml-auto text-xs bg-white/50 text-gray-500 border-gray-200/50 font-normal">
                      Optional
                    </Badge>
                  </Label>
                  <Input
                    id="website"
                    type="url"
                    value={brandProfile.website}
                    onChange={(e) => handleChange('website', e.target.value)}
                    placeholder="https://www.yourwebsite.com"
                    className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 placeholder:text-gray-400 transition-all shadow-sm"
                  />
                </div>

                {/* Brand Name */}
                <div className="space-y-2.5">
                  <Label htmlFor="brandName" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                    <Building2 className="h-4 w-4 text-purple-500" />
                    Brand Name
                  </Label>
                  <Input
                    id="brandName"
                    value={brandProfile.brandName}
                    onChange={(e) => handleChange('brandName', e.target.value)}
                    placeholder="e.g., Acme Corp"
                    className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20 placeholder:text-gray-400 transition-all shadow-sm"
                  />
                </div>

                {/* Brand Type */}
                <div className="space-y-2.5">
                  <Label htmlFor="brandType" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                    <User className="h-4 w-4 text-blue-500" />
                    Brand Type
                  </Label>
                  <Select
                    value={brandProfile.brandType || ''}
                    onValueChange={(value) => handleChange('brandType', value)}
                  >
                    <SelectTrigger className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 shadow-sm transition-all">
                      <SelectValue placeholder="Select brand type" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="personal">Personal</SelectItem>
                      <SelectItem value="business">Business</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* Industry */}
                <div className="space-y-2.5">
                  <Label htmlFor="industry" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                    <Briefcase className="h-4 w-4 text-green-500" />
                    Industry
                  </Label>
                  <Select
                    value={INDUSTRY_OPTIONS.includes(brandProfile.industry) ? brandProfile.industry : brandProfile.industry ? 'Other' : ''}
                    onValueChange={handleIndustryChange}
                  >
                    <SelectTrigger className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-green-500 focus:ring-2 focus:ring-green-500/20 shadow-sm transition-all">
                      <SelectValue placeholder="Select your industry" />
                    </SelectTrigger>
                    <SelectContent>
                      {INDUSTRY_OPTIONS.map((option) => (
                        <SelectItem key={option} value={option}>
                          {option}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {/* Only show "Other" input when "Other" is selected OR when there's a custom value that's not in the options */}
                  {(brandProfile.industry === 'Other' || (brandProfile.industry && !INDUSTRY_OPTIONS.includes(brandProfile.industry) && industryOtherValue)) && (
                    <Input
                      id="industry-other"
                      value={industryOtherValue || ''}
                      onChange={(e) => handleIndustryOtherChange(e.target.value)}
                      placeholder="Specify your industry..."
                      className="bg-transparent border-0 hover:border-0 focus:border-0 focus:ring-0 placeholder:text-gray-400 text-sm transition-all shadow-none"
                    />
                  )}
                </div>

                {/* Tagline / Slogan */}
                <div className="space-y-2.5 md:col-span-2 lg:col-span-1">
                  <Label htmlFor="tagline" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                    <Tag className="h-4 w-4 text-orange-500" />
                    Tagline / Slogan
                    <Badge variant="outline" className="ml-auto text-xs bg-white/50 text-gray-500 border-gray-200/50 font-normal">
                      Optional
                    </Badge>
                  </Label>
                  <Input
                    id="tagline"
                    value={brandProfile.tagline}
                    onChange={(e) => handleChange('tagline', e.target.value)}
                    placeholder="e.g., Innovation that inspires"
                    className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 placeholder:text-gray-400 transition-all shadow-sm"
                  />
                </div>
              </div>

              {/* Colors */}
              <div className="space-y-2.5">
                <Label className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                  <Palette className="h-4 w-4 text-indigo-500" />
                  Color Palette
                </Label>
                <div className="grid grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2">
                  {['primary', 'secondary', 'accent', 'background', 'textPrimary', 'textSecondary'].map((colorKey) => {
                    const hex = brandProfile.branding?.colors?.[colorKey as keyof typeof brandProfile.branding.colors] || '';
                    const label = colorKey === 'textPrimary' ? 'Text Primary' : colorKey === 'textSecondary' ? 'Text Secondary' : colorKey.charAt(0).toUpperCase() + colorKey.slice(1);
                    return (
                      <div key={colorKey} className="flex items-center gap-2 p-2 rounded-lg hover:bg-gray-50/50 transition-colors">
                        <div className="relative group">
                          <input
                            type="color"
                            value={hex || '#000000'}
                            onChange={(e) => {
                              const newValue = e.target.value;
                              setBrandProfile(prev => ({
                                ...prev,
                                branding: {
                                  ...prev.branding,
                                  colors: {
                                    ...prev.branding?.colors,
                                    [colorKey]: newValue,
                                  },
                                },
                              }));
                              setHasUnsavedChanges(true);
                            }}
                            className="w-8 h-8 rounded-lg shadow-sm cursor-pointer [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch]:rounded-lg [&::-moz-color-swatch]:border-0 [&::-moz-color-swatch]:rounded-lg"
                            style={{ 
                              backgroundColor: hex || '#000000',
                              border: 'none',
                              outline: 'none',
                              padding: 0,
                              WebkitAppearance: 'none',
                              MozAppearance: 'none',
                              appearance: 'none'
                            }}
                            title={`Edit ${label}`}
                          />
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleCopyHex(hex);
                            }}
                            className="absolute -top-1 -right-1 w-5 h-5 bg-white rounded-full shadow-sm border border-gray-200 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity hover:bg-gray-50"
                            title="Copy hex"
                          >
                            {copiedHex === hex && hex ? (
                              <Check className="w-3 h-3 text-gray-700" />
                            ) : (
                              <Copy className="w-3 h-3 text-gray-500" />
                            )}
                          </button>
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-medium text-gray-700 truncate">{label}</p>
                          <input
                            type="text"
                            value={hex || ''}
                            onChange={(e) => {
                              const newValue = e.target.value;
                              setBrandProfile(prev => ({
                                ...prev,
                                branding: {
                                  ...prev.branding,
                                  colors: {
                                    ...prev.branding?.colors,
                                    [colorKey]: newValue,
                                  },
                                },
                              }));
                              setHasUnsavedChanges(true);
                            }}
                            placeholder="#000000"
                            className="h-5 text-xs px-1.5 py-0.5 w-full bg-white/60 rounded"
                            style={{
                              border: 'none',
                              outline: 'none',
                              boxShadow: 'none'
                            }}
                            pattern="^#[0-9A-Fa-f]{6}$"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Fonts */}
              <div className="space-y-2.5">
                <Label className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                  <FileText className="h-4 w-4 text-indigo-500" />
                  Fonts
                </Label>
                <div className="space-y-2">
                  {/* Regular Fonts */}
                  <div className="space-y-1.5">
                    <p className="text-xs text-gray-600 font-medium">Font Families</p>
                    <div className="flex flex-wrap gap-1.5">
                      {(brandProfile.branding?.fonts || []).map((font, index) => (
                        <div key={index} className="relative group">
                          <Input
                            type="text"
                            value={font.family || ''}
                            onChange={(e) => {
                              const newFonts = [...(brandProfile.branding?.fonts || [])];
                              newFonts[index] = { family: e.target.value };
                              setBrandProfile(prev => ({
                                ...prev,
                                branding: {
                                  ...prev.branding,
                                  fonts: newFonts,
                                },
                              }));
                              setHasUnsavedChanges(true);
                            }}
                            className="bg-gray-100/80 text-gray-700 border-gray-200/60 hover:bg-gray-200/80 hover:border-gray-300/80 rounded-full px-3 py-1 text-xs font-medium transition-all shadow-sm pr-8"
                            style={{ fontFamily: font.family }}
                            placeholder="Font name"
                          />
                          <button
                            onClick={() => {
                              const newFonts = (brandProfile.branding?.fonts || []).filter((_, i) => i !== index);
                              setBrandProfile(prev => ({
                                ...prev,
                                branding: {
                                  ...prev.branding,
                                  fonts: newFonts.length > 0 ? newFonts : undefined,
                                },
                              }));
                              setHasUnsavedChanges(true);
                            }}
                            className="absolute right-2 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 transition-opacity"
                          >
                            <X className="w-3 h-3 text-gray-500 hover:text-gray-700" />
                          </button>
                        </div>
                      ))}
                      <button
                        onClick={() => {
                          const newFonts = [...(brandProfile.branding?.fonts || []), { family: '' }];
                          setBrandProfile(prev => ({
                            ...prev,
                            branding: {
                              ...prev.branding,
                              fonts: newFonts,
                            },
                          }));
                          setHasUnsavedChanges(true);
                        }}
                        className="bg-gray-100/80 text-gray-700 border border-gray-200/60 hover:bg-gray-200/80 hover:border-gray-300/80 rounded-full px-3 py-1 text-xs font-medium transition-all shadow-sm"
                      >
                        + Add Font
                      </button>
                    </div>
                  </div>
                  {/* Typography Fonts */}
                  <div className="space-y-1.5">
                    <p className="text-xs text-gray-600 font-medium">Typography</p>
                    <div className="flex flex-wrap gap-1.5">
                      {['primary', 'heading', 'code'].map((typographyKey) => {
                        const fontValue = brandProfile.branding?.typography?.fontFamilies?.[typographyKey as keyof typeof brandProfile.branding.typography.fontFamilies] || '';
                        const label = typographyKey.charAt(0).toUpperCase() + typographyKey.slice(1);
                        return (
                          <div key={typographyKey} className="relative group">
                            <Input
                              type="text"
                              value={fontValue}
                              onChange={(e) => {
                                const newValue = e.target.value;
                                setBrandProfile(prev => ({
                                  ...prev,
                                  branding: {
                                    ...prev.branding,
                                    typography: {
                                      ...prev.branding?.typography,
                                      fontFamilies: {
                                        ...prev.branding?.typography?.fontFamilies,
                                        [typographyKey]: newValue,
                                      },
                                    },
                                  },
                                }));
                                setHasUnsavedChanges(true);
                              }}
                              className="bg-gray-100/80 text-gray-700 border-gray-200/60 hover:bg-gray-200/80 hover:border-gray-300/80 rounded-full px-3 py-1 text-xs font-medium transition-all shadow-sm"
                              style={{ fontFamily: fontValue }}
                              placeholder={`${label} font`}
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>

              {/* Mission Statement and What Makes You Unique - Same Row */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {/* Mission Statement */}
              <div className="space-y-2.5">
                <Label htmlFor="mission" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                  <Target className="h-4 w-4 text-red-500" />
                  Mission Statement
                </Label>
                <Textarea
                  id="mission"
                  value={brandProfile.mission}
                  onChange={(e) => handleChange('mission', e.target.value)}
                  placeholder="Describe your brand's purpose and what you aim to achieve"
                    className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-red-500 focus:ring-2 focus:ring-red-500/20 min-h-[100px] placeholder:text-gray-400 transition-all resize-y shadow-sm"
                />
              </div>

                {/* What Makes You Unique */}
                <div className="space-y-2.5">
                  <Label htmlFor="competitiveDifferentiators" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                    <Lightbulb className="h-4 w-4 text-yellow-500" />
                    What Makes You Unique?
                    <Badge variant="outline" className="ml-auto text-xs bg-white/50 text-gray-500 border-gray-200/50 font-normal">
                      Optional
                    </Badge>
                  </Label>
                  <Textarea
                    id="competitiveDifferentiators"
                    value={brandProfile.competitiveDifferentiators}
                    onChange={(e) => handleChange('competitiveDifferentiators', e.target.value)}
                    placeholder="Describe what sets your brand apart from competitors"
                    className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-yellow-500 focus:ring-2 focus:ring-yellow-500/20 min-h-[100px] placeholder:text-gray-400 transition-all resize-y shadow-sm"
                  />
                </div>
              </div>

              {/* Chip-based Questions */}
              {/* Core Values */}
              <div className="space-y-2.5">
                <Label htmlFor="values" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                  <Shield className="h-4 w-4 text-indigo-500" />
                  Core Values <span className="text-xs text-gray-500 font-normal">{selectedValues.length} / {MAX_CHIP_SELECTIONS}</span>
                </Label>
                  <MultiSelectChips
                    options={VALUES_OPTIONS}
                    selected={selectedValues}
                    onChange={handleValuesChipsChange}
                    colorClass="bg-indigo-500"
                  />
                <Input
                  id="values"
                  value={valuesInput}
                  onChange={(e) => setValuesInput(e.target.value)}
                  onKeyDown={handleAddValueChip}
                  placeholder="Type and press Enter to add a custom value..."
                  className="bg-transparent border-0 hover:border-0 focus:border-0 focus:ring-0 placeholder:text-gray-400 text-sm transition-all shadow-none"
                />
              </div>

              </div>
          </div>

          {/* Target Audience & Voice */}
          <div className="space-y-5">
            <div className="flex items-center gap-3 pb-2 border-b border-gray-200/60">
              <div className="w-9 h-9 bg-gradient-to-br from-green-500 to-green-600 rounded-lg flex items-center justify-center">
                <Users className="h-5 w-5 text-white" />
                </div>
                <div>
                <h3 className="text-palette-navy text-lg font-semibold">Target Audience</h3>
                <p className="text-xs text-gray-500 mt-0.5">Who you&apos;re speaking to</p>
                </div>
              </div>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {/* Target Audience - Comprehensive Form */}
              <div className="space-y-6 md:col-span-2">
          
                
                {/* Dropdowns Section */}
                <div className="space-y-4">
                  <h4 className="text-sm font-semibold text-gray-700 flex items-center gap-2">
                    <UserCircle className="h-4 w-4 text-blue-500" />
                    Demographics
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="audienceGender" className="text-xs text-gray-600 font-medium">
                        Gender (if relevant)
                      </Label>
                      <Select
                        value={audienceGender}
                        onValueChange={(value) => {
                          setAudienceGender(value)
                          setHasUnsavedChanges(true)
                        }}
                      >
                        <SelectTrigger className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-green-500 focus:ring-2 focus:ring-green-500/20 shadow-sm transition-all">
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
                      <Label htmlFor="audienceIncomeLevel" className="text-xs text-gray-600 font-medium">
                        Income Level
                      </Label>
                      <Select
                        value={audienceIncomeLevel}
                        onValueChange={(value) => {
                          setAudienceIncomeLevel(value)
                          setHasUnsavedChanges(true)
                        }}
                      >
                        <SelectTrigger className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-green-500 focus:ring-2 focus:ring-green-500/20 shadow-sm transition-all">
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
                      <Label htmlFor="audienceBusinessType" className="text-xs text-gray-600 font-medium">
                        Business Type
                      </Label>
                      <Select
                        value={audienceBusinessType}
                        onValueChange={(value) => {
                          setAudienceBusinessType(value)
                          setHasUnsavedChanges(true)
                        }}
                      >
                        <SelectTrigger className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-green-500 focus:ring-2 focus:ring-green-500/20 shadow-sm transition-all">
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
                      <div className="space-y-4">
                        <div className="space-y-2.5">
                          <Label className="text-xs text-gray-600 font-medium">
                            Age Range <span className="text-gray-500 font-normal">{selectedAgeRanges.length} / {MAX_CHIP_SELECTIONS}</span>
                          </Label>
                          <MultiSelectChips
                            options={AGE_RANGE_OPTIONS}
                            selected={selectedAgeRanges}
                            onChange={handleAgeRangeChipsChange}
                            colorClass="bg-green-500"
                            bypassLimitOptions={['All ages']}
                          />
                        </div>
                        <div className="space-y-2.5">
                          <Label className="text-xs text-gray-600 font-medium">
                            Location <span className="text-gray-500 font-normal">{selectedLocations.length} / {MAX_CHIP_SELECTIONS}</span>
                          </Label>
                          <MultiSelectChips
                            options={LOCATION_OPTIONS}
                            selected={selectedLocations}
                            onChange={handleLocationChipsChange}
                            colorClass="bg-green-500"
                            bypassLimitOptions={['Global']}
                          />
                          <Input
                            value={locationInput}
                            onChange={(e) => setLocationInput(e.target.value)}
                            onKeyDown={handleAddLocationChip}
                            placeholder="Type and press Enter to add custom location..."
                            className="bg-transparent border-0 hover:border-0 focus:border-0 focus:ring-0 placeholder:text-gray-400 text-sm transition-all shadow-none"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Favorite Social/Media Platforms */}
                <div className="space-y-2.5">
                  <Label className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                    <Megaphone className="h-4 w-4 text-green-500" />
                    Where Do They Usually Hang Out?
                  </Label>
                  <PlatformLogoSelector
                    options={PLATFORM_OPTIONS}
                    selected={selectedPlatforms}
                    onChange={handlePlatformsChipsChange}
                  />
                </div>

                {/* Text-based Fields Section */}
                <div className="space-y-4">
                  <h4 className="text-sm font-semibold text-gray-700 flex items-center gap-2">
                    <AlertCircle className="h-4 w-4 text-orange-500" />
                    Pain Points & Goals
                  </h4>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="audiencePainPoints" className="text-xs text-gray-600 font-medium">
                        Main Problems They Want Solved
                </Label>
                <Textarea
                        id="audiencePainPoints"
                        value={audiencePainPoints}
                        onChange={(e) => {
                          setAudiencePainPoints(e.target.value)
                          setHasUnsavedChanges(true)
                        }}
                        placeholder="What problems do they face? What challenges do they have?"
                        className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-green-500 focus:ring-2 focus:ring-green-500/20 min-h-[80px] placeholder:text-gray-400 text-sm transition-all resize-y shadow-sm"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="audienceGoals" className="text-xs text-gray-600 font-medium">
                        Key Desires, Needs, or Aspirations
                      </Label>
                      <Textarea
                        id="audienceGoals"
                        value={audienceGoals}
                        onChange={(e) => {
                          setAudienceGoals(e.target.value)
                          setHasUnsavedChanges(true)
                        }}
                        placeholder="What are their goals, aspirations, and what do they want to achieve?"
                        className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-green-500 focus:ring-2 focus:ring-green-500/20 min-h-[80px] placeholder:text-gray-400 text-sm transition-all resize-y shadow-sm"
                      />
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="audienceInfluencers" className="text-xs text-gray-600 font-medium">
                    Influencers or Communities They Follow
                  </Label>
                  <Textarea
                    id="audienceInfluencers"
                    value={audienceInfluencers}
                    onChange={(e) => {
                      setAudienceInfluencers(e.target.value)
                      setHasUnsavedChanges(true)
                    }}
                    placeholder="e.g., industry leaders, niche communities, specific influencers"
                    className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-green-500 focus:ring-2 focus:ring-green-500/20 min-h-[80px] placeholder:text-gray-400 text-sm transition-all resize-y shadow-sm"
                  />
                </div>
              </div>

                {/* Chip-based Fields Section - Horizontal Layout */}
                <div className="space-y-4 md:col-span-2">
                  <h4 className="text-sm font-semibold text-gray-700 flex items-center gap-2">
                    <Brain className="h-4 w-4 text-purple-500" />
                    Psychographics
                  </h4>
                  <div className="grid grid-cols-5 gap-2">
                    {/* Interests & Hobbies */}
                    <div className="space-y-1.5 bg-white rounded-lg p-2.5 border border-gray-200 shadow-sm">
                      <Label className="text-xs text-gray-600 font-medium block">
                        Interests & Hobbies <span className="text-gray-500 font-normal">{selectedInterests.length} / {MAX_CHIP_SELECTIONS}</span>
                </Label>
                      <div className="flex flex-wrap gap-1.5">
                        {INTERESTS_OPTIONS.slice(0, 10).map((item) => {
                          const isSelected = selectedInterests.includes(item)
                          return (
                            <Badge
                              key={item}
                              variant="outline"
                              className={`cursor-pointer transition-all duration-200 hover:scale-105 active:scale-95 border ${
                                isSelected 
                                  ? 'bg-green-500 text-white hover:brightness-110 border-transparent shadow-sm' 
                                  : 'bg-white border-gray-300 text-palette-navy hover:border-gray-400 hover:bg-gray-50/80 hover:shadow-sm'
                              } px-2 py-0.5 text-xs font-medium`}
                              onClick={() => handleInterestsChipsChange(isSelected ? selectedInterests.filter(i => i !== item) : [...selectedInterests, item])}
                            >
                              {item}
                              {isSelected && <X className="ml-1 h-3 w-3 inline-flex items-center" />}
                            </Badge>
                          )
                        })}
                        {selectedInterests.filter(i => !INTERESTS_OPTIONS.slice(0, 10).includes(i)).map((item) => (
                          <Badge
                            key={item}
                            variant="outline"
                            className="bg-green-500 text-white hover:brightness-110 border-transparent shadow-sm cursor-pointer transition-all duration-200 hover:scale-105 active:scale-95 px-2 py-0.5 text-xs font-medium"
                            onClick={() => handleInterestsChipsChange(selectedInterests.filter(i => i !== item))}
                          >
                            {item}
                            <X className="ml-1 h-3 w-3 inline-flex items-center" />
                          </Badge>
                        ))}
                      </div>
                <Input
                        value={interestsInput}
                        onChange={(e) => setInterestsInput(e.target.value)}
                        onKeyDown={handleAddInterestsChip}
                        placeholder="Type and press Enter..."
                        className="bg-transparent border-0 hover:border-0 focus:border-0 focus:ring-0 placeholder:text-gray-400 text-xs transition-all shadow-none h-6"
                      />
                    </div>

                    {/* Lifestyle */}
                    <div className="space-y-1.5 bg-white rounded-lg p-2.5 border border-gray-200 shadow-sm">
                      <Label className="text-xs text-gray-600 font-medium block">
                        Lifestyle <span className="text-gray-500 font-normal">{selectedLifestyles.length} / {MAX_CHIP_SELECTIONS}</span>
                      </Label>
                      <div className="flex flex-wrap gap-1.5">
                        {LIFESTYLE_OPTIONS.map((item) => {
                          const isSelected = selectedLifestyles.includes(item)
                          return (
                            <Badge
                              key={item}
                              variant="outline"
                              className={`cursor-pointer transition-all duration-200 hover:scale-105 active:scale-95 border ${
                                isSelected 
                                  ? 'bg-green-500 text-white hover:brightness-110 border-transparent shadow-sm' 
                                  : 'bg-white border-gray-300 text-palette-navy hover:border-gray-400 hover:bg-gray-50/80 hover:shadow-sm'
                              } px-2 py-0.5 text-xs font-medium`}
                              onClick={() => handleLifestylesChipsChange(isSelected ? selectedLifestyles.filter(i => i !== item) : [...selectedLifestyles, item])}
                            >
                              {item}
                              {isSelected && <X className="ml-1 h-3 w-3 inline-flex items-center" />}
                            </Badge>
                          )
                        })}
                        {selectedLifestyles.filter(i => !LIFESTYLE_OPTIONS.includes(i)).map((item) => (
                          <Badge
                            key={item}
                            variant="outline"
                            className="bg-green-500 text-white hover:brightness-110 border-transparent shadow-sm cursor-pointer transition-all duration-200 hover:scale-105 active:scale-95 px-2 py-0.5 text-xs font-medium"
                            onClick={() => handleLifestylesChipsChange(selectedLifestyles.filter(i => i !== item))}
                          >
                            {item}
                            <X className="ml-1 h-3 w-3 inline-flex items-center" />
                          </Badge>
                        ))}
                      </div>
                      <Input
                        value={lifestyleInput}
                        onChange={(e) => setLifestyleInput(e.target.value)}
                        onKeyDown={handleAddLifestyleChip}
                        placeholder="Type and press Enter..."
                        className="bg-transparent border-0 hover:border-0 focus:border-0 focus:ring-0 placeholder:text-gray-400 text-xs transition-all shadow-none h-6"
                      />
              </div>

                    {/* Buying Motivations */}
                    <div className="space-y-1.5 bg-white rounded-lg p-2.5 border border-gray-200 shadow-sm">
                      <Label className="text-xs text-gray-600 font-medium block">
                        Buying Motivations <span className="text-gray-500 font-normal">{selectedBuyingMotivations.length} / {MAX_CHIP_SELECTIONS}</span>
                </Label>
                      <div className="flex flex-wrap gap-1.5">
                        {BUYING_MOTIVATION_OPTIONS.map((item) => {
                          const isSelected = selectedBuyingMotivations.includes(item)
                          return (
                            <Badge
                              key={item}
                              variant="outline"
                              className={`cursor-pointer transition-all duration-200 hover:scale-105 active:scale-95 border ${
                                isSelected 
                                  ? 'bg-green-500 text-white hover:brightness-110 border-transparent shadow-sm' 
                                  : 'bg-white border-gray-300 text-palette-navy hover:border-gray-400 hover:bg-gray-50/80 hover:shadow-sm'
                              } px-2 py-0.5 text-xs font-medium`}
                              onClick={() => handleBuyingMotivationsChipsChange(isSelected ? selectedBuyingMotivations.filter(i => i !== item) : [...selectedBuyingMotivations, item])}
                            >
                              {item}
                              {isSelected && <X className="ml-1 h-3 w-3 inline-flex items-center" />}
                            </Badge>
                          )
                        })}
                        {selectedBuyingMotivations.filter(i => !BUYING_MOTIVATION_OPTIONS.includes(i)).map((item) => (
                          <Badge
                            key={item}
                            variant="outline"
                            className="bg-green-500 text-white hover:brightness-110 border-transparent shadow-sm cursor-pointer transition-all duration-200 hover:scale-105 active:scale-95 px-2 py-0.5 text-xs font-medium"
                            onClick={() => handleBuyingMotivationsChipsChange(selectedBuyingMotivations.filter(i => i !== item))}
                          >
                            {item}
                            <X className="ml-1 h-3 w-3 inline-flex items-center" />
                          </Badge>
                        ))}
                      </div>
                <Input
                        value={buyingMotivationsInput}
                        onChange={(e) => setBuyingMotivationsInput(e.target.value)}
                        onKeyDown={handleAddBuyingMotivationsChip}
                        placeholder="Type and press Enter..."
                        className="bg-transparent border-0 hover:border-0 focus:border-0 focus:ring-0 placeholder:text-gray-400 text-xs transition-all shadow-none h-6"
                />
              </div>

                    {/* Decision Style */}
                    <div className="space-y-1.5 bg-white rounded-lg p-2.5 border border-gray-200 shadow-sm">
                      <Label className="text-xs text-gray-600 font-medium block">
                        Decision Style <span className="text-gray-500 font-normal">{selectedDecisionStyles.length} / {MAX_CHIP_SELECTIONS}</span>
                      </Label>
                      <div className="flex flex-wrap gap-1.5">
                        {DECISION_STYLE_OPTIONS.map((item) => {
                          const isSelected = selectedDecisionStyles.includes(item)
                          return (
                            <Badge
                              key={item}
                              variant="outline"
                              className={`cursor-pointer transition-all duration-200 hover:scale-105 active:scale-95 border ${
                                isSelected 
                                  ? 'bg-green-500 text-white hover:brightness-110 border-transparent shadow-sm' 
                                  : 'bg-white border-gray-300 text-palette-navy hover:border-gray-400 hover:bg-gray-50/80 hover:shadow-sm'
                              } px-2 py-0.5 text-xs font-medium`}
                              onClick={() => handleDecisionStylesChipsChange(isSelected ? selectedDecisionStyles.filter(i => i !== item) : [...selectedDecisionStyles, item])}
                            >
                              {item}
                              {isSelected && <X className="ml-1 h-3 w-3 inline-flex items-center" />}
                            </Badge>
                          )
                        })}
                        {selectedDecisionStyles.filter(i => !DECISION_STYLE_OPTIONS.includes(i)).map((item) => (
                          <Badge
                            key={item}
                            variant="outline"
                            className="bg-green-500 text-white hover:brightness-110 border-transparent shadow-sm cursor-pointer transition-all duration-200 hover:scale-105 active:scale-95 px-2 py-0.5 text-xs font-medium"
                            onClick={() => handleDecisionStylesChipsChange(selectedDecisionStyles.filter(i => i !== item))}
                          >
                            {item}
                            <X className="ml-1 h-3 w-3 inline-flex items-center" />
                          </Badge>
                        ))}
                      </div>
                      <Input
                        value={decisionStyleInput}
                        onChange={(e) => setDecisionStyleInput(e.target.value)}
                        onKeyDown={handleAddDecisionStyleChip}
                        placeholder="Type and press Enter..."
                        className="bg-transparent border-0 hover:border-0 focus:border-0 focus:ring-0 placeholder:text-gray-400 text-xs transition-all shadow-none h-6"
                      />
                    </div>

                    {/* Brand Perception */}
                    <div className="space-y-1.5 bg-white rounded-lg p-2.5 border border-gray-200 shadow-sm">
                      <Label className="text-xs text-gray-600 font-medium block">
                        Brand Perception <span className="text-gray-500 font-normal">{selectedBrandPerceptions.length} / {MAX_CHIP_SELECTIONS}</span>
                      </Label>
                      <div className="flex flex-wrap gap-1.5">
                        {BRAND_PERCEPTION_OPTIONS.slice(0, 10).map((item) => {
                          const isSelected = selectedBrandPerceptions.includes(item)
                          return (
                            <Badge
                              key={item}
                              variant="outline"
                              className={`cursor-pointer transition-all duration-200 hover:scale-105 active:scale-95 border ${
                                isSelected 
                                  ? 'bg-green-500 text-white hover:brightness-110 border-transparent shadow-sm' 
                                  : 'bg-white border-gray-300 text-palette-navy hover:border-gray-400 hover:bg-gray-50/80 hover:shadow-sm'
                              } px-2 py-0.5 text-xs font-medium`}
                              onClick={() => handleBrandPerceptionsChipsChange(isSelected ? selectedBrandPerceptions.filter(i => i !== item) : [...selectedBrandPerceptions, item])}
                            >
                              {item}
                              {isSelected && <X className="ml-1 h-3 w-3 inline-flex items-center" />}
                            </Badge>
                          )
                        })}
                        {selectedBrandPerceptions.filter(i => !BRAND_PERCEPTION_OPTIONS.slice(0, 10).includes(i)).map((item) => (
                          <Badge
                            key={item}
                            variant="outline"
                            className="bg-green-500 text-white hover:brightness-110 border-transparent shadow-sm cursor-pointer transition-all duration-200 hover:scale-105 active:scale-95 px-2 py-0.5 text-xs font-medium"
                            onClick={() => handleBrandPerceptionsChipsChange(selectedBrandPerceptions.filter(i => i !== item))}
                          >
                            {item}
                            <X className="ml-1 h-3 w-3 inline-flex items-center" />
                          </Badge>
                        ))}
                      </div>
                      <Input
                        value={brandPerceptionInput}
                        onChange={(e) => setBrandPerceptionInput(e.target.value)}
                        onKeyDown={handleAddBrandPerceptionChip}
                        placeholder="Type and press Enter..."
                        className="bg-transparent border-0 hover:border-0 focus:border-0 focus:ring-0 placeholder:text-gray-400 text-xs transition-all shadow-none h-6"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Content Guidelines */}
          <div className="space-y-5">
            <div className="flex items-center gap-3 pb-2 border-b border-gray-200/60">
              <div className="w-9 h-9 bg-gradient-to-br from-purple-500 to-purple-600 rounded-lg flex items-center justify-center">
                <FileText className="h-5 w-5 text-white" />
                </div>
                <div>
                <h3 className="text-palette-navy text-lg font-semibold">Content Guidelines</h3>
                <p className="text-xs text-gray-500 mt-0.5">Guide AI content generation for social media platforms</p>
                </div>
              </div>
            <div className="space-y-6">
              {/* Content Purpose and Tone of Voice - Side by Side */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Content Purpose - First Question */}
                  <div className="space-y-2.5">
                    <Label className="text-xs text-gray-600 font-medium">
                      What is the primary purpose of your brand&apos;s content? <span className="text-gray-500 font-normal">{selectedContentPurposes.length} / {MAX_CHIP_SELECTIONS}</span>
                    </Label>
                    <MultiSelectChips
                      options={CONTENT_PURPOSE_OPTIONS}
                      selected={selectedContentPurposes}
                      onChange={handleContentPurposesChipsChange}
                      colorClass="bg-purple-500"
                    />
                    <Input
                      value={contentPurposeInput}
                      onChange={(e) => setContentPurposeInput(e.target.value)}
                      onKeyDown={handleAddContentPurposeChip}
                      placeholder="Type and press Enter to add custom purpose..."
                      className="bg-transparent border-0 hover:border-0 focus:border-0 focus:ring-0 placeholder:text-gray-400 text-sm transition-all shadow-none"
                    />
                  </div>

                {/* Tone of Voice - Second Question */}
                  <div className="space-y-2.5">
                    <Label className="text-xs text-gray-600 font-medium">
                      Tone of Voice <span className="text-gray-500 font-normal">{selectedTones.length} / {MAX_CHIP_SELECTIONS}</span>
                    </Label>
                    <MultiSelectChips
                      options={TONE_OPTIONS}
                      selected={selectedTones}
                      onChange={handleTonesChipsChange}
                      colorClass="bg-purple-500"
                    />
                    <Input
                      value={tonesInput}
                      onChange={(e) => setTonesInput(e.target.value)}
                      onKeyDown={handleAddToneChip}
                      placeholder="Type and press Enter to add a custom tone..."
                      className="bg-transparent border-0 hover:border-0 focus:border-0 focus:ring-0 placeholder:text-gray-400 text-sm transition-all shadow-none"
                    />
                </div>
                  </div>

              {/* Multi-select Dropdowns - Horizontal Row */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {/* Preferred Post Structure */}
                <div className="space-y-2">
                    <Label className="text-xs text-gray-600 font-medium">
                    Preferred Post Structure <span className="text-gray-500 font-normal">{selectedPostStructures.length} / 3</span>
                    </Label>
                  <MultiSelect
                      options={POST_STRUCTURE_OPTIONS}
                    value={selectedPostStructures}
                    onChange={(selected) => {
                      const limited = selected.slice(0, 3)
                      handlePostStructuresChipsChange(limited)
                      if (selected.length > 3) {
                        toast.error('Maximum of 3 selections allowed')
                      }
                    }}
                    placeholder="Select post structures..."
                    className="w-full"
                    />
                  </div>

                {/* Preferred Content Length */}
                <div className="space-y-2">
                  <Label className="text-xs text-gray-600 font-medium">
                    Preferred Content Length
                  </Label>
                  <Select
                    value={contentLength}
                    onValueChange={(value) => {
                      setContentLength(value)
                      setHasUnsavedChanges(true)
                    }}
                  >
                    <SelectTrigger className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-green-500 focus:ring-2 focus:ring-green-500/20 shadow-sm transition-all hover:bg-white/60 hover:text-inherit">
                      <SelectValue placeholder="Select content length..." />
                    </SelectTrigger>
                    <SelectContent>
                      {CONTENT_LENGTH_OPTIONS.map((option) => (
                        <SelectItem key={option} value={option} className="hover:bg-white focus:bg-white">
                          {option}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Preferred Posting Frequency */}
                <div className="space-y-2">
                  <Label className="text-xs text-gray-600 font-medium">
                    Preferred Posting Frequency
                    </Label>
                  <Select
                    value={postingFrequency}
                    onValueChange={(value) => {
                      setPostingFrequency(value)
                        setHasUnsavedChanges(true)
                      }}
                  >
                    <SelectTrigger className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-green-500 focus:ring-2 focus:ring-green-500/20 shadow-sm transition-all hover:bg-white/60 hover:text-inherit">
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
              </div>

              {/* Preferred Content Themes */}
              <div className="space-y-2.5">
                <Label htmlFor="contentThemes" className="text-xs text-gray-600 font-medium">
                  Preferred Content Themes <span className="text-gray-500 font-normal">{selectedContentThemes.length} / {MAX_CHIP_SELECTIONS}</span>
                </Label>
                  <MultiSelectChips
                    options={CONTENT_THEMES_OPTIONS}
                    selected={selectedContentThemes}
                    onChange={handleContentThemesChipsChange}
                    colorClass="bg-teal-500"
                  />
                <Input
                  id="contentThemes"
                  value={contentThemesInput}
                  onChange={(e) => setContentThemesInput(e.target.value)}
                  onKeyDown={handleAddContentThemeChip}
                  placeholder="Type and press Enter to add a custom content theme..."
                      className="bg-transparent border-0 hover:border-0 focus:border-0 focus:ring-0 placeholder:text-gray-400 text-sm transition-all shadow-none"
                />
              </div>

              {/* Preferred Content Formats */}
              <div className="space-y-2.5">
                <Label className="text-xs text-gray-600 font-medium">
                  Preferred Content Formats <span className="text-gray-500 font-normal">{contentFormats.length} / {MAX_CHIP_SELECTIONS}</span>
                </Label>
                <MultiSelectChips
                  options={CONTENT_FORMAT_OPTIONS}
                  selected={contentFormats}
                  onChange={(selected) => {
                    setContentFormats(selected)
                    setHasUnsavedChanges(true)
                  }}
                  colorClass="bg-purple-500"
                />
                </div>

              {/* Topics to Avoid - Bottom */}
              <div className="space-y-2.5">
                <Label htmlFor="doNotMention" className="text-xs text-gray-600 font-medium flex items-center justify-between">
                  Topics to Avoid
                  <Badge variant="outline" className="text-xs bg-white/50 text-gray-500 border-gray-200/50 font-normal">
                    Optional
                  </Badge>
                </Label>
                <Textarea
                  id="doNotMention"
                  value={brandProfile.doNotMention}
                  onChange={(e) => handleChange('doNotMention', e.target.value)}
                  placeholder="Sensitive topics, competitors, or subjects you prefer not to discuss"
                  className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-red-500 focus:ring-2 focus:ring-red-500/20 min-h-[80px] placeholder:text-gray-400 transition-all resize-y shadow-sm"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Fixed Save Button - Bottom Right (appears when there are unsaved changes or when coming from onboarding) */}
        {(hasUnsavedChanges || isFromOnboarding) && (
        <div className="fixed bottom-6 right-6 z-50">
          <Button
            onClick={handleSave}
            disabled={isSaving}
            className="bg-gradient-to-r from-palette-gold to-yellow-400 hover:from-palette-gold/90 hover:to-yellow-400/90 text-palette-navy font-semibold shadow-2xl hover:shadow-3xl transition-all duration-200 px-6 py-6 text-lg rounded-full h-auto"
            size="lg"
            title="Save brand DNA changes"
          >
            {isSaving ? (
              <>
                <Loader2 className="h-6 w-6 mr-3 animate-spin" />
                Saving...
              </>
            ) : (
              <>
                <Save className="h-6 w-6 mr-3" />
                Save Changes
              </>
            )}
          </Button>
        </div>
      )}
    </div>
  )
}

