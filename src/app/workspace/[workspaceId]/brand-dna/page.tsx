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
import { BrandDNA, BrandIdentity, TargetAudience, ContentGuidelines, BrandingInfo } from '@/types/database'
import { UserProfileUpdate } from '@/types/user'
import { toast } from 'sonner'
import { Save, Globe, Building2, Heart, Users, FileText, Target, Briefcase, Tag, Lightbulb, Shield, Megaphone, Palette, X, Camera, Image as ImageIcon, Loader2, User, Copy, Check, Brain, AlertCircle, UserCircle, CheckCircle2 } from 'lucide-react'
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

// Common font suggestions for autocomplete
const COMMON_FONTS = [
  'Arial', 'Helvetica', 'Times New Roman', 'Courier New', 'Verdana', 'Georgia',
  'Palatino', 'Garamond', 'Bookman', 'Comic Sans MS', 'Trebuchet MS', 'Impact',
  'Roboto', 'Open Sans', 'Lato', 'Montserrat', 'Raleway', 'Poppins', 'Inter',
  'Playfair Display', 'Merriweather', 'Source Sans Pro', 'Oswald', 'Ubuntu',
  'Satoshi', 'P22 Mackinac Pro Book', 'Futura', 'Bodoni', 'Baskerville'
]

interface FontInputWithSuggestionsProps {
  value: string
  onChange: (value: string) => void
  onAdd: (fontName: string) => void
  existingFonts: string[]
  placeholder?: string
}

