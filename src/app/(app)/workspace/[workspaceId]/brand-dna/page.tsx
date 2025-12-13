"use client"

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import { useWorkspace } from '@/contexts/workspace-context'
import { useSearchParams } from 'next/navigation'
import { useAuth } from '@/components/auth/auth-context'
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
import { DatabaseService } from '@/services/database-service'
import { BrandDNA, BrandIdentity, TargetAudience, ContentGuidelines, BrandingInfo } from '@/types/database'
import { UserProfileUpdate } from '@/types/user'
import { toast } from 'sonner'
import { Globe, Building2, Heart, Users, FileText, Target, Briefcase, Tag, Lightbulb, Shield, Megaphone, Palette, X, Camera, Image as ImageIcon, User, Copy, Check, Brain, AlertCircle, CheckCircle2, Loader2, Sparkles } from 'lucide-react'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { StorageService } from '@/services/storage-service'
import Image from 'next/image'
import { Button } from '@/components/ui/button'
import { TargetAudienceForm, type TargetAudienceFormData } from '@/components/forms/brand-dna/target-audience-form'
import { ContentGuidelinesForm, type ContentGuidelinesFormData } from '@/components/forms/brand-dna/content-guidelines-form'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'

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

const VALUES_OPTIONS = [
  'Innovation', 'Integrity', 'Sustainability', 'Customer-first', 'Quality',
  'Transparency', 'Collaboration', 'Excellence', 'Diversity', 'Growth'
]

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

// Multi-select chip component
interface MultiSelectChipsProps {
  options: string[]
  selected: string[]
  onChange: (selected: string[]) => void
  colorClass?: string
  bypassLimitOptions?: string[] // Options that can bypass the selection limit
}