function FontInputWithSuggestions({ value, onChange, onAdd, existingFonts, placeholder = 'Type font name...' }: FontInputWithSuggestionsProps) {
  const [showSuggestions, setShowSuggestions] = useState(false)
  const [selectedSuggestionIndex, setSelectedSuggestionIndex] = useState(-1)
  
  // Filter suggestions based on input - only show if user has typed something
  const filteredSuggestions = value.trim()
    ? COMMON_FONTS.filter(font => 
        font.toLowerCase().includes(value.toLowerCase()) && 
        !existingFonts.includes(font)
      ).slice(0, 5)
    : []
  
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      if (selectedSuggestionIndex >= 0 && selectedSuggestionIndex < filteredSuggestions.length) {
        // Select from suggestions
        onAdd(filteredSuggestions[selectedSuggestionIndex])
        setShowSuggestions(false)
        setSelectedSuggestionIndex(-1)
      } else if (value.trim()) {
        // Add custom font
        onAdd(value.trim())
        setShowSuggestions(false)
      }
    } else if (e.key === 'ArrowDown' && filteredSuggestions.length > 0) {
      e.preventDefault()
      setShowSuggestions(true)
      setSelectedSuggestionIndex(prev => 
        prev < filteredSuggestions.length - 1 ? prev + 1 : prev
      )
    } else if (e.key === 'ArrowUp' && filteredSuggestions.length > 0) {
      e.preventDefault()
      setSelectedSuggestionIndex(prev => prev > 0 ? prev - 1 : -1)
    } else if (e.key === 'Escape') {
      setShowSuggestions(false)
      setSelectedSuggestionIndex(-1)
    }
  }
  
  return (
    <div className="relative">
      <Input
        type="text"
        value={value}
        onChange={(e) => {
          onChange(e.target.value)
          // Only show suggestions when user starts typing
          if (e.target.value.trim()) {
            setShowSuggestions(true)
            setSelectedSuggestionIndex(-1)
          } else {
            setShowSuggestions(false)
            setSelectedSuggestionIndex(-1)
          }
        }}
        onBlur={() => {
          // Delay to allow click on suggestion
          setTimeout(() => setShowSuggestions(false), 200)
        }}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        className="bg-transparent border-0 hover:border-0 focus:border-0 focus:ring-0 placeholder:text-gray-400 text-sm transition-all shadow-none"
        style={{ fontFamily: value || 'inherit' }}
      />
      {showSuggestions && filteredSuggestions.length > 0 && (
        <div className="absolute z-10 w-full mt-1 bg-white border border-gray-200 rounded-lg shadow-lg max-h-48 overflow-y-auto">
          {filteredSuggestions.map((font, index) => (
            <button
              key={font}
              type="button"
              onClick={() => {
                onAdd(font)
                setShowSuggestions(false)
                setSelectedSuggestionIndex(-1)
              }}
              className={`w-full text-left px-3 py-2 hover:bg-gray-50 transition-colors ${
                selectedSuggestionIndex === index ? 'bg-gray-50' : ''
              }`}
              style={{ fontFamily: font }}
            >
              {font}
            </button>
          ))}
        </div>
      )}
    </div>
  )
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
  const [initialBrandDna, setInitialBrandDna] = useState<BrandDNA | null>(null)
  const [initialLogoUrl, setInitialLogoUrl] = useState<string | undefined>(undefined)
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false)
  const [websiteError, setWebsiteError] = useState<string | null>(null)
  const websiteValidationTimeoutRef = useRef<NodeJS.Timeout | null>(null)
  const hasShownPrepopulatedToast = useRef(false)
  const justSaved = useRef(false)
  const [brandDna, setBrandDna] = useState<BrandDNA>({
    workspaceId: '',
    brandIdentity: {},
    targetAudience: {},
    contentGuidelines: {}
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
  // Text-based first question
  const [audienceTargetAudience, setAudienceTargetAudience] = useState<string>('')
  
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
  
  // Font input states
  const [typographyInputs, setTypographyInputs] = useState<{ primary?: string; heading?: string; code?: string }>({})

  // Website URL validation (same as onboarding and create workspace)
  const validateWebsite = (url: string): string | null => {
    if (!url || url.trim() === '') {
      return null; // Empty is allowed (optional field)
    }

    // Remove any leading/trailing whitespace
    const trimmedUrl = url.trim();
    
    // Check for valid domain format
    // Allow domains with or without protocol, with optional www
    const domainPattern = /^(https?:\/\/)?(www\.)?[-a-zA-Z0-9@:%._\+~#=]{1,256}\.[a-zA-Z0-9()]{1,6}\b([-a-zA-Z0-9()@:%_\+.~#?&//=]*)$/;
    
    if (!domainPattern.test(trimmedUrl)) {
      return 'Please enter a valid website URL (e.g., example.com or www.example.com)';
    }

    // Additional check: must have at least a domain and TLD
    const urlWithoutProtocol = trimmedUrl.replace(/^https?:\/\//, '').replace(/^www\./, '');
    const parts = urlWithoutProtocol.split('.');
    
    if (parts.length < 2 || parts[parts.length - 1].length < 2) {
      return 'Please enter a valid website URL with a domain and extension';
    }

    return null;
  };

  // Normalize website URL for storage (remove https:// prefix since it's shown in UI)
  const normalizeWebsiteUrl = (url: string): string => {
    if (!url || url.trim() === '') {
      return '';
    }
    const trimmed = url.trim();
    // Remove https:// or http:// prefix if user entered it
    return trimmed.replace(/^https?:\/\//, '');
  };

  // Cleanup timeout on unmount
  useEffect(() => {
    return () => {
      if (websiteValidationTimeoutRef.current) {
        clearTimeout(websiteValidationTimeoutRef.current);
      }
    };
  }, []);

  // Calculate progress for each section
  const progress = useMemo(() => {
    // Brand Identity Section (weight: 33%)
    const brandIdentityFields = {
      brandName: (brandDna.brandIdentity?.brandName?.trim() || '') ? 1 : 0,
      brandType: brandDna.brandIdentity?.brandType ? 1 : 0,
      industry: (brandDna.brandIdentity?.industry?.trim() || '') ? 1 : 0,
      mission: (brandDna.brandIdentity?.mission?.trim() || '') ? 1 : 0,
      values: selectedValues.length > 0 ? 1 : 0,
      competitiveDifferentiators: (brandDna.brandIdentity?.competitiveDifferentiators?.trim() || '') ? 1 : 0,
      tone: (brandDna.brandIdentity?.tone?.trim() || '') ? 1 : 0,
      energy: (brandDna.brandIdentity?.energy?.trim() || '') ? 1 : 0,
    }
    const brandIdentityProgress = Object.values(brandIdentityFields).reduce((a, b) => a + b, 0) / Object.keys(brandIdentityFields).length

    // Target Audience Section (weight: 33%)
    const targetAudienceFields = {
      targetAudience: (audienceTargetAudience?.trim() || '') ? 1 : 0,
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
    brandDna.brandIdentity?.brandName,
    brandDna.brandIdentity?.brandType,
    brandDna.brandIdentity?.industry,
    brandDna.brandIdentity?.mission,
    brandDna.brandIdentity?.competitiveDifferentiators,
    brandDna.brandIdentity?.tone,
    brandDna.brandIdentity?.energy,
    selectedValues,
    audienceTargetAudience,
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
    if (brandDna.contentGuidelines?.toneOfVoice) {
      if (Array.isArray(brandDna.contentGuidelines.toneOfVoice)) {
        setSelectedTones(brandDna.contentGuidelines.toneOfVoice)
      } else if (typeof brandDna.contentGuidelines.toneOfVoice === 'string') {
        setSelectedTones(parseValues(brandDna.contentGuidelines.toneOfVoice))
      }
    } else {
      setSelectedTones([])
    }
    setSelectedValues(parseValues(Array.isArray(brandDna.brandIdentity?.values) ? brandDna.brandIdentity.values.join(', ') : ''))
    setSelectedContentThemes(parseValues(brandDna.contentGuidelines?.contentThemes || ''))
    
    // Only set industryOtherValue if industry is actually "Other" or a custom value not in options
    // If it's a valid option, clear the other value
    if (brandDna.brandIdentity?.industry === 'Other') {
      // Keep existing other value or empty string
      if (!industryOtherValue) {
        setIndustryOtherValue('')
      }
    } else if (brandDna.brandIdentity?.industry && !INDUSTRY_OPTIONS.includes(brandDna.brandIdentity.industry)) {
      // Custom value not in options - set it as the other value
      setIndustryOtherValue(brandDna.brandIdentity.industry)
    } else {
      // Valid option selected - clear other value
      setIndustryOtherValue('')
    }
  }, [brandDna.contentGuidelines?.toneOfVoice, brandDna.brandIdentity?.values, brandDna.contentGuidelines?.contentThemes, brandDna.brandIdentity?.industry, industryOtherValue])

  useEffect(() => {
    const loadBrandProfile = async () => {
      if (!currentWorkspace) return
      
      // Skip reload if we just saved (to prevent race conditions)
      if (justSaved.current) {
        justSaved.current = false
        return
      }
      
      // Reset toast flag when workspace changes (localStorage is workspace-specific via the key)
      hasShownPrepopulatedToast.current = false
      
      setIsLoading(true)
      
      // Reset brand DNA state to default values first
      setBrandDna({
        workspaceId: currentWorkspace.id,
        brandIdentity: {},
        targetAudience: {},
        contentGuidelines: {}
      })
      
      try {
        // Load brand DNA from brand_dna collection
        const brandDnaDoc = await DatabaseService.getDoc(
          `brand_dna/${currentWorkspace.id}`
        )
        
        let loadedDna: BrandDNA
        
        if (brandDnaDoc.exists()) {
          loadedDna = brandDnaDoc.data() as BrandDNA
        } else {
          // Initialize with workspace name if no DNA exists
          loadedDna = {
            workspaceId: currentWorkspace.id,
            brandIdentity: {
              brandName: currentWorkspace.name || ''
            },
            targetAudience: {},
            contentGuidelines: {}
          }
        }
        
        setBrandDna(loadedDna)

        // Load target audience data from targetAudience block
        if (loadedDna.targetAudience) {
          const audienceFields = loadedDna.targetAudience;
          
          // Text-based first question
          setAudienceTargetAudience(audienceFields.targetAudience || '')
          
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

        // Load brand identity values and tones as arrays
        if (loadedDna.brandIdentity) {
          // Load values - handle both array and string formats
          if (Array.isArray(loadedDna.brandIdentity.values)) {
            setSelectedValues(loadedDna.brandIdentity.values)
          } else if (loadedDna.brandIdentity.values) {
            setSelectedValues(parseValues(String(loadedDna.brandIdentity.values)))
          }
          
          // Load tones from toneOfVoice (check both old location for migration and new location)
          if (loadedDna.contentGuidelines?.toneOfVoice) {
            // Handle both array (new format) and string (migration) formats
            if (Array.isArray(loadedDna.contentGuidelines.toneOfVoice)) {
              setSelectedTones(loadedDna.contentGuidelines.toneOfVoice)
            } else if (typeof loadedDna.contentGuidelines.toneOfVoice === 'string') {
              setSelectedTones(parseValues(loadedDna.contentGuidelines.toneOfVoice))
            }
          } else if ((loadedDna.brandIdentity as Record<string, unknown>)?.toneOfVoice) {
            // Migration: move from brandIdentity to contentGuidelines (old data structure)
            const oldToneOfVoice = (loadedDna.brandIdentity as Record<string, unknown>).toneOfVoice
            if (typeof oldToneOfVoice === 'string') {
              setSelectedTones(parseValues(oldToneOfVoice))
            } else if (Array.isArray(oldToneOfVoice)) {
              setSelectedTones(oldToneOfVoice)
            }
          }
        }

        // Load content guidelines from contentGuidelines block
        if (loadedDna.contentGuidelines) {
          const guidelines = loadedDna.contentGuidelines;
          setSelectedContentPurposes(Array.isArray(guidelines.contentPurpose) ? guidelines.contentPurpose : [])
          setSelectedPostStructures(Array.isArray(guidelines.postStructure) ? guidelines.postStructure : [])
          setContentFormats(guidelines.formats || [])
          setContentLength(guidelines.length || '')
          setPostingFrequency(guidelines.postingFrequency || '')
          
          // Load contentThemes - handle both string and array formats
          if (guidelines.contentThemes) {
            if (typeof guidelines.contentThemes === 'string') {
              setSelectedContentThemes(parseValues(guidelines.contentThemes))
            } else if (Array.isArray(guidelines.contentThemes)) {
              setSelectedContentThemes(guidelines.contentThemes)
            }
          }
          
          // Note: toneOfVoice is loaded in the brandIdentity section above (for migration support)
        }

        // Load logo from brand DNA branding
        // Clear logo state first to prevent showing stale data
        setLogoUrl(undefined)
        setLogoPreview(null)
        if (loadedDna.brandIdentity?.branding?.logo) {
          setLogoUrl(loadedDna.brandIdentity.branding.logo)
          setLogoPreview(loadedDna.brandIdentity.branding.logo)
          setInitialLogoUrl(loadedDna.brandIdentity.branding.logo)
        } else {
          setInitialLogoUrl(undefined)
        }

        // Store initial state for change detection (use the loaded DNA)
        setInitialBrandDna({ ...loadedDna })
        
        // Check if brand extraction was performed (via query param or extracted data)
        const extractedFromQuery = searchParams.get('extracted') === 'true';
        const hasExtractedData = 
          loadedDna.brandIdentity?.brandName ||
          loadedDna.brandIdentity?.branding?.logo ||
          loadedDna.brandIdentity?.branding?.colors ||
          loadedDna.brandIdentity?.branding?.fonts ||
          loadedDna.brandIdentity?.tagline ||
          loadedDna.brandIdentity?.mission ||
          loadedDna.targetAudience ||
          loadedDna.brandIdentity?.industry;
        
        // Check if coming from onboarding (check searchParams directly to avoid timing issues)
        const comingFromOnboarding = searchParams.get('onboarding') === 'true' || isFromOnboarding;
        
        // Check if we've already shown the toast for this workspace (persist across refreshes)
        const toastKey = `prepopulated_toast_shown_${currentWorkspace.id}`;
        const hasShownBefore = typeof window !== 'undefined' && localStorage.getItem(toastKey) === 'true';
        
        // Show toast notification only if brand extraction actually happened
        // Don't show if workspace was created without website extraction
        if (!hasShownBefore && (comingFromOnboarding || (extractedFromQuery && hasExtractedData))) {
          toast.info('Brand information has been prepopulated. Please double-check all fields and fill in any missing information.', {
            duration: 6000,
          })
          // Mark as shown in localStorage so it doesn't show again on refresh
          if (typeof window !== 'undefined') {
            localStorage.setItem(toastKey, 'true');
          }
          hasShownPrepopulatedToast.current = true
        }
        
        // Always start with no unsaved changes on page load
        // Save button will only appear after user makes manual changes
        setHasUnsavedChanges(false)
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
      setBrandDna({
        workspaceId: '',
        brandIdentity: {},
        targetAudience: {},
        contentGuidelines: {}
      })
      setIsLoading(false)
    }
  }, [currentWorkspace])

  // Helper function to update brand identity fields
  const updateBrandIdentity = (field: keyof BrandIdentity, value: BrandIdentity[keyof BrandIdentity]) => {
    setBrandDna(prev => ({
      ...prev,
      brandIdentity: {
        ...prev.brandIdentity,
      [field]: value
      }
    }))
    setHasUnsavedChanges(true)
  }

  // Helper function to update content guidelines fields
  const updateContentGuidelines = (field: keyof ContentGuidelines, value: ContentGuidelines[keyof ContentGuidelines]) => {
    setBrandDna(prev => ({
      ...prev,
      contentGuidelines: {
        ...prev.contentGuidelines,
        [field]: value
      }
    }))
    setHasUnsavedChanges(true)
  }

  // Helper function to update branding (colors, fonts, typography)
  const updateBranding = (updater: (prev: BrandingInfo | undefined) => BrandingInfo) => {
    setBrandDna(prev => ({
      ...prev,
      brandIdentity: {
        ...prev.brandIdentity,
        branding: updater(prev.brandIdentity?.branding)
      }
    }))
    setHasUnsavedChanges(true)
  }

  // Handle change for brand identity and content guidelines fields
  const handleChange = (field: string, value: string) => {
    const brandIdentityFields: (keyof BrandIdentity)[] = ['brandName', 'brandType', 'industry', 'tagline', 'mission', 'tone', 'energy', 'competitiveDifferentiators', 'website']
    const contentGuidelinesFields: (keyof ContentGuidelines)[] = ['keyMessages', 'contentThemes', 'doNotMention', 'toneOfVoice']
    
    // Handle website validation
    if (field === 'website') {
      // Clear previous timeout
      if (websiteValidationTimeoutRef.current) {
        clearTimeout(websiteValidationTimeoutRef.current);
      }
      
      // Set new timeout for validation (debounce)
      websiteValidationTimeoutRef.current = setTimeout(() => {
        const error = validateWebsite(value);
        setWebsiteError(error);
      }, 300); // Wait 300ms after user stops typing
      
      // Normalize URL before storing (remove https:// prefix)
      const normalizedValue = normalizeWebsiteUrl(value);
      updateBrandIdentity('website', normalizedValue);
    } else if (brandIdentityFields.includes(field as keyof BrandIdentity)) {
      updateBrandIdentity(field as keyof BrandIdentity, value)
    } else if (contentGuidelinesFields.includes(field as keyof ContentGuidelines)) {
      updateContentGuidelines(field as keyof ContentGuidelines, value)
    } else if (field === 'values') {
      // Handle values as array
      updateBrandIdentity('values', value ? value.split(',').map(v => v.trim()).filter(v => v) : [])
    }
  }

  // Check for unsaved changes whenever brand DNA, logo, or file selection changes
  useEffect(() => {
    if (!initialBrandDna) return
    
    // Skip change detection if we just saved (prevent false positives)
    if (justSaved.current) {
      return
    }

    // Helper to normalize data for comparison (remove undefined, empty arrays, etc.)
    const normalizeForComparison = (obj: unknown): string => {
      if (!obj || typeof obj !== 'object') return JSON.stringify(null)
      
      const normalized: Record<string, unknown> = {}
      for (const [key, value] of Object.entries(obj)) {
        // Skip undefined, null, empty strings, and empty arrays
        if (value === undefined || value === null || value === '') continue
        if (Array.isArray(value) && value.length === 0) continue
        
        // Normalize arrays by sorting them for consistent comparison
        if (Array.isArray(value)) {
          normalized[key] = [...value].sort()
        } else if (typeof value === 'string') {
          // Trim strings for comparison
          normalized[key] = value.trim()
        } else {
          normalized[key] = value
        }
      }
      
      // Sort keys for consistent comparison
      const sortedKeys = Object.keys(normalized).sort()
      const sortedObj: Record<string, unknown> = {}
      for (const key of sortedKeys) {
        sortedObj[key] = normalized[key]
      }
      
      return JSON.stringify(sortedObj)
    }

    // Check if brand identity has changed
    const brandIdentityChanged = normalizeForComparison(brandDna.brandIdentity) !== normalizeForComparison(initialBrandDna.brandIdentity)

    // Check if audience fields have changed
    const currentAudienceData = {
      targetAudience: audienceTargetAudience,
      ageRange: selectedAgeRanges,
      gender: audienceGender,
      location: selectedLocations,
      incomeLevel: audienceIncomeLevel,
      businessType: audienceBusinessType,
      interests: selectedInterests,
      lifestyle: selectedLifestyles,
      painPoints: audiencePainPoints,
      goals: audienceGoals,
      buyingMotivations: selectedBuyingMotivations,
      decisionStyle: selectedDecisionStyles,
      favoritePlatforms: selectedPlatforms,
      influencers: audienceInfluencers,
      brandPerception: selectedBrandPerceptions
    }
    const audienceChanged = normalizeForComparison(currentAudienceData) !== normalizeForComparison(initialBrandDna.targetAudience || {})

    // Check if content guidelines fields have changed
    const currentContentGuidelinesData = {
      formats: contentFormats,
      length: contentLength,
      postingFrequency: postingFrequency,
      contentPurpose: selectedContentPurposes,
      postStructure: selectedPostStructures,
      keyMessages: brandDna.contentGuidelines?.keyMessages,
      contentThemes: selectedContentThemes.length > 0 ? selectedContentThemes.join(', ') : '',
      doNotMention: brandDna.contentGuidelines?.doNotMention,
      toneOfVoice: selectedTones
    }
    const contentGuidelinesChanged = normalizeForComparison(currentContentGuidelinesData) !== normalizeForComparison(initialBrandDna.contentGuidelines || {})

    // Check if logo has changed
    const logoChanged = (logoPreview !== null && logoPreview !== initialLogoUrl) || 
                       (selectedFile !== null) || 
                       (shouldDeleteLogo && initialLogoUrl !== undefined)

    setHasUnsavedChanges(brandIdentityChanged || audienceChanged || contentGuidelinesChanged || logoChanged)
  }, [brandDna, logoPreview, selectedFile, shouldDeleteLogo, initialBrandDna, initialLogoUrl, audienceTargetAudience, selectedAgeRanges, audienceGender, selectedLocations, audienceIncomeLevel, audienceBusinessType, selectedInterests, selectedLifestyles, audiencePainPoints, audienceGoals, selectedBuyingMotivations, selectedDecisionStyles, selectedPlatforms, audienceInfluencers, selectedBrandPerceptions, selectedContentPurposes, selectedPostStructures, selectedTones, selectedContentThemes, contentFormats, contentLength, postingFrequency])

  // Handler for industry dropdown
  const handleIndustryChange = (value: string) => {
    if (value === 'Other') {
      // If switching to Other, keep the existing custom value if it exists
      if (industryOtherValue) {
        updateBrandIdentity('industry', industryOtherValue)
      } else {
        updateBrandIdentity('industry', 'Other')
      }
    } else {
      // Clear the "Other" input value when selecting a standard option
      setIndustryOtherValue('')
      updateBrandIdentity('industry', value)
    }
  }

  // Handler for "Other" industry input
  const handleIndustryOtherChange = (value: string) => {
    setIndustryOtherValue(value)
    updateBrandIdentity('industry', value)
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

    setIsSaving(true)
    try {
      // Handle logo upload/removal
      if (shouldDeleteLogo && logoUrl) {
        // Delete from storage
        await StorageService.deleteWorkspaceLogo(logoUrl)
        setLogoUrl(undefined)
        setShouldDeleteLogo(false)
      } else if (selectedFile) {
        // Delete old logo if it exists
        if (logoUrl) {
          await StorageService.deleteWorkspaceLogo(logoUrl)
        }
        
        // Upload new logo
        const newLogoUrl = await StorageService.uploadWorkspaceLogo(currentWorkspace.id, selectedFile)
        
        setLogoUrl(newLogoUrl)
        setLogoPreview(newLogoUrl)
        setSelectedFile(null)
      }

      // Build Brand DNA with three blocks
      const brandDnaToSave: Partial<BrandDNA> = {
        workspaceId: currentWorkspace.id,
        updatedAt: new Date(),
      }

      // Build Brand Identity block
      const brandIdentity: Partial<BrandIdentity> = {
        ...brandDna.brandIdentity,
      }
      
      // Initialize branding if it doesn't exist
      if (!brandIdentity.branding) {
        brandIdentity.branding = {}
      }
      
      // Update logo in branding
      if (logoPreview && !shouldDeleteLogo) {
        // Save current logo preview to branding
        brandIdentity.branding = {
          ...brandIdentity.branding,
          logo: logoUrl || logoPreview
        }
      } else if (shouldDeleteLogo) {
        // Remove logo from branding - create new branding object without logo
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { logo, ...brandingWithoutLogo } = brandIdentity.branding || {}
        brandIdentity.branding = Object.keys(brandingWithoutLogo).length > 0 ? brandingWithoutLogo : undefined
      } else if (logoUrl) {
        // Keep existing logo if no changes
        brandIdentity.branding = {
          ...brandIdentity.branding,
          logo: logoUrl
        }
      }
      
      // Update brand identity fields from state
      if (brandDna.brandIdentity?.brandName !== undefined) brandIdentity.brandName = brandDna.brandIdentity.brandName
      if (brandDna.brandIdentity?.brandType !== undefined) brandIdentity.brandType = brandDna.brandIdentity.brandType
      if (brandDna.brandIdentity?.industry !== undefined) brandIdentity.industry = brandDna.brandIdentity.industry
      if (brandDna.brandIdentity?.tagline !== undefined) brandIdentity.tagline = brandDna.brandIdentity.tagline
      if (brandDna.brandIdentity?.mission !== undefined) brandIdentity.mission = brandDna.brandIdentity.mission
      // Save values as array from selectedValues state
      if (selectedValues.length > 0) brandIdentity.values = selectedValues
      if (brandDna.brandIdentity?.tone !== undefined) brandIdentity.tone = brandDna.brandIdentity.tone
      if (brandDna.brandIdentity?.energy !== undefined) brandIdentity.energy = brandDna.brandIdentity.energy
      if (brandDna.brandIdentity?.competitiveDifferentiators !== undefined) brandIdentity.competitiveDifferentiators = brandDna.brandIdentity.competitiveDifferentiators
      // Validate and normalize website before saving
      if (brandDna.brandIdentity?.website !== undefined) {
        const websiteValue = brandDna.brandIdentity.website.trim();
        if (websiteValue) {
          // Validate website URL
          const error = validateWebsite(websiteValue);
          if (error) {
            setWebsiteError(error);
            toast.error(error);
            setIsSaving(false);
            return;
          }
          // Ensure it's normalized (no https:// prefix)
          brandIdentity.website = normalizeWebsiteUrl(websiteValue);
        } else {
          brandIdentity.website = '';
        }
      }
      
      // Preserve other branding fields (colors, fonts, typography) if they exist
      if (brandDna.brandIdentity?.branding) {
        brandIdentity.branding = {
          ...brandDna.brandIdentity.branding,
          ...brandIdentity.branding
        }
      }

      // Build Target Audience block
      const targetAudienceFields: Partial<TargetAudience> = {
        // Text-based first question
        targetAudience: audienceTargetAudience || undefined,
        
        // Demographics
        ageRange: selectedAgeRanges.length > 0 ? selectedAgeRanges : undefined,
        gender: audienceGender || undefined,
        location: selectedLocations.length > 0 ? selectedLocations : undefined,
        incomeLevel: audienceIncomeLevel || undefined,
        businessType: audienceBusinessType || undefined,
        
        // Psychographics
        interests: selectedInterests.length > 0 ? selectedInterests : undefined,
        lifestyle: selectedLifestyles.length > 0 ? selectedLifestyles : undefined,
        
        // Pain Points & Goals
        painPoints: audiencePainPoints || undefined,
        goals: audienceGoals || undefined,
        influencers: audienceInfluencers || undefined,
        
        // Behavior & Habits
        buyingMotivations: selectedBuyingMotivations.length > 0 ? selectedBuyingMotivations : undefined,
        decisionStyle: selectedDecisionStyles.length > 0 ? selectedDecisionStyles : undefined,
        
        // Digital Behavior
        favoritePlatforms: selectedPlatforms.length > 0 ? selectedPlatforms : undefined,
        
        // Brand Relationship
        brandPerception: selectedBrandPerceptions.length > 0 ? selectedBrandPerceptions : undefined
      }

      // Clean targetAudienceFields - remove undefined values (Firebase doesn't allow undefined)
      const cleanedTargetAudience = Object.fromEntries(
        Object.entries(targetAudienceFields).filter(([, value]) => value !== undefined)
      ) as Partial<TargetAudience>

      // Build Content Guidelines block
      const contentGuidelinesData: Partial<ContentGuidelines> = {
        keyMessages: brandDna.contentGuidelines?.keyMessages,
        contentThemes: selectedContentThemes.length > 0 ? selectedContentThemes.join(', ') : brandDna.contentGuidelines?.contentThemes,
        doNotMention: brandDna.contentGuidelines?.doNotMention,
        toneOfVoice: selectedTones.length > 0 ? selectedTones : undefined,
        formats: contentFormats.length > 0 ? contentFormats : undefined,
        length: contentLength || undefined,
        postingFrequency: postingFrequency || undefined,
        contentPurpose: selectedContentPurposes.length > 0 ? selectedContentPurposes : undefined,
        postStructure: selectedPostStructures.length > 0 ? selectedPostStructures : undefined
      }

      // Clean contentGuidelines - remove undefined values
      const cleanedContentGuidelines = Object.fromEntries(
        Object.entries(contentGuidelinesData).filter(([, value]) => value !== undefined)
      ) as Partial<ContentGuidelines>

      // Always save brandIdentity if it has any data, including just branding with logo
      // Check if brandIdentity has any meaningful data (not just empty branding)
      const hasBrandIdentityData = Object.keys(brandIdentity).some(key => {
        if (key === 'branding') {
          // Check if branding has any data (logo, colors, fonts, etc.)
          const branding = brandIdentity.branding
          return branding && Object.keys(branding).length > 0
        }
        return brandIdentity[key as keyof BrandIdentity] !== undefined
      })
      
      if (hasBrandIdentityData || (brandIdentity.branding && Object.keys(brandIdentity.branding).length > 0)) {
        brandDnaToSave.brandIdentity = brandIdentity as BrandIdentity
      }
      if (Object.keys(cleanedTargetAudience).length > 0) {
        brandDnaToSave.targetAudience = cleanedTargetAudience as TargetAudience
      }
      if (Object.keys(cleanedContentGuidelines).length > 0) {
        brandDnaToSave.contentGuidelines = cleanedContentGuidelines as ContentGuidelines
      }
      
      // Remove any undefined values from the entire DNA before saving
      const cleanedDna = Object.fromEntries(
        Object.entries(brandDnaToSave).filter(([, value]) => value !== undefined)
      )
      
      await DatabaseService.setDoc(
        `brand_dna/${currentWorkspace.id}`,
        cleanedDna as unknown as Record<string, unknown>
      )
      
      // Update brandDna state to reflect saved data (so it matches what's in the database)
      const savedBrandDna = {
        ...cleanedDna,
        brandIdentity: brandIdentity as BrandIdentity,
        targetAudience: cleanedTargetAudience as TargetAudience,
        contentGuidelines: cleanedContentGuidelines as ContentGuidelines
      } as BrandDNA
      
      setBrandDna(savedBrandDna)
      setInitialBrandDna(savedBrandDna)
      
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
      
      // Update logo state to reflect saved changes
      if (logoPreview) {
        setInitialLogoUrl(logoPreview)
        setLogoUrl(logoPreview)
      } else if (shouldDeleteLogo) {
        setInitialLogoUrl(undefined)
        setLogoUrl(undefined)
      }
      
      // Reset file selection state and unsaved changes flag
      setSelectedFile(null)
      setShouldDeleteLogo(false)
      setIsFromOnboarding(false)
      
      // Set flag to prevent reload effect from running after refreshData
      justSaved.current = true
      
      // Reset unsaved changes flag - must be after state updates
      setHasUnsavedChanges(false)
      
      // Refresh workspace data to update logo in context (after all state updates)
      await refreshData()
      
      // Reset justSaved flag after a brief delay to allow change detection to work again
      // This ensures the change detection effect can run properly for future changes
      setTimeout(() => {
        justSaved.current = false
      }, 100)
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
              {/* Brand Logo - Always visible */}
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
                        {/* Use proxy endpoint for Firebase Storage URLs, direct URL for external images */}
                        {(() => {
                          // Check if it's a Firebase Storage URL
                          const isFirebaseStorage = logoPreview.includes('firebasestorage.googleapis.com');
                          if (isFirebaseStorage) {
                            // Firebase Storage URL - use proxy endpoint to handle authentication
                            const proxyUrl = `/api/image/proxy?url=${encodeURIComponent(logoPreview)}`;
                            return (
                              <Image
                                src={proxyUrl}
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
                  <div className="relative">
                    {/* Globe icon */}
                    <div className={`absolute left-3 top-1/2 -translate-y-1/2 flex items-center pointer-events-none z-10 transition-colors ${
                      websiteError 
                        ? 'text-red-400' 
                        : 'text-palette-navy'
                    }`}>
                      <Globe className="w-4 h-4" />
                    </div>
                    
                    {/* https:// prefix */}
                    <div className="absolute left-10 top-1/2 -translate-y-1/2 flex items-center pointer-events-none z-10">
                      <span className={`text-sm font-medium transition-colors ${
                        websiteError 
                          ? 'text-red-400' 
                          : 'text-palette-navy'
                      }`}>
                        https://
                      </span>
                    </div>
                    
                    <Input
                      id="website"
                      type="text"
                      value={brandDna.brandIdentity?.website || ''}
                      onChange={(e) => {
                        const value = e.target.value;
                        // Prevent errors by using a controlled input
                        try {
                          handleChange('website', value);
                        } catch {
                          // Silently handle any errors from browser extensions
                          const normalizedValue = normalizeWebsiteUrl(value);
                          updateBrandIdentity('website', normalizedValue);
                        }
                      }}
                      onBlur={(e) => {
                        // Validate on blur
                        const error = validateWebsite(e.target.value);
                        setWebsiteError(error);
                      }}
                      placeholder="example.com"
                      className={`bg-white/60 border-2 transition-all duration-200 h-11 pl-24 pr-12 text-base shadow-sm hover:shadow-md focus:shadow-lg ${
                        websiteError 
                          ? 'border-red-300 focus:border-red-400 focus:ring-2 focus:ring-red-400/20' 
                          : 'border-gray-200/60 hover:border-gray-300/80 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20'
                      } ${
                        brandDna.brandIdentity?.website 
                          ? 'font-semibold text-palette-navy' 
                          : 'font-normal text-gray-600 placeholder:text-gray-400'
                      }`}
                    />
                    
                    {/* Status icon on the right */}
                    {websiteError && (
                      <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none animate-in fade-in">
                        <div className="flex items-center justify-center w-5 h-5 rounded-full bg-red-100">
                          <AlertCircle className="w-3.5 h-3.5 text-red-500" />
                        </div>
                      </div>
                    )}
                    {!websiteError && brandDna.brandIdentity?.website && (
                      <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none animate-in fade-in">
                        <div className="flex items-center justify-center w-5 h-5 rounded-full bg-green-100">
                          <CheckCircle2 className="w-3.5 h-3.5 text-green-500" />
                        </div>
                      </div>
                    )}
                  </div>
                  
                  {websiteError && (
                    <div className="flex items-start gap-2 p-3 bg-red-50 border-2 border-red-200 rounded-lg shadow-sm animate-in fade-in slide-in-from-top-1">
                      <div className="flex-shrink-0 mt-0.5">
                        <AlertCircle className="w-4 h-4 text-red-600" />
                      </div>
                      <p className="text-xs text-red-700 leading-relaxed font-medium">
                        {websiteError}
                      </p>
                    </div>
                  )}
                </div>

                {/* Brand Name */}
                <div className="space-y-2.5">
                  <Label htmlFor="brandName" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                    <Building2 className="h-4 w-4 text-purple-500" />
                    Brand Name
                  </Label>
                  <Input
                    id="brandName"
                    value={brandDna.brandIdentity?.brandName || ''}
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
                    value={brandDna.brandIdentity?.brandType || ''}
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
                    value={INDUSTRY_OPTIONS.includes(brandDna.brandIdentity?.industry || '') ? (brandDna.brandIdentity?.industry || '') : brandDna.brandIdentity?.industry ? 'Other' : ''}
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
                  {(brandDna.brandIdentity?.industry === 'Other' || (brandDna.brandIdentity?.industry && !INDUSTRY_OPTIONS.includes(brandDna.brandIdentity.industry) && industryOtherValue)) && (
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
                    value={brandDna.brandIdentity?.tagline || ''}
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
                    const hex = brandDna.brandIdentity?.branding?.colors?.[colorKey as keyof typeof brandDna.brandIdentity.branding.colors] || '';
                    const label = colorKey === 'textPrimary' ? 'Text Primary' : colorKey === 'textSecondary' ? 'Text Secondary' : colorKey.charAt(0).toUpperCase() + colorKey.slice(1);
                      return (
                      <div key={colorKey} className="flex items-center gap-2 p-2 rounded-lg hover:bg-gray-50/50 transition-colors">
                        <div className="relative group">
                          <input
                            type="color"
                            value={hex || '#000000'}
                            onChange={(e) => {
                              const newValue = e.target.value;
                              updateBranding((prev) => ({
                                ...(prev || {}),
                                colors: {
                                  ...(prev?.colors || {}),
                                  [colorKey]: newValue,
                                },
                              }));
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
                              updateBranding((prev) => ({
                                ...(prev || {}),
                                colors: {
                                  ...(prev?.colors || {}),
                                  [colorKey]: newValue,
                                },
                              }));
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
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {['primary', 'heading'].map((typographyKey) => {
                    const fontValue = brandDna.brandIdentity?.branding?.typography?.fontFamilies?.[typographyKey as keyof typeof brandDna.brandIdentity.branding.typography.fontFamilies] || '';
                    const label = typographyKey.charAt(0).toUpperCase() + typographyKey.slice(1) + ' font';
                    const key = typographyKey as keyof typeof typographyInputs;
                    const inputValue = typographyInputs[key] !== undefined 
                      ? typographyInputs[key] 
                      : fontValue;
                    const isActivelyEditing = typographyInputs[key] !== undefined;
                    const showChip = fontValue && !isActivelyEditing;
                    
                    // Get all fonts from typography for autocomplete suggestions
                    const allTypographyFonts = [
                      brandDna.brandIdentity?.branding?.typography?.fontFamilies?.primary,
                      brandDna.brandIdentity?.branding?.typography?.fontFamilies?.heading,
                    ].filter((f): f is string => !!f && f !== fontValue);
                    
                    return (
                      <div key={typographyKey} className="space-y-2">
                        <Label className="text-xs text-gray-600 font-medium">{label}</Label>
                        <div>
                          {showChip ? (
                            <Badge
                              variant="outline"
                              className="bg-white/60 border-gray-300 text-palette-navy px-3 py-1.5 text-sm font-medium w-full justify-between"
                              style={{ fontFamily: fontValue }}
                            >
                              <span>{fontValue}</span>
                              <X 
                                className="ml-1.5 h-3.5 w-3.5 inline-flex items-center cursor-pointer hover:text-red-500 transition-colors" 
                                onClick={(e) => {
                                  e.stopPropagation();
                                  updateBranding((prev) => ({
                                    ...(prev || {}),
                                    typography: {
                                      ...(prev?.typography || {}),
                                      fontFamilies: {
                                        ...(prev?.typography?.fontFamilies || {}),
                                        [typographyKey]: '',
                                      },
                                    },
                                  }));
                                  setTypographyInputs(prev => {
                                    const next = { ...prev };
                                    delete next[key];
                                    return next;
                                  });
                                  setHasUnsavedChanges(true);
                                }}
                              />
                            </Badge>
                          ) : (
                            <FontInputWithSuggestions
                              value={inputValue}
                              onChange={(value) => {
                                setTypographyInputs(prev => ({ ...prev, [key]: value }));
                                // Update immediately as user types
                                if (value.trim()) {
                                  updateBranding((prev) => ({
                                    ...(prev || {}),
                                    typography: {
                                      ...(prev?.typography || {}),
                                      fontFamilies: {
                                        ...(prev?.typography?.fontFamilies || {}),
                                        [typographyKey]: value.trim(),
                                      },
                                    },
                                  }));
                                  setHasUnsavedChanges(true);
                                }
                              }}
                              onAdd={(fontName) => {
                                updateBranding((prev) => ({
                                  ...(prev || {}),
                                  typography: {
                                    ...(prev?.typography || {}),
                                    fontFamilies: {
                                      ...(prev?.typography?.fontFamilies || {}),
                                      [typographyKey]: fontName,
                                    },
                                  },
                                }));
                                setHasUnsavedChanges(true);
                                setTypographyInputs(prev => {
                                  const next = { ...prev };
                                  delete next[key];
                                  return next;
                                });
                              }}
                              existingFonts={allTypographyFonts}
                              placeholder={`Type ${typographyKey} font...`}
                            />
                          )}
                        </div>
                      </div>
                    );
                  })}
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
                  value={brandDna.brandIdentity?.mission || ''}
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
                  </Label>
                  <Textarea
                    id="competitiveDifferentiators"
                    value={brandDna.brandIdentity?.competitiveDifferentiators || ''}
                    onChange={(e) => handleChange('competitiveDifferentiators', e.target.value)}
                    placeholder="Describe what sets your brand apart from competitors"
                    className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-yellow-500 focus:ring-2 focus:ring-yellow-500/20 min-h-[100px] placeholder:text-gray-400 transition-all resize-y shadow-sm"
                  />
                </div>
              </div>

              {/* Brand Personality Fields from Branding Scrape */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {/* Tone */}
                <div className="space-y-2.5">
                  <Label htmlFor="tone" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                    <Megaphone className="h-4 w-4 text-purple-500" />
                    Tone
                  </Label>
                  <Textarea
                    id="tone"
                    value={brandDna.brandIdentity?.tone || ''}
                    onChange={(e) => handleChange('tone', e.target.value)}
                    placeholder="Brand tone (e.g., Professional, Casual, Friendly)"
                    className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20 min-h-[80px] placeholder:text-gray-400 transition-all resize-y shadow-sm"
                  />
                </div>

                {/* Energy */}
                <div className="space-y-2.5">
                  <Label htmlFor="energy" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                    <Brain className="h-4 w-4 text-pink-500" />
                    Energy
                  </Label>
                  <Textarea
                    id="energy"
                    value={brandDna.brandIdentity?.energy || ''}
                    onChange={(e) => handleChange('energy', e.target.value)}
                    placeholder="Brand energy (e.g., Energetic, Calm, Professional, Playful)"
                    className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-pink-500 focus:ring-2 focus:ring-pink-500/20 min-h-[80px] placeholder:text-gray-400 transition-all resize-y shadow-sm"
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
          
                {/* Text-based first question: Target Audience */}
                <div className="space-y-2.5">
                  <Label htmlFor="audienceTargetAudience" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                    <Target className="h-4 w-4 text-green-500" />
                    Target Audience
                  </Label>
                  <Textarea
                    id="audienceTargetAudience"
                    value={audienceTargetAudience}
                    onChange={(e) => {
                      setAudienceTargetAudience(e.target.value)
                      setHasUnsavedChanges(true)
                    }}
                    placeholder="Describe your target audience - who you're speaking to"
                    className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-green-500 focus:ring-2 focus:ring-green-500/20 min-h-[100px] placeholder:text-gray-400 transition-all resize-y shadow-sm"
                  />
                </div>
                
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
                  <Label htmlFor="audienceInfluencers" className="text-xs text-gray-600 font-medium flex items-center gap-2">
                    Influencers or Communities They Follow
                    <Badge variant="outline" className="text-xs bg-white/50 text-gray-500 border-gray-200/50 font-normal">
                      Optional
                    </Badge>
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
                  value={brandDna.contentGuidelines?.doNotMention || ''}
                  onChange={(e) => handleChange('doNotMention', e.target.value)}
                  placeholder="Sensitive topics, competitors, or subjects you prefer not to discuss"
                  className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-red-500 focus:ring-2 focus:ring-red-500/20 min-h-[80px] placeholder:text-gray-400 transition-all resize-y shadow-sm"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Fixed Save Button - Bottom Right (appears only when there are unsaved changes) */}
        {hasUnsavedChanges && (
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