function MultiSelectChips({ options, selected, onChange, colorClass = 'bg-palette-navy', bypassLimitOptions = [] }: MultiSelectChipsProps) {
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
  
  const [isLoading, setIsLoading] = useState(true)
  const [isFromOnboarding, setIsFromOnboarding] = useState(false)
  const [logoUrl, setLogoUrl] = useState<string | undefined>(undefined)
  const [logoPreview, setLogoPreview] = useState<string | null>(null)
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [shouldDeleteLogo, setShouldDeleteLogo] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [initialBrandDna, setInitialBrandDna] = useState<BrandDNA | null>(null)
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [websiteError, setWebsiteError] = useState<string | null>(null)
  const [isExtracting, setIsExtracting] = useState(false)
  const websiteValidationTimeoutRef = useRef<NodeJS.Timeout | null>(null)
  const hasShownPrepopulatedToast = useRef(false)
  const justSaved = useRef(false)
  const autosaveTimeoutRef = useRef<NodeJS.Timeout | null>(null)
  const isInitialLoad = useRef(true)
  const handleSaveRef = useRef<(() => Promise<void>) | null>(null)
  const [brandDna, setBrandDna] = useState<BrandDNA>({
    workspaceId: '',
    brandIdentity: {},
    targetAudience: {},
    contentGuidelines: {}
  })

  // Selected chips state (for other multi-select fields)
  const [selectedValues, setSelectedValues] = useState<string[]>([])
  const [industryOtherValue, setIndustryOtherValue] = useState<string>('')
  const [copiedHex, setCopiedHex] = useState<string | null>(null)
  
  // Input states for custom chip creation
  const [valuesInput, setValuesInput] = useState<string>('')
  
  // Target Audience form data
  const [targetAudienceFormData, setTargetAudienceFormData] = useState<TargetAudienceFormData>({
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
  
  // Content Guidelines form data
  const [contentGuidelinesFormData, setContentGuidelinesFormData] = useState<ContentGuidelinesFormData>({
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
      targetAudience: (targetAudienceFormData.targetAudience?.trim() || '') ? 1 : 0,
      ageRange: targetAudienceFormData.ageRange.length > 0 ? 1 : 0,
      location: targetAudienceFormData.location.length > 0 ? 1 : 0,
      platforms: targetAudienceFormData.platforms.length > 0 ? 1 : 0,
      painPoints: (targetAudienceFormData.painPoints?.trim() || '') ? 1 : 0,
      goals: (targetAudienceFormData.goals?.trim() || '') ? 1 : 0,
      interests: targetAudienceFormData.interests.length > 0 ? 1 : 0,
      lifestyles: targetAudienceFormData.lifestyle.length > 0 ? 1 : 0,
      buyingMotivations: targetAudienceFormData.buyingMotivations.length > 0 ? 1 : 0,
    }
    const targetAudienceProgress = Object.values(targetAudienceFields).reduce((a, b) => a + b, 0) / Object.keys(targetAudienceFields).length

    // Content Guidelines Section (weight: 34%)
    const contentGuidelinesFields = {
      toneOfVoice: contentGuidelinesFormData.toneOfVoice.length > 0 ? 1 : 0,
      postStructure: contentGuidelinesFormData.postStructure.length > 0 ? 1 : 0,
      contentLength: (contentGuidelinesFormData.contentLength?.trim() || '') ? 1 : 0,
      contentThemes: contentGuidelinesFormData.contentThemes.length > 0 ? 1 : 0,
      contentFormats: contentGuidelinesFormData.contentFormats.length > 0 ? 1 : 0,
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
    targetAudienceFormData,
    contentGuidelinesFormData,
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
    setSelectedValues(parseValues(Array.isArray(brandDna.brandIdentity?.values) ? brandDna.brandIdentity.values.join(', ') : ''))
    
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
  }, [brandDna.brandIdentity?.values, brandDna.brandIdentity?.industry, industryOtherValue])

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
          // Normalize website URL if it exists (remove https:// prefix for display)
          if (loadedDna.brandIdentity?.website) {
            loadedDna.brandIdentity.website = normalizeWebsiteUrl(loadedDna.brandIdentity.website)
          }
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
          setTargetAudienceFormData({
            targetAudience: audienceFields.targetAudience || '',
            ageRange: Array.isArray(audienceFields.ageRange) ? audienceFields.ageRange : [],
            gender: audienceFields.gender || '',
            location: Array.isArray(audienceFields.location) ? audienceFields.location : [],
            incomeLevel: audienceFields.incomeLevel || '',
            businessType: audienceFields.businessType || '',
            platforms: Array.isArray(audienceFields.favoritePlatforms) ? audienceFields.favoritePlatforms : [],
            painPoints: audienceFields.painPoints || '',
            goals: audienceFields.goals || '',
            influencers: audienceFields.influencers || '',
            interests: Array.isArray(audienceFields.interests) ? audienceFields.interests : [],
            lifestyle: Array.isArray(audienceFields.lifestyle) ? audienceFields.lifestyle : [],
            buyingMotivations: Array.isArray(audienceFields.buyingMotivations) ? audienceFields.buyingMotivations : [],
            decisionStyles: Array.isArray(audienceFields.decisionStyle) ? audienceFields.decisionStyle : [],
            brandPerceptions: Array.isArray(audienceFields.brandPerception) ? audienceFields.brandPerception : [],
          })
        }

        // Load brand identity values
        if (loadedDna.brandIdentity) {
          // Load values - handle both array and string formats
          if (Array.isArray(loadedDna.brandIdentity.values)) {
            setSelectedValues(loadedDna.brandIdentity.values)
          } else if (loadedDna.brandIdentity.values) {
            setSelectedValues(parseValues(String(loadedDna.brandIdentity.values)))
          }
        }

        // Load content guidelines from contentGuidelines block
        if (loadedDna.contentGuidelines) {
          const guidelines = loadedDna.contentGuidelines;
          
          // Handle toneOfVoice - check both contentGuidelines and brandIdentity (for migration)
          let toneOfVoice: string[] = []
          if (guidelines.toneOfVoice) {
            if (Array.isArray(guidelines.toneOfVoice)) {
              toneOfVoice = guidelines.toneOfVoice
            } else if (typeof guidelines.toneOfVoice === 'string') {
              toneOfVoice = parseValues(guidelines.toneOfVoice)
            }
          } else if ((loadedDna.brandIdentity as Record<string, unknown>)?.toneOfVoice) {
            // Migration: move from brandIdentity to contentGuidelines (old data structure)
            const oldToneOfVoice = (loadedDna.brandIdentity as Record<string, unknown>).toneOfVoice
            if (typeof oldToneOfVoice === 'string') {
              toneOfVoice = parseValues(oldToneOfVoice)
            } else if (Array.isArray(oldToneOfVoice)) {
              toneOfVoice = oldToneOfVoice
            }
          }
          
          // Handle contentThemes - handle both string and array formats
          let contentThemes: string[] = []
          if (guidelines.contentThemes) {
            if (typeof guidelines.contentThemes === 'string') {
              contentThemes = parseValues(guidelines.contentThemes)
            } else if (Array.isArray(guidelines.contentThemes)) {
              contentThemes = guidelines.contentThemes
            }
          }
          
          setContentGuidelinesFormData({
            contentPurpose: Array.isArray(guidelines.contentPurpose) ? guidelines.contentPurpose : [],
            toneOfVoice,
            postStructure: Array.isArray(guidelines.postStructure) ? guidelines.postStructure : [],
            contentLength: guidelines.length || '',
            postingFrequency: guidelines.postingFrequency || '',
            contentThemes,
            contentFormats: guidelines.formats || [],
            doNotMention: guidelines.doNotMention || '',
            includeHashtags: guidelines.includeHashtags || '',
          })
        }

        // Load logo from brand DNA branding
        // Clear logo state first to prevent showing stale data
        setLogoUrl(undefined)
        setLogoPreview(null)
        if (loadedDna.brandIdentity?.branding?.logo) {
          setLogoUrl(loadedDna.brandIdentity.branding.logo)
          setLogoPreview(loadedDna.brandIdentity.branding.logo)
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
        
        // Mark initial load as complete after a short delay to prevent autosave on load
        setTimeout(() => {
          isInitialLoad.current = false
        }, 1000)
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

  // Autosave trigger function with debouncing (defined early so helper functions can use it)
  const triggerAutosave = useCallback(() => {
    // Skip autosave on initial load
    if (isInitialLoad.current) return
    
    // Clear existing timeout
    if (autosaveTimeoutRef.current) {
      clearTimeout(autosaveTimeoutRef.current)
    }
    
    // Set save status to saving
    setSaveStatus('saving')
    
    // Debounce autosave by 1.5 seconds
    autosaveTimeoutRef.current = setTimeout(() => {
      if (handleSaveRef.current) {
        handleSaveRef.current()
      }
    }, 1500)
  }, [])

  // Helper function to update brand identity fields
  const updateBrandIdentity = (field: keyof BrandIdentity, value: BrandIdentity[keyof BrandIdentity]) => {
    setBrandDna(prev => ({
      ...prev,
      brandIdentity: {
        ...prev.brandIdentity,
      [field]: value
      }
    }))
    triggerAutosave()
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
    triggerAutosave()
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
    triggerAutosave()
  }

  // Handle change for brand identity and content guidelines fields
  const handleChange = (field: string, value: string) => {
    const brandIdentityFields: (keyof BrandIdentity)[] = ['brandName', 'brandType', 'industry', 'tagline', 'mission', 'tone', 'energy', 'competitiveDifferentiators', 'website']
    const contentGuidelinesFields: (keyof ContentGuidelines)[] = ['contentThemes', 'doNotMention', 'toneOfVoice']
    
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

  // Autosave effect - triggers when form data changes
  useEffect(() => {
    if (!initialBrandDna || isInitialLoad.current) return
    
    // Skip autosave if we just saved (prevent false positives)
    if (justSaved.current) {
      return
    }

    // Trigger autosave when form data changes
    triggerAutosave()
  }, [brandDna, logoPreview, selectedFile, shouldDeleteLogo, targetAudienceFormData, contentGuidelinesFormData, triggerAutosave, initialBrandDna])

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

  const handleValuesChipsChange = (selected: string[]) => {
    // Limit to 5 selections
    const limited = selected.slice(0, MAX_CHIP_SELECTIONS)
    setSelectedValues(limited)
    handleChange('values', limited.join(', '))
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

  // Extract brand information from website
  const handleExtractFromWebsite = async () => {
    if (!currentWorkspace || !user || !brandDna.brandIdentity?.website) {
      toast.error('Website URL is required')
      return
    }

    setIsExtracting(true)
    
    // Show loading toast notification with blue text styling
    const toastId = toast.loading('Extracting brand information from website...', {
      description: 'This may take a minute. You can continue working.',
      duration: Infinity, // Keep it visible until we dismiss it
      className: '!bg-black border-border [&>div]:text-blue-600 [&>div>div]:text-blue-600',
      style: { backgroundColor: '#000000' },
    })
    
    try {
      const token = await user.getIdToken()
      const websiteUrl = brandDna.brandIdentity.website
      // Ensure URL has protocol
      const fullUrl = websiteUrl.startsWith('http://') || websiteUrl.startsWith('https://') 
        ? websiteUrl 
        : `https://${websiteUrl}`
      
      // Update toast to show progress with blue text styling
      toast.loading('Analyzing website content...', {
        id: toastId,
        description: 'Extracting brand identity, colors, fonts, and more...',
        className: '!bg-black border-border [&>div]:text-blue-600 [&>div>div]:text-blue-600',
        style: { backgroundColor: '#000000' },
      })
      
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
        const errorData = await response.json()
        throw new Error(errorData.error || 'Failed to extract brand information')
      }

      // Update toast to show processing with blue text styling
      toast.loading('Processing extracted data...', {
        id: toastId,
        description: 'Updating brand DNA fields...',
        className: '!bg-black border-border [&>div]:text-blue-600 [&>div>div]:text-blue-600',
        style: { backgroundColor: '#000000' },
      })

      const result = await response.json()
      const extractedData = result.data

      // Build the complete brand DNA data structure directly from extracted data
      // This ensures all fields are saved properly, similar to onboarding flow
      const brandDnaToSave: Partial<BrandDNA> = {
        workspaceId: currentWorkspace.id,
        updatedAt: new Date(),
      }

      // Build Brand Identity block from extracted data
      const brandIdentity: Partial<BrandIdentity> = {
        ...brandDna.brandIdentity, // Preserve existing data
      }
      
      // Add website if present
      if (brandDna.brandIdentity?.website) {
        brandIdentity.website = brandDna.brandIdentity.website
      }
      
      // Save branding information from Firecrawl
      if (extractedData.branding) {
        brandIdentity.branding = extractedData.branding
      }
      
      // Save structured brand data from Firecrawl to brandIdentity
      if (extractedData.brandData) {
        const brandData = extractedData.brandData
        
        if (brandData.brandName) brandIdentity.brandName = brandData.brandName
        if (brandData.brandType) brandIdentity.brandType = brandData.brandType as 'personal' | 'business'
        if (brandData.industry) brandIdentity.industry = brandData.industry
        if (brandData.tagline) brandIdentity.tagline = brandData.tagline
        if (brandData.mission) brandIdentity.mission = brandData.mission
        if (brandData.values && Array.isArray(brandData.values)) {
          brandIdentity.values = brandData.values
        }
        if (brandData.competitiveDifferentiators) {
          brandIdentity.competitiveDifferentiators = brandData.competitiveDifferentiators
        }
        if (brandData.tone) brandIdentity.tone = brandData.tone
        if (brandData.energy) brandIdentity.energy = brandData.energy
      }
      
      // Only add brandIdentity if it has data
      if (Object.keys(brandIdentity).length > 0) {
        brandDnaToSave.brandIdentity = brandIdentity as BrandIdentity
      }
      
      // Build Content Guidelines block (include toneOfVoice from brandData as array)
      const contentGuidelines: Partial<ContentGuidelines> = {
        ...brandDna.contentGuidelines, // Preserve existing data
      }
      
      if (extractedData.brandData?.toneOfVoice) {
        const toneOfVoiceArray = typeof extractedData.brandData.toneOfVoice === 'string'
          ? extractedData.brandData.toneOfVoice.split(',').map((t: string) => t.trim()).filter((t: string) => t)
          : Array.isArray(extractedData.brandData.toneOfVoice)
          ? extractedData.brandData.toneOfVoice
          : []
        
        if (toneOfVoiceArray.length > 0) {
          contentGuidelines.toneOfVoice = toneOfVoiceArray
        }
      }
      
      // Only add contentGuidelines if it has data
      if (Object.keys(contentGuidelines).length > 0) {
        brandDnaToSave.contentGuidelines = contentGuidelines as ContentGuidelines
      }
      
      // Build Target Audience block
      const targetAudienceFields: Partial<TargetAudience> = {}
      
      if (extractedData.targetAudienceData) {
        const audienceData = extractedData.targetAudienceData
        
        // Text-based first question: target audience
        if (audienceData.targetAudience && typeof audienceData.targetAudience === 'string' && audienceData.targetAudience.trim().length > 0) {
          targetAudienceFields.targetAudience = audienceData.targetAudience
        }
        
        // Demographics
        if (audienceData.ageRange && Array.isArray(audienceData.ageRange) && audienceData.ageRange.length > 0) {
          targetAudienceFields.ageRange = audienceData.ageRange
        }
        if (audienceData.gender) {
          targetAudienceFields.gender = audienceData.gender
        }
        if (audienceData.location && Array.isArray(audienceData.location) && audienceData.location.length > 0) {
          targetAudienceFields.location = audienceData.location
        }
        if (audienceData.incomeLevel) {
          targetAudienceFields.incomeLevel = audienceData.incomeLevel
        }
        if (audienceData.businessType) {
          targetAudienceFields.businessType = audienceData.businessType
        }
        
        // Psychographics
        if (audienceData.interests && Array.isArray(audienceData.interests) && audienceData.interests.length > 0) {
          targetAudienceFields.interests = audienceData.interests
        }
        if (audienceData.lifestyle && Array.isArray(audienceData.lifestyle) && audienceData.lifestyle.length > 0) {
          targetAudienceFields.lifestyle = audienceData.lifestyle
        }
        
        // Pain Points & Goals
        if (audienceData.painPoints && typeof audienceData.painPoints === 'string' && audienceData.painPoints.trim().length > 0) {
          targetAudienceFields.painPoints = audienceData.painPoints
        }
        if (audienceData.goals && typeof audienceData.goals === 'string' && audienceData.goals.trim().length > 0) {
          targetAudienceFields.goals = audienceData.goals
        }
        
        // Behavior & Habits
        if (audienceData.buyingMotivations && Array.isArray(audienceData.buyingMotivations) && audienceData.buyingMotivations.length > 0) {
          targetAudienceFields.buyingMotivations = audienceData.buyingMotivations
        }
        if (audienceData.decisionStyle && Array.isArray(audienceData.decisionStyle) && audienceData.decisionStyle.length > 0) {
          targetAudienceFields.decisionStyle = audienceData.decisionStyle
        }
        
        // Digital Behavior
        if (audienceData.favoritePlatforms && Array.isArray(audienceData.favoritePlatforms) && audienceData.favoritePlatforms.length > 0) {
          targetAudienceFields.favoritePlatforms = audienceData.favoritePlatforms
        }
        if (audienceData.influencers && typeof audienceData.influencers === 'string' && audienceData.influencers.trim().length > 0) {
          targetAudienceFields.influencers = audienceData.influencers
        }
        
        // Brand Relationship
        if (audienceData.brandPerception && Array.isArray(audienceData.brandPerception) && audienceData.brandPerception.length > 0) {
          targetAudienceFields.brandPerception = audienceData.brandPerception
        }
      }
      
      // Only add targetAudience if it has data
      if (Object.keys(targetAudienceFields).length > 0) {
        brandDnaToSave.targetAudience = targetAudienceFields as TargetAudience
      }
      
      // Remove any undefined values from the entire DNA before saving
      const cleanedDna = Object.fromEntries(
        Object.entries(brandDnaToSave).filter(([, value]) => value !== undefined)
      )
      
      // Save directly to database to ensure all data is persisted
      await DatabaseService.setDoc(
        `brand_dna/${currentWorkspace.id}`,
        cleanedDna as unknown as Record<string, unknown>
      )
      
      // Now update state to reflect the saved data
      // Update Brand Identity state
      if (extractedData.brandData) {
        const brandData = extractedData.brandData
        
        const updatedBrandIdentity: Partial<BrandIdentity> = {
          ...brandDna.brandIdentity,
        }
        
        if (brandData.brandName) updatedBrandIdentity.brandName = brandData.brandName
        if (brandData.brandType) updatedBrandIdentity.brandType = brandData.brandType as 'personal' | 'business'
        if (brandData.industry) updatedBrandIdentity.industry = brandData.industry
        if (brandData.tagline) updatedBrandIdentity.tagline = brandData.tagline
        if (brandData.mission) updatedBrandIdentity.mission = brandData.mission
        if (brandData.values && Array.isArray(brandData.values)) {
          updatedBrandIdentity.values = brandData.values
          setSelectedValues(brandData.values)
        }
        if (brandData.competitiveDifferentiators) {
          updatedBrandIdentity.competitiveDifferentiators = brandData.competitiveDifferentiators
        }
        if (brandData.tone) updatedBrandIdentity.tone = brandData.tone
        if (brandData.energy) updatedBrandIdentity.energy = brandData.energy
        
        if (extractedData.branding) {
          updatedBrandIdentity.branding = extractedData.branding
          // Update logo state if logo was extracted
          if (extractedData.branding.logo) {
            setLogoUrl(extractedData.branding.logo)
            setLogoPreview(extractedData.branding.logo)
          }
        }
        
        setBrandDna(prev => ({
          ...prev,
          brandIdentity: updatedBrandIdentity as BrandIdentity
        }))
      } else if (extractedData.branding) {
        setBrandDna(prev => ({
          ...prev,
          brandIdentity: {
            ...prev.brandIdentity,
            branding: extractedData.branding
          } as BrandIdentity
        }))
        // Update logo state if logo was extracted
        if (extractedData.branding.logo) {
          setLogoUrl(extractedData.branding.logo)
          setLogoPreview(extractedData.branding.logo)
        }
      }

      // Update Content Guidelines state
      if (extractedData.brandData?.toneOfVoice) {
        const toneOfVoiceArray = typeof extractedData.brandData.toneOfVoice === 'string'
          ? extractedData.brandData.toneOfVoice.split(',').map((t: string) => t.trim()).filter((t: string) => t)
          : Array.isArray(extractedData.brandData.toneOfVoice)
          ? extractedData.brandData.toneOfVoice
          : []
        if (toneOfVoiceArray.length > 0) {
          setBrandDna(prev => ({
            ...prev,
            contentGuidelines: {
              ...prev.contentGuidelines,
              toneOfVoice: toneOfVoiceArray
            } as ContentGuidelines
          }))
          
          setContentGuidelinesFormData(prev => ({
            ...prev,
            toneOfVoice: toneOfVoiceArray
          }))
        }
      }

      // Update Target Audience state
      if (extractedData.targetAudienceData) {
        const audienceData = extractedData.targetAudienceData
        
        const updatedTargetAudience: Partial<TargetAudienceFormData> = {
          ...targetAudienceFormData,
        }
        
        if (audienceData.targetAudience) updatedTargetAudience.targetAudience = audienceData.targetAudience
        if (audienceData.ageRange && Array.isArray(audienceData.ageRange)) {
          updatedTargetAudience.ageRange = audienceData.ageRange
        }
        if (audienceData.gender) updatedTargetAudience.gender = audienceData.gender
        if (audienceData.location && Array.isArray(audienceData.location)) {
          updatedTargetAudience.location = audienceData.location
        }
        if (audienceData.incomeLevel) updatedTargetAudience.incomeLevel = audienceData.incomeLevel
        if (audienceData.businessType) updatedTargetAudience.businessType = audienceData.businessType
        if (audienceData.interests && Array.isArray(audienceData.interests)) {
          updatedTargetAudience.interests = audienceData.interests
        }
        if (audienceData.lifestyle && Array.isArray(audienceData.lifestyle)) {
          updatedTargetAudience.lifestyle = audienceData.lifestyle
        }
        if (audienceData.painPoints) updatedTargetAudience.painPoints = audienceData.painPoints
        if (audienceData.goals) updatedTargetAudience.goals = audienceData.goals
        if (audienceData.buyingMotivations && Array.isArray(audienceData.buyingMotivations)) {
          updatedTargetAudience.buyingMotivations = audienceData.buyingMotivations
        }
        if (audienceData.decisionStyle && Array.isArray(audienceData.decisionStyle)) {
          updatedTargetAudience.decisionStyles = audienceData.decisionStyle
        }
        if (audienceData.favoritePlatforms && Array.isArray(audienceData.favoritePlatforms)) {
          updatedTargetAudience.platforms = audienceData.favoritePlatforms
        }
        if (audienceData.influencers) updatedTargetAudience.influencers = audienceData.influencers
        if (audienceData.brandPerception && Array.isArray(audienceData.brandPerception)) {
          updatedTargetAudience.brandPerceptions = audienceData.brandPerception
        }
        
        setTargetAudienceFormData(updatedTargetAudience as TargetAudienceFormData)
      }

      // Update initial brand DNA to reflect saved data
      const savedBrandDna = {
        ...cleanedDna,
        brandIdentity: brandIdentity as BrandIdentity,
        targetAudience: targetAudienceFields as TargetAudience,
        contentGuidelines: contentGuidelines as ContentGuidelines
      } as BrandDNA
      setInitialBrandDna(savedBrandDna)
      
      // Update toast to show saving with blue text styling
      toast.loading('Saving extracted data...', {
        id: toastId,
        description: 'Persisting brand information...',
        className: '!bg-black border-border [&>div]:text-blue-600 [&>div>div]:text-blue-600',
        style: { backgroundColor: '#000000' },
      })
      
      // Data has already been saved directly to database above
          // Dismiss loading toast and show success
          toast.dismiss(toastId)
          toast.success('Brand information extracted and saved successfully!', {
            description: 'All fields have been updated with extracted data.',
            duration: 5000,
            className: '!bg-[#131720] border-0 [&>div]:text-green-500 [&>div>div]:text-green-500 [&>div>svg]:text-green-500',
            style: { backgroundColor: '#131720' },
          })
    } catch (error) {
      console.error('Error extracting brand info:', error)
      // Dismiss loading toast and show error
      toast.dismiss(toastId)
      toast.error('Failed to extract brand information', {
        description: error instanceof Error ? error.message : 'Please try again later.',
        duration: 5000,
        className: '!bg-[#131720] border-0 [&>div]:text-red-500 [&>div>div]:text-red-500 [&>div>svg]:text-red-500',
        style: { backgroundColor: '#131720' },
      })
    } finally {
      setIsExtracting(false)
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
      // Trigger autosave after logo is selected
      triggerAutosave()
    }
    reader.readAsDataURL(file)
  }

  // Cleanup autosave timeout on unmount
  useEffect(() => {
    return () => {
      if (autosaveTimeoutRef.current) {
        clearTimeout(autosaveTimeoutRef.current)
      }
    }
  }, [])

  const handleSave = useCallback(async () => {
    if (!currentWorkspace) return

    setSaveStatus('saving')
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
            setSaveStatus('error');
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
      
      // Preserve business context data (managed in Knowledge Base page)
      // Knowledge base fields (products, caseStudies, metrics, recentNews, contentAssets) 
      // are now stored in the knowledge_base collection, not in brand_dna

      // Build Target Audience block from form data
      const targetAudienceFields: Partial<TargetAudience> = {
        // Text-based first question
        targetAudience: targetAudienceFormData.targetAudience || undefined,
        
        // Demographics
        ageRange: targetAudienceFormData.ageRange.length > 0 ? targetAudienceFormData.ageRange : undefined,
        gender: targetAudienceFormData.gender || undefined,
        location: targetAudienceFormData.location.length > 0 ? targetAudienceFormData.location : undefined,
        incomeLevel: targetAudienceFormData.incomeLevel || undefined,
        businessType: targetAudienceFormData.businessType || undefined,
        
        // Psychographics
        interests: targetAudienceFormData.interests.length > 0 ? targetAudienceFormData.interests : undefined,
        lifestyle: targetAudienceFormData.lifestyle.length > 0 ? targetAudienceFormData.lifestyle : undefined,
        
        // Pain Points & Goals
        painPoints: targetAudienceFormData.painPoints || undefined,
        goals: targetAudienceFormData.goals || undefined,
        influencers: targetAudienceFormData.influencers || undefined,
        
        // Behavior & Habits
        buyingMotivations: targetAudienceFormData.buyingMotivations.length > 0 ? targetAudienceFormData.buyingMotivations : undefined,
        decisionStyle: targetAudienceFormData.decisionStyles.length > 0 ? targetAudienceFormData.decisionStyles : undefined,
        
        // Digital Behavior
        favoritePlatforms: targetAudienceFormData.platforms.length > 0 ? targetAudienceFormData.platforms : undefined,
        
        // Brand Relationship
        brandPerception: targetAudienceFormData.brandPerceptions.length > 0 ? targetAudienceFormData.brandPerceptions : undefined
      }

      // Clean targetAudienceFields - remove undefined values (Firebase doesn't allow undefined)
      const cleanedTargetAudience = Object.fromEntries(
        Object.entries(targetAudienceFields).filter(([, value]) => value !== undefined)
      ) as Partial<TargetAudience>

      // Build Content Guidelines block from form data
      const contentGuidelinesData: Partial<ContentGuidelines> = {
        contentThemes: contentGuidelinesFormData.contentThemes.length > 0 ? contentGuidelinesFormData.contentThemes.join(', ') : brandDna.contentGuidelines?.contentThemes,
        doNotMention: contentGuidelinesFormData.doNotMention || brandDna.contentGuidelines?.doNotMention,
        toneOfVoice: contentGuidelinesFormData.toneOfVoice.length > 0 ? contentGuidelinesFormData.toneOfVoice : undefined,
        formats: contentGuidelinesFormData.contentFormats.length > 0 ? contentGuidelinesFormData.contentFormats : undefined,
        length: contentGuidelinesFormData.contentLength || undefined,
        postStructure: contentGuidelinesFormData.postStructure.length > 0 ? contentGuidelinesFormData.postStructure : undefined,
        includeHashtags: contentGuidelinesFormData.includeHashtags || undefined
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
      
      setSaveStatus('saved')
      // Reset saved status after 2 seconds
      setTimeout(() => {
        setSaveStatus('idle')
      }, 2000)
      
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
        setLogoUrl(logoPreview)
      } else if (shouldDeleteLogo) {
        setLogoUrl(undefined)
      }
      
      // Reset file selection state
      setSelectedFile(null)
      setShouldDeleteLogo(false)
      setIsFromOnboarding(false)
      
      // Set flag to prevent reload effect from running after refreshData
      justSaved.current = true
      
      // Refresh workspace data to update logo in context (after all state updates)
      await refreshData()
      
      // Reset justSaved flag after a brief delay to allow change detection to work again
      // This ensures the change detection effect can run properly for future changes
      setTimeout(() => {
        justSaved.current = false
      }, 100)
    } catch (error) {
      console.error('Error saving brand profile:', error)
      setSaveStatus('error')
      toast.error('Failed to save brand DNA')
      // Reset error status after 3 seconds
      setTimeout(() => {
        setSaveStatus('idle')
      }, 3000)
    }
  }, [currentWorkspace, brandDna, selectedValues, targetAudienceFormData, contentGuidelinesFormData, logoUrl, logoPreview, selectedFile, shouldDeleteLogo, isFromOnboarding, user, userProfile, updateUserProfile, refreshUserProfile, refreshData])

  // Store handleSave in ref so triggerAutosave can call it
  useEffect(() => {
    handleSaveRef.current = handleSave
  }, [handleSave])

  if (!currentWorkspace || isLoading) {
    return <BrandedLoading variant="inline" />
  }

  return (
    <div className="flex-1 overflow-auto px-8 xl:px-12 2xl:px-16 py-6 bg-white relative">
      <div className="max-w-[1600px] mx-auto space-y-8">
        {/* Tabs Layout */}
        <Tabs defaultValue="brand-identity" className="w-full">
          <TabsList className="bg-white border border-gray-200 rounded-lg p-1 h-auto shadow-sm mb-6">
            <TabsTrigger 
              value="brand-identity" 
              className="flex items-center gap-2 px-4 py-2.5 data-[state=active]:bg-palette-navy data-[state=active]:text-white data-[state=active]:font-semibold transition-all duration-200"
            >
              <Heart className="h-4 w-4" />
              Brand Identity
              <span className="text-xs opacity-80">({progress.brandIdentity}%)</span>
            </TabsTrigger>
            <TabsTrigger 
              value="target-audience" 
              className="flex items-center gap-2 px-4 py-2.5 data-[state=active]:bg-palette-navy data-[state=active]:text-white data-[state=active]:font-semibold transition-all duration-200"
            >
              <Users className="h-4 w-4" />
              Target Audience
              <span className="text-xs opacity-80">({progress.targetAudience}%)</span>
            </TabsTrigger>
            <TabsTrigger 
              value="content-guidelines" 
              className="flex items-center gap-2 px-4 py-2.5 data-[state=active]:bg-palette-navy data-[state=active]:text-white data-[state=active]:font-semibold transition-all duration-200"
            >
              <FileText className="h-4 w-4" />
              Content Guidelines
              <span className="text-xs opacity-80">({progress.contentGuidelines}%)</span>
            </TabsTrigger>
          </TabsList>

          {/* Brand Identity Tab */}
          <TabsContent value="brand-identity" className="mt-0">
            <div className="space-y-8">
              {/* Brand Logo Section - Card Style */}
              <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm hover:shadow-md transition-shadow">
                <div className="space-y-4">
                  <div className="flex items-center gap-2 mb-4">
                    <div className="p-2 bg-gradient-to-br from-red-50 to-red-100 rounded-lg">
                      <ImageIcon className="h-5 w-5 text-red-600" />
                    </div>
                    <Label className="text-palette-navy text-base font-semibold">
                      Brand Logo
                    </Label>
                  </div>
                  <div className="flex items-start gap-6">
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
                        <div className="relative w-32 h-32 rounded-xl overflow-hidden bg-gradient-to-br from-gray-50 to-gray-100 shadow-lg hover:shadow-xl transition-all group-hover:scale-105 ring-2 ring-gray-200 group-hover:ring-gray-300">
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
                                  className="object-contain p-2"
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
                                  className="object-contain p-2"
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
                          <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors flex items-center justify-center">
                            <div className="bg-white/90 backdrop-blur-sm rounded-full p-2 opacity-0 group-hover:opacity-100 transition-opacity">
                              <Camera className="w-5 h-5 text-gray-700" />
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="w-32 h-32 rounded-xl border-2 border-dashed border-gray-300 hover:border-gray-400 transition-colors cursor-pointer bg-gradient-to-br from-gray-50 to-white flex items-center justify-center group">
                          <div className="text-center">
                            <div className="p-3 bg-gray-100 rounded-lg mx-auto mb-2 group-hover:bg-gray-200 transition-colors w-fit">
                              <Camera className="w-6 h-6 text-gray-500" />
                            </div>
                            <p className="text-xs text-gray-500 font-medium">Upload Logo</p>
                          </div>
                        </div>
                      )}
                    </div>
                    <div className="flex-1 pt-2">
                      <p className="text-sm text-gray-600 mb-2">
                        Your brand logo helps establish visual identity across all content.
                      </p>
                      <p className="text-xs text-gray-500">
                        Square image recommended, max 5MB. PNG or JPG format.
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Basic Information Section */}
              <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm">
                <div className="flex items-center gap-2 mb-6">
                  <div className="p-2 bg-gradient-to-br from-blue-50 to-blue-100 rounded-lg">
                    <Building2 className="h-5 w-5 text-blue-600" />
                  </div>
                  <h3 className="text-lg font-semibold text-palette-navy">Basic Information</h3>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-5 xl:gap-4 2xl:gap-3">
                {/* Website URL */}
                <div className="space-y-2.5 md:col-span-2 lg:col-span-3 xl:col-span-4 2xl:col-span-5">
                  <Label htmlFor="website" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                    <Globe className="h-4 w-4 text-gray-600" />
                    Website URL
                    <Badge variant="outline" className="ml-auto text-xs bg-gray-50 text-gray-500 border-gray-200 font-normal">
                      Optional
                    </Badge>
                  </Label>
                  <div className="relative">
                    {/* Globe icon */}
                    <div className={`absolute left-3 top-1/2 -translate-y-1/2 flex items-center pointer-events-none z-10 transition-colors ${
                      websiteError 
                        ? 'text-red-500' 
                        : 'text-gray-500'
                    }`}>
                      <Globe className="w-4 h-4" />
                    </div>
                    
                    {/* https:// prefix */}
                    <div className="absolute left-10 top-1/2 -translate-y-1/2 flex items-center pointer-events-none z-10">
                      <span className={`text-sm font-medium transition-colors ${
                        websiteError 
                          ? 'text-red-500' 
                          : 'text-gray-600'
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
                      className={`bg-white border-2 transition-all duration-200 h-11 pl-24 pr-12 text-base ${
                        websiteError 
                          ? 'border-red-300 focus:border-red-500 focus:ring-2 focus:ring-red-500/20' 
                          : 'border-gray-200 hover:border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20'
                      } ${
                        brandDna.brandIdentity?.website 
                          ? 'font-semibold text-palette-navy' 
                          : 'font-normal text-gray-600 placeholder:text-gray-400'
                      }`}
                    />
                    
                    {/* Status icon on the right */}
                    {websiteError && (
                      <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none animate-in fade-in">
                        <div className="flex items-center justify-center w-6 h-6 rounded-full bg-red-100">
                          <AlertCircle className="w-4 h-4 text-red-600" />
                        </div>
                      </div>
                    )}
                    {!websiteError && brandDna.brandIdentity?.website && (
                      <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none animate-in fade-in">
                        <div className="flex items-center justify-center w-6 h-6 rounded-full bg-green-100">
                          <CheckCircle2 className="w-4 h-4 text-green-600" />
                        </div>
                      </div>
                    )}
                  </div>
                  
                  {/* Extract button */}
                  {!websiteError && brandDna.brandIdentity?.website && (
                    <div className="mt-2">
                      <Button
                        type="button"
                        onClick={handleExtractFromWebsite}
                        disabled={isExtracting}
                        className="w-full bg-purple-600 hover:bg-purple-700 text-white border-0 shadow-sm hover:shadow-md transition-all"
                      >
                        {isExtracting ? (
                          <>
                            <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                            Extracting brand information...
                          </>
                        ) : (
                          <>
                            <Sparkles className="w-4 h-4 mr-2" />
                            Extract Brand Information from Website
                          </>
                        )}
                      </Button>
                    </div>
                  )}
                  
                  {websiteError && (
                    <div className="flex items-start gap-2 p-3 bg-red-50 border-2 border-red-200 rounded-lg animate-in fade-in slide-in-from-top-1">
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
                    <Building2 className="h-4 w-4 text-gray-600" />
                    Brand Name
                    <span className="text-red-500 font-semibold">*</span>
                  </Label>
                  <Input
                    id="brandName"
                    value={brandDna.brandIdentity?.brandName || ''}
                    onChange={(e) => handleChange('brandName', e.target.value)}
                    placeholder="e.g., Acme Corp"
                    className="bg-white border-2 border-gray-200 hover:border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 placeholder:text-gray-400 transition-all h-11"
                  />
                </div>

                {/* Brand Type */}
                <div className="space-y-2.5">
                  <Label htmlFor="brandType" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                    <User className="h-4 w-4 text-gray-600" />
                    Brand Type
                    <span className="text-red-500 font-semibold">*</span>
                  </Label>
                  <Select
                    value={brandDna.brandIdentity?.brandType || ''}
                    onValueChange={(value) => handleChange('brandType', value)}
                  >
                    <SelectTrigger className="bg-white border-2 border-gray-200 hover:border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 h-11 transition-all">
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
                    <Briefcase className="h-4 w-4 text-gray-600" />
                    Industry
                    <span className="text-red-500 font-semibold">*</span>
                  </Label>
                  <Select
                    value={INDUSTRY_OPTIONS.includes(brandDna.brandIdentity?.industry || '') ? (brandDna.brandIdentity?.industry || '') : brandDna.brandIdentity?.industry ? 'Other' : ''}
                    onValueChange={handleIndustryChange}
                  >
                    <SelectTrigger className="bg-white border-2 border-gray-200 hover:border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 h-11 transition-all">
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
                      className="bg-white border-2 border-gray-200 hover:border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 mt-2 h-10"
                    />
                  )}
                </div>

                {/* Tagline / Slogan */}
                <div className="space-y-2.5 md:col-span-2 lg:col-span-1">
                  <Label htmlFor="tagline" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                    <Tag className="h-4 w-4 text-gray-600" />
                    Tagline / Slogan
                    <Badge variant="outline" className="ml-auto text-xs bg-gray-50 text-gray-500 border-gray-200 font-normal">
                      Optional
                    </Badge>
                  </Label>
                  <Input
                    id="tagline"
                    value={brandDna.brandIdentity?.tagline || ''}
                    onChange={(e) => handleChange('tagline', e.target.value)}
                    placeholder="e.g., Innovation that inspires"
                    className="bg-white border-2 border-gray-200 hover:border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 placeholder:text-gray-400 transition-all h-11"
                  />
                </div>
                </div>
              </div>

              {/* Colors Section */}
              <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm">
                <div className="flex items-center gap-2 mb-6">
                  <div className="p-2 bg-gradient-to-br from-purple-50 to-purple-100 rounded-lg">
                    <Palette className="h-5 w-5 text-purple-600" />
                  </div>
                  <h3 className="text-lg font-semibold text-palette-navy">Color Palette</h3>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-4">
                  {['primary', 'secondary', 'accent', 'background', 'textPrimary', 'textSecondary'].map((colorKey) => {
                    const hex = brandDna.brandIdentity?.branding?.colors?.[colorKey as keyof typeof brandDna.brandIdentity.branding.colors] || '';
                    const label = colorKey === 'textPrimary' ? 'Text Primary' : colorKey === 'textSecondary' ? 'Text Secondary' : colorKey.charAt(0).toUpperCase() + colorKey.slice(1);
                      return (
                      <div key={colorKey} className="flex flex-col gap-3 p-4 rounded-lg border-2 border-gray-100 hover:border-gray-200 bg-gradient-to-br from-gray-50/50 to-white transition-all hover:shadow-md">
                        <div className="flex items-center gap-3">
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
                              className="w-12 h-12 rounded-lg shadow-md cursor-pointer border-2 border-white ring-2 ring-gray-200 hover:ring-gray-300 transition-all [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch]:rounded-lg [&::-moz-color-swatch]:border-0 [&::-moz-color-swatch]:rounded-lg"
                              style={{ 
                                backgroundColor: hex || '#000000',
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
                              className="absolute -top-1 -right-1 w-6 h-6 bg-white rounded-full shadow-md border-2 border-gray-200 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity hover:bg-gray-50 hover:scale-110"
                              title="Copy hex"
                            >
                              {copiedHex === hex && hex ? (
                                <Check className="w-3.5 h-3.5 text-green-600" />
                              ) : (
                                <Copy className="w-3.5 h-3.5 text-gray-600" />
                              )}
                            </button>
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-semibold text-gray-800 truncate">{label}</p>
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
                              className="h-8 text-sm px-2 py-1 w-full bg-white border border-gray-200 rounded-md focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 transition-all font-mono"
                              pattern="^#[0-9A-Fa-f]{6}$"
                            />
                          </div>
                        </div>
                      </div>
                      );
                  })}
                </div>
              </div>

              {/* Fonts Section */}
              <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm">
                <div className="flex items-center gap-2 mb-6">
                  <div className="p-2 bg-gradient-to-br from-indigo-50 to-indigo-100 rounded-lg">
                    <FileText className="h-5 w-5 text-indigo-600" />
                  </div>
                  <h3 className="text-lg font-semibold text-palette-navy">Typography</h3>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-5">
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
                      <div key={typographyKey} className="space-y-3 p-4 rounded-lg border-2 border-gray-100 hover:border-gray-200 bg-gradient-to-br from-gray-50/50 to-white transition-all">
                        <Label className="text-sm font-semibold text-gray-700">{label}</Label>
                        <div>
                          {showChip ? (
                            <div className="flex items-center gap-2 p-3 bg-white border-2 border-gray-200 rounded-lg hover:border-gray-300 transition-all">
                              <span className="flex-1 text-sm font-medium text-palette-navy" style={{ fontFamily: fontValue }}>
                                {fontValue}
                              </span>
                              <button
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
                                  triggerAutosave();
                                }}
                                className="p-1 rounded-md hover:bg-red-50 transition-colors group"
                              >
                                <X className="h-4 w-4 text-gray-400 group-hover:text-red-500 transition-colors" />
                              </button>
                            </div>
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
                                  triggerAutosave();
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
                                triggerAutosave();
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

              {/* Brand Story Section */}
              <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm">
                <div className="flex items-center gap-2 mb-6">
                  <div className="p-2 bg-gradient-to-br from-green-50 to-green-100 rounded-lg">
                    <Target className="h-5 w-5 text-green-600" />
                  </div>
                  <h3 className="text-lg font-semibold text-palette-navy">Brand Story</h3>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* Mission Statement */}
                  <div className="space-y-3">
                    <Label htmlFor="mission" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                      <Target className="h-4 w-4 text-gray-600" />
                      Mission Statement
                      <span className="text-red-500 font-semibold">*</span>
                    </Label>
                    <Textarea
                      id="mission"
                      value={brandDna.brandIdentity?.mission || ''}
                      onChange={(e) => handleChange('mission', e.target.value)}
                      placeholder="Describe your brand's purpose and what you aim to achieve"
                      className="bg-white border-2 border-gray-200 hover:border-gray-300 focus:border-green-500 focus:ring-2 focus:ring-green-500/20 min-h-[120px] placeholder:text-gray-400 transition-all resize-y"
                    />
                  </div>

                  {/* What Makes You Unique */}
                  <div className="space-y-3">
                    <Label htmlFor="competitiveDifferentiators" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                      <Lightbulb className="h-4 w-4 text-gray-600" />
                      What Makes You Unique?
                      <span className="text-red-500 font-semibold">*</span>
                    </Label>
                    <Textarea
                      id="competitiveDifferentiators"
                      value={brandDna.brandIdentity?.competitiveDifferentiators || ''}
                      onChange={(e) => handleChange('competitiveDifferentiators', e.target.value)}
                      placeholder="Describe what sets your brand apart from competitors"
                      className="bg-white border-2 border-gray-200 hover:border-gray-300 focus:border-green-500 focus:ring-2 focus:ring-green-500/20 min-h-[120px] placeholder:text-gray-400 transition-all resize-y"
                    />
                  </div>
                </div>
              </div>

              {/* Brand Personality Section */}
              <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm">
                <div className="flex items-center gap-2 mb-6">
                  <div className="p-2 bg-gradient-to-br from-orange-50 to-orange-100 rounded-lg">
                    <Brain className="h-5 w-5 text-orange-600" />
                  </div>
                  <h3 className="text-lg font-semibold text-palette-navy">Brand Personality</h3>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* Tone */}
                  <div className="space-y-3">
                    <Label htmlFor="tone" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                      <Megaphone className="h-4 w-4 text-gray-600" />
                      Tone
                      <span className="text-red-500 font-semibold">*</span>
                    </Label>
                    <Textarea
                      id="tone"
                      value={brandDna.brandIdentity?.tone || ''}
                      onChange={(e) => handleChange('tone', e.target.value)}
                      placeholder="Brand tone (e.g., Professional, Casual, Friendly)"
                      className="bg-white border-2 border-gray-200 hover:border-gray-300 focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 min-h-[100px] placeholder:text-gray-400 transition-all resize-y"
                    />
                  </div>

                  {/* Energy */}
                  <div className="space-y-3">
                    <Label htmlFor="energy" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                      <Brain className="h-4 w-4 text-gray-600" />
                      Energy
                      <span className="text-red-500 font-semibold">*</span>
                    </Label>
                    <Textarea
                      id="energy"
                      value={brandDna.brandIdentity?.energy || ''}
                      onChange={(e) => handleChange('energy', e.target.value)}
                      placeholder="Brand energy (e.g., Energetic, Calm, Professional, Playful)"
                      className="bg-white border-2 border-gray-200 hover:border-gray-300 focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 min-h-[100px] placeholder:text-gray-400 transition-all resize-y"
                    />
                  </div>
                </div>
              </div>

              {/* Core Values Section */}
              <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm">
                <div className="flex items-center gap-2 mb-6">
                  <div className="p-2 bg-gradient-to-br from-amber-50 to-amber-100 rounded-lg">
                    <Shield className="h-5 w-5 text-amber-600" />
                  </div>
                  <div className="flex-1">
                    <h3 className="text-lg font-semibold text-palette-navy flex items-center gap-2">
                      Core Values
                      <span className="text-red-500 font-semibold">*</span>
                    </h3>
                    <p className="text-xs text-gray-500 mt-1">Select up to {MAX_CHIP_SELECTIONS} values that represent your brand</p>
                  </div>
                  <Badge variant="outline" className="text-sm font-medium border-gray-300 bg-gray-50">
                    {selectedValues.length} / {MAX_CHIP_SELECTIONS}
                  </Badge>
                </div>
                <div className="space-y-4">
                  <MultiSelectChips
                    options={VALUES_OPTIONS}
                    selected={selectedValues}
                    onChange={handleValuesChipsChange}
                    colorClass="bg-palette-navy"
                  />
                  <div className="pt-2 border-t border-gray-100">
                    <Input
                      id="values"
                      value={valuesInput}
                      onChange={(e) => setValuesInput(e.target.value)}
                      onKeyDown={handleAddValueChip}
                      placeholder="Type and press Enter to add a custom value..."
                      className="bg-white border-2 border-gray-200 hover:border-gray-300 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 placeholder:text-gray-400 transition-all h-10"
                    />
                  </div>
                </div>
              </div>
            </div>
          </TabsContent>

          {/* Target Audience Tab */}
          <TabsContent value="target-audience" className="mt-0">
            <TargetAudienceForm
              data={targetAudienceFormData}
              onChange={(data) => {
                setTargetAudienceFormData(data)
                triggerAutosave()
              }}
              showFullForm={true}
            />
          </TabsContent>

          {/* Content Guidelines Tab */}
          <TabsContent value="content-guidelines" className="mt-0">
            <ContentGuidelinesForm
              data={contentGuidelinesFormData}
              onChange={(data) => {
                setContentGuidelinesFormData(data)
                triggerAutosave()
              }}
              showFullForm={true}
              showCampaignFields={false}
            />
          </TabsContent>

        </Tabs>
      </div>

      {/* Autosave Status Indicator */}
      {saveStatus !== 'idle' && (
        <div className="fixed bottom-6 right-6 z-50">
          <div className={`flex items-center gap-2 px-4 py-2.5 rounded-lg shadow-lg border-2 transition-all ${
            saveStatus === 'saving' 
              ? 'bg-blue-50 border-blue-200 text-blue-700' 
              : saveStatus === 'saved'
              ? 'bg-green-50 border-green-200 text-green-700'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}>
            {saveStatus === 'saving' && (
              <>
                <div className="w-4 h-4 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
                <span className="text-sm font-medium">Saving...</span>
              </>
            )}
            {saveStatus === 'saved' && (
              <>
                <CheckCircle2 className="w-4 h-4" />
                <span className="text-sm font-medium">Saved</span>
              </>
            )}
            {saveStatus === 'error' && (
              <>
                <AlertCircle className="w-4 h-4" />
                <span className="text-sm font-medium">Save failed</span>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

