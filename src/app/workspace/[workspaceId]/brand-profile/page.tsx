"use client"

import React, { useState, useEffect, useRef } from 'react'
import { useWorkspace } from '@/contexts/workspace-context'
import { useSearchParams } from 'next/navigation'
import { useAuth } from '@/components/auth/auth-context'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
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
import { DatabaseService } from '@/services/database-service'
import { BrandProfile } from '@/types/database'
import { UserProfileUpdate } from '@/types/user'
import { toast } from 'sonner'
import { Save, Globe, Building2, Heart, Users, FileText, Target, Briefcase, Tag, Lightbulb, Shield, MessageSquare, Megaphone, Palette, Ban, X, CheckCircle2, AlertCircle, Camera, Image as ImageIcon, Loader2, User } from 'lucide-react'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { Progress } from '@/components/ui/progress'
import { StorageService } from '@/services/storage-service'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import Image from 'next/image'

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

const PERSONALITY_OPTIONS = [
  'Innovative', 'Trustworthy', 'Bold', 'Caring', 'Playful',
  'Sophisticated', 'Down-to-earth', 'Adventurous', 'Reliable', 'Creative'
]

const VALUES_OPTIONS = [
  'Innovation', 'Integrity', 'Sustainability', 'Customer-first', 'Quality',
  'Transparency', 'Collaboration', 'Excellence', 'Diversity', 'Growth'
]

const CONTENT_THEMES_OPTIONS = [
  'Product Education', 'Industry Insights', 'Customer Stories', 'Behind-the-scenes',
  'Tips & How-tos', 'Company News', 'Thought Leadership', 'Case Studies', 'Trends & Analysis'
]

// Multi-select chip component
interface MultiSelectChipsProps {
  options: string[]
  selected: string[]
  onChange: (selected: string[]) => void
  colorClass?: string
}

function MultiSelectChips({ options, selected, onChange, colorClass = 'bg-palette-blue' }: MultiSelectChipsProps) {
  const toggleOption = (option: string) => {
    if (selected.includes(option)) {
      onChange(selected.filter(item => item !== option))
    } else {
      onChange([...selected, option])
    }
  }

  return (
    <div className="flex flex-wrap gap-2.5">
      {options.map((option) => {
        const isSelected = selected.includes(option)
        return (
          <Badge
            key={option}
            variant="outline"
            className={`cursor-pointer transition-all duration-200 hover:scale-105 active:scale-95 border ${
              isSelected 
                ? `${colorClass} text-white hover:brightness-110 border-transparent shadow-sm` 
                : 'bg-white border-gray-300 text-palette-navy hover:border-gray-400 hover:bg-gray-50/80 hover:shadow-sm'
            } px-3 py-1.5 text-sm font-medium`}
            onClick={() => toggleOption(option)}
          >
            {option}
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
  const [brandProfile, setBrandProfile] = useState<BrandProfile>({
    workspaceId: '',
    website: '',
    brandName: '',
    brandType: undefined,
    industry: '',
    tagline: '',
    mission: '',
    values: '',
    targetAudience: '',
    toneOfVoice: '',
    brandPersonality: '',
    keyMessages: '',
    competitiveDifferentiators: '',
    contentThemes: '',
    doNotMention: '',
    branding: undefined
  })

  // Selected chips state (for other multi-select fields)
  const [selectedTones, setSelectedTones] = useState<string[]>([])
  const [selectedPersonalities, setSelectedPersonalities] = useState<string[]>([])
  const [selectedValues, setSelectedValues] = useState<string[]>([])
  const [selectedContentThemes, setSelectedContentThemes] = useState<string[]>([])
  const [industryOtherValue, setIndustryOtherValue] = useState<string>('')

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
    setSelectedPersonalities(parseValues(brandProfile.brandPersonality))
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
  }, [brandProfile.toneOfVoice, brandProfile.brandPersonality, brandProfile.values, brandProfile.contentThemes, brandProfile.industry, industryOtherValue])

  useEffect(() => {
    const loadBrandProfile = async () => {
      if (!currentWorkspace) return
      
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
        targetAudience: '',
        toneOfVoice: '',
        brandPersonality: '',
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
            targetAudience: '',
            toneOfVoice: '',
            brandPersonality: '',
            keyMessages: '',
            competitiveDifferentiators: '',
            contentThemes: '',
            doNotMention: '',
            branding: undefined
          }
        }
        
        setBrandProfile(loadedProfile)

        // Load workspace logo
        if (currentWorkspace.logoUrl) {
          setLogoUrl(currentWorkspace.logoUrl)
          setLogoPreview(currentWorkspace.logoUrl)
          setInitialLogoUrl(currentWorkspace.logoUrl)
        } else {
          setInitialLogoUrl(undefined)
        }

        // Store initial state for change detection (use the loaded profile)
        setInitialBrandProfile({ ...loadedProfile })
        setHasUnsavedChanges(false)
      } catch (error) {
        console.error('Error loading brand profile:', error)
        toast.error('Failed to load brand profile')
      } finally {
        setIsLoading(false)
      }
    }

    loadBrandProfile()
  }, [currentWorkspace])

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
        targetAudience: '',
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

    // Check if logo has changed
    const logoChanged = (logoPreview !== null && logoPreview !== initialLogoUrl) || 
                       (selectedFile !== null) || 
                       (shouldDeleteLogo && initialLogoUrl !== undefined)

    setHasUnsavedChanges(profileChanged || logoChanged)
  }, [brandProfile, logoPreview, selectedFile, shouldDeleteLogo, initialBrandProfile, initialLogoUrl])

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

  const handleTonesChipsChange = (selected: string[]) => {
    setSelectedTones(selected)
    handleChange('toneOfVoice', selected.join(', '))
  }

  const handlePersonalitiesChipsChange = (selected: string[]) => {
    setSelectedPersonalities(selected)
    handleChange('brandPersonality', selected.join(', '))
  }

  const handleValuesChipsChange = (selected: string[]) => {
    setSelectedValues(selected)
    handleChange('values', selected.join(', '))
  }

  const handleContentThemesChipsChange = (selected: string[]) => {
    setSelectedContentThemes(selected)
    handleChange('contentThemes', selected.join(', '))
  }

  // Calculate completion percentage
  const calculateCompletion = (): number => {
    const requiredFields = [
      { field: brandProfile.brandName, weight: 2 }, // Brand name is critical
      { field: brandProfile.industry, weight: 1 },
      { field: brandProfile.mission, weight: 2 },
      { field: brandProfile.values, weight: 1 },
      { field: brandProfile.targetAudience, weight: 2 },
      { field: brandProfile.toneOfVoice, weight: 1 },
      { field: brandProfile.brandPersonality, weight: 1 },
      { field: brandProfile.keyMessages, weight: 1 },
      { field: brandProfile.contentThemes, weight: 1 },
    ]

    const totalWeight = requiredFields.reduce((sum, item) => sum + item.weight, 0)
    const filledWeight = requiredFields.reduce((sum, item) => {
      return sum + (item.field && item.field.trim() ? item.weight : 0)
    }, 0)

    return Math.round((filledWeight / totalWeight) * 100)
  }

  const completionPercentage = calculateCompletion()
  const isProfileComplete = completionPercentage === 100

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

      // Save brand profile to standalone collection
      await DatabaseService.setDoc(
        `brand_profiles/${currentWorkspace.id}`,
        brandProfile as unknown as Record<string, unknown>
      )
      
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
      
      toast.success('Brand profile saved successfully!')
      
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
          console.error('[Brand Profile] Error completing onboarding:', onboardingError)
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
      toast.error('Failed to save brand profile')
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
    <div className="flex-1 overflow-auto p-6 bg-sidebar">
      <div className="max-w-7xl mx-auto space-y-8">
        {/* Header Section */}
        <div className="space-y-2">
          <h1 className="text-3xl font-bold text-palette-navy">Brand Profile</h1>
          <p className="text-muted-foreground">Define your brand identity to help AI generate content that matches your identity.</p>
        </div>

        {/* Profile Completion Bar */}
        <div className={`rounded-lg transition-all duration-300 ${
          isProfileComplete 
            ? 'bg-gradient-to-br from-green-50 to-emerald-50' 
            : 'bg-gradient-to-br from-amber-50 to-orange-50'
        }`}>
          <div className="pt-4 pb-4 px-6">
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-6">
                <div className="flex items-start gap-3 flex-1">
                  {isProfileComplete ? (
                    <div className="w-10 h-10 bg-gradient-to-br from-green-500 to-emerald-600 rounded-full flex items-center justify-center flex-shrink-0 shadow-md">
                      <CheckCircle2 className="h-6 w-6 text-white" />
                    </div>
                  ) : (
                    <div className="w-10 h-10 bg-gradient-to-br from-amber-500 to-orange-600 rounded-full flex items-center justify-center flex-shrink-0 shadow-md">
                      <AlertCircle className="h-6 w-6 text-white" />
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <h3 className={`text-lg font-bold ${
                        isProfileComplete ? 'text-green-800' : 'text-amber-800'
                      }`}>
                        Profile Completion: {completionPercentage}%
                      </h3>
                    </div>
                    <p className={`text-sm leading-snug ${
                      isProfileComplete ? 'text-green-700/90' : 'text-amber-700/90'
                    }`}>
                      {isProfileComplete ? (
                        <>
                          <CheckCircle2 className="inline h-3.5 w-3.5 mr-1 align-middle" />
                          Profile complete! Ready for AI-powered post generation.
                        </>
                      ) : (
                        <>
                          Complete essential fields (Brand Name, Mission, Target Audience) to unlock AI post generation.
                        </>
                      )}
                    </p>
                  </div>
                </div>
                <div className="text-right flex-shrink-0 bg-white/60 rounded-lg px-3 py-2 backdrop-blur-sm border border-white/40">
                  <div className={`text-3xl font-bold ${
                    isProfileComplete ? 'text-green-600' : 'text-amber-600'
                  }`}>
                    {completionPercentage}%
                  </div>
                  <div className="text-xs font-medium text-gray-600 mt-0.5">
                    {isProfileComplete ? 'Complete' : 'In Progress'}
                  </div>
                </div>
              </div>
              
              {/* Progress Bar */}
              <div className="space-y-1">
                <Progress 
                  value={completionPercentage} 
                  className="h-1.5 bg-white/60 shadow-inner"
                  indicatorClassName={isProfileComplete ? 'bg-gradient-to-r from-green-500 to-emerald-600' : 'bg-gradient-to-r from-amber-500 to-orange-600'}
                />
                {!isProfileComplete && (
                  <p className="text-xs text-amber-700/80 leading-tight">
                    <strong>Tip:</strong> More details = better AI content matching your brand voice and values.
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Branding Information */}
        {brandProfile.branding && (
          <Card className="border border-gray-300 bg-white shadow-md hover:shadow-xl transition-all duration-300 group">
            <CardHeader className="border-b border-gray-200/60 bg-gradient-to-r from-indigo-50/50 to-transparent">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 bg-gradient-to-br from-indigo-500 to-indigo-600 rounded-xl flex items-center justify-center shadow-md group-hover:scale-110 transition-transform duration-300">
                  <Palette className="h-6 w-6 text-white" />
                </div>
                <div>
                  <CardTitle className="text-palette-navy text-lg font-semibold">Branding</CardTitle>
                  <CardDescription className="text-sm mt-0.5">Visual identity extracted from your website</CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-6 pt-6">
              {/* Logo */}
              {brandProfile.branding.logo && (
                <div className="space-y-2.5">
                  <Label className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                    <ImageIcon className="h-4 w-4 text-indigo-500" />
                    Extracted Logo
                  </Label>
                  <div className="flex items-center gap-4">
                    <div className="relative w-24 h-24 border-2 border-gray-300 rounded-lg overflow-hidden bg-gray-50">
                      <Image
                        src={brandProfile.branding.logo}
                        alt="Brand logo"
                        fill
                        className="object-contain"
                        unoptimized
                        onError={(e) => {
                          const target = e.target as HTMLImageElement;
                          target.style.display = 'none';
                        }}
                      />
                    </div>
                    <div className="flex-1">
                      <p className="text-sm text-gray-600 break-all">{brandProfile.branding.logo}</p>
                    </div>
                  </div>
                </div>
              )}

              {/* Colors */}
              {brandProfile.branding.colors && (
                <div className="space-y-2.5">
                  <Label className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                    <Palette className="h-4 w-4 text-indigo-500" />
                    Color Palette
                  </Label>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                    {brandProfile.branding.colors.primary && (
                      <div className="flex items-center gap-2 p-2 bg-gray-50 rounded-lg border border-gray-200">
                        <div 
                          className="w-8 h-8 rounded border border-gray-300"
                          style={{ backgroundColor: brandProfile.branding.colors.primary }}
                        />
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-medium text-gray-700">Primary</p>
                          <p className="text-xs text-gray-500 truncate">{brandProfile.branding.colors.primary}</p>
                        </div>
                      </div>
                    )}
                    {brandProfile.branding.colors.secondary && (
                      <div className="flex items-center gap-2 p-2 bg-gray-50 rounded-lg border border-gray-200">
                        <div 
                          className="w-8 h-8 rounded border border-gray-300"
                          style={{ backgroundColor: brandProfile.branding.colors.secondary }}
                        />
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-medium text-gray-700">Secondary</p>
                          <p className="text-xs text-gray-500 truncate">{brandProfile.branding.colors.secondary}</p>
                        </div>
                      </div>
                    )}
                    {brandProfile.branding.colors.accent && (
                      <div className="flex items-center gap-2 p-2 bg-gray-50 rounded-lg border border-gray-200">
                        <div 
                          className="w-8 h-8 rounded border border-gray-300"
                          style={{ backgroundColor: brandProfile.branding.colors.accent }}
                        />
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-medium text-gray-700">Accent</p>
                          <p className="text-xs text-gray-500 truncate">{brandProfile.branding.colors.accent}</p>
                        </div>
                      </div>
                    )}
                    {brandProfile.branding.colors.background && (
                      <div className="flex items-center gap-2 p-2 bg-gray-50 rounded-lg border border-gray-200">
                        <div 
                          className="w-8 h-8 rounded border border-gray-300"
                          style={{ backgroundColor: brandProfile.branding.colors.background }}
                        />
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-medium text-gray-700">Background</p>
                          <p className="text-xs text-gray-500 truncate">{brandProfile.branding.colors.background}</p>
                        </div>
                      </div>
                    )}
                    {brandProfile.branding.colors.textPrimary && (
                      <div className="flex items-center gap-2 p-2 bg-gray-50 rounded-lg border border-gray-200">
                        <div 
                          className="w-8 h-8 rounded border border-gray-300"
                          style={{ backgroundColor: brandProfile.branding.colors.textPrimary }}
                        />
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-medium text-gray-700">Text Primary</p>
                          <p className="text-xs text-gray-500 truncate">{brandProfile.branding.colors.textPrimary}</p>
                        </div>
                      </div>
                    )}
                    {brandProfile.branding.colors.textSecondary && (
                      <div className="flex items-center gap-2 p-2 bg-gray-50 rounded-lg border border-gray-200">
                        <div 
                          className="w-8 h-8 rounded border border-gray-300"
                          style={{ backgroundColor: brandProfile.branding.colors.textSecondary }}
                        />
                        <div className="flex-1 min-w-0">
                          <p className="text-xs font-medium text-gray-700">Text Secondary</p>
                          <p className="text-xs text-gray-500 truncate">{brandProfile.branding.colors.textSecondary}</p>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Fonts */}
              {brandProfile.branding.fonts && brandProfile.branding.fonts.length > 0 && (
                <div className="space-y-2.5">
                  <Label className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                    <FileText className="h-4 w-4 text-indigo-500" />
                    Fonts
                  </Label>
                  <div className="flex flex-wrap gap-2">
                    {brandProfile.branding.fonts.map((font, index) => (
                      <Badge
                        key={index}
                        variant="outline"
                        className="bg-indigo-50 text-indigo-700 border-indigo-200 px-3 py-1"
                        style={{ fontFamily: font.family }}
                      >
                        {font.family}
                      </Badge>
                    ))}
                  </div>
                </div>
              )}

              {/* Typography */}
              {brandProfile.branding.typography?.fontFamilies && (
                <div className="space-y-2.5">
                  <Label className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                    <FileText className="h-4 w-4 text-indigo-500" />
                    Typography
                  </Label>
                  <div className="space-y-2">
                    {brandProfile.branding.typography.fontFamilies.primary && (
                      <div className="p-3 bg-gray-50 rounded-lg border border-gray-200">
                        <p className="text-xs font-medium text-gray-700 mb-1">Primary Font</p>
                        <p className="text-sm text-gray-600" style={{ fontFamily: brandProfile.branding.typography.fontFamilies.primary }}>
                          {brandProfile.branding.typography.fontFamilies.primary}
                        </p>
                      </div>
                    )}
                    {brandProfile.branding.typography.fontFamilies.heading && (
                      <div className="p-3 bg-gray-50 rounded-lg border border-gray-200">
                        <p className="text-xs font-medium text-gray-700 mb-1">Heading Font</p>
                        <p className="text-sm text-gray-600" style={{ fontFamily: brandProfile.branding.typography.fontFamilies.heading }}>
                          {brandProfile.branding.typography.fontFamilies.heading}
                        </p>
                      </div>
                    )}
                    {brandProfile.branding.typography.fontFamilies.code && (
                      <div className="p-3 bg-gray-50 rounded-lg border border-gray-200">
                        <p className="text-xs font-medium text-gray-700 mb-1">Code Font</p>
                        <p className="text-sm text-gray-600" style={{ fontFamily: brandProfile.branding.typography.fontFamilies.code }}>
                          {brandProfile.branding.typography.fontFamilies.code}
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {/* Two Column Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Brand Basics */}
          <Card className="border border-gray-300 bg-white shadow-md hover:shadow-xl transition-all duration-300 group">
            <CardHeader className="border-b border-gray-200/60 bg-gradient-to-r from-blue-50/50 to-transparent">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 bg-gradient-to-br from-blue-500 to-blue-600 rounded-xl flex items-center justify-center shadow-md group-hover:scale-110 transition-transform duration-300">
                  <Building2 className="h-6 w-6 text-white" />
                </div>
                <div>
                  <CardTitle className="text-palette-navy text-lg font-semibold">Brand Basics</CardTitle>
                  <CardDescription className="text-sm mt-0.5">Essential information about your brand</CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-5 pt-6">
              {/* Brand Logo - Moved to top */}
              <div className="space-y-2.5">
                <Label className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                  <ImageIcon className="h-4 w-4 text-purple-500" />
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
                      <div className="relative w-24 h-24 border-2 border-gray-300 rounded-lg overflow-hidden bg-gray-50 hover:border-gray-400 transition-all group-hover:opacity-80">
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
                      <Avatar className="w-24 h-24 border-2 border-gray-300 hover:border-gray-400 transition-colors cursor-pointer">
                        <AvatarFallback className="bg-gray-100 text-gray-400 hover:bg-gray-200">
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

              <div className="space-y-2.5">
                <Label htmlFor="website" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                  <Globe className="h-4 w-4 text-blue-500" />
                  Website URL
                  <Badge variant="outline" className="ml-auto text-xs bg-gray-100/80 text-gray-600 border-gray-300/60 font-normal">
                    Optional
                  </Badge>
                </Label>
                <Input
                  id="website"
                  type="url"
                  value={brandProfile.website}
                  onChange={(e) => handleChange('website', e.target.value)}
                  placeholder="https://www.yourwebsite.com"
                  className="bg-gray-50/80 border-gray-300 hover:border-gray-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 placeholder:text-gray-400 transition-colors"
                />
              </div>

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
                  className="bg-gray-50/80 border-gray-300 hover:border-gray-400 focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20 placeholder:text-gray-400 transition-colors"
                />
              </div>

              <div className="space-y-2.5">
                <Label htmlFor="brandType" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                  <User className="h-4 w-4 text-blue-500" />
                  Brand Type
                </Label>
                <Select
                  value={brandProfile.brandType || ''}
                  onValueChange={(value) => handleChange('brandType', value)}
                >
                  <SelectTrigger className="bg-gray-50/80 border-gray-300 hover:border-gray-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20">
                    <SelectValue placeholder="Select brand type" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="personal">Personal</SelectItem>
                    <SelectItem value="business">Business</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2.5">
                <Label htmlFor="industry" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                  <Briefcase className="h-4 w-4 text-green-500" />
                  Industry
                </Label>
                <Select
                  value={INDUSTRY_OPTIONS.includes(brandProfile.industry) ? brandProfile.industry : brandProfile.industry ? 'Other' : ''}
                  onValueChange={handleIndustryChange}
                >
                  <SelectTrigger className="bg-gray-50/80 border-gray-300 hover:border-gray-400 focus:border-green-500 focus:ring-2 focus:ring-green-500/20">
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
                    className="bg-gray-50/80 border-gray-300 hover:border-gray-400 focus:border-green-500 focus:ring-2 focus:ring-green-500/20 placeholder:text-gray-400 text-sm transition-colors"
                  />
                )}
              </div>

              <div className="space-y-2.5">
                <Label htmlFor="tagline" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                  <Tag className="h-4 w-4 text-orange-500" />
                  Tagline / Slogan
                  <Badge variant="outline" className="ml-auto text-xs bg-gray-100/80 text-gray-600 border-gray-300/60 font-normal">
                    Optional
                  </Badge>
                </Label>
                <Input
                  id="tagline"
                  value={brandProfile.tagline}
                  onChange={(e) => handleChange('tagline', e.target.value)}
                  placeholder="e.g., Innovation that inspires"
                  className="bg-gray-50/80 border-gray-300 hover:border-gray-400 focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 placeholder:text-gray-400 transition-colors"
                />
              </div>
            </CardContent>
          </Card>

          {/* Brand Identity */}
          <Card className="border border-gray-300 bg-white shadow-md hover:shadow-xl transition-all duration-300 group">
            <CardHeader className="border-b border-gray-200/60 bg-gradient-to-r from-red-50/50 to-transparent">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 bg-gradient-to-br from-red-500 to-red-600 rounded-xl flex items-center justify-center shadow-md group-hover:scale-110 transition-transform duration-300">
                  <Heart className="h-6 w-6 text-white" />
                </div>
                <div>
                  <CardTitle className="text-palette-navy text-lg font-semibold">Brand Identity</CardTitle>
                  <CardDescription className="text-sm mt-0.5">What your brand stands for</CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-5 pt-6">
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
                  className="bg-gray-50/80 border-gray-300 hover:border-gray-400 focus:border-red-500 focus:ring-2 focus:ring-red-500/20 min-h-[100px] placeholder:text-gray-400 transition-colors resize-y"
                />
              </div>

              <div className="space-y-2.5">
                <Label htmlFor="values" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                  <Shield className="h-4 w-4 text-indigo-500" />
                  Core Values
                </Label>
                <div className="p-3 bg-gray-50/60 rounded-lg border border-gray-200/60">
                  <MultiSelectChips
                    options={VALUES_OPTIONS}
                    selected={selectedValues}
                    onChange={handleValuesChipsChange}
                    colorClass="bg-indigo-500"
                  />
                </div>
                <Textarea
                  id="values"
                  value={brandProfile.values}
                  onChange={(e) => handleChange('values', e.target.value)}
                  placeholder="Or add custom values..."
                  className="bg-gray-50/80 border-gray-300 hover:border-gray-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 min-h-[60px] placeholder:text-gray-400 text-sm transition-colors resize-y"
                />
              </div>

              <div className="space-y-2.5">
                <Label htmlFor="competitiveDifferentiators" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                  <Lightbulb className="h-4 w-4 text-yellow-500" />
                  What Makes You Unique?
                  <Badge variant="outline" className="ml-auto text-xs bg-gray-100/80 text-gray-600 border-gray-300/60 font-normal">
                    Optional
                  </Badge>
                </Label>
                <Textarea
                  id="competitiveDifferentiators"
                  value={brandProfile.competitiveDifferentiators}
                  onChange={(e) => handleChange('competitiveDifferentiators', e.target.value)}
                  placeholder="Describe what sets your brand apart from competitors"
                  className="bg-gray-50/80 border-gray-300 hover:border-gray-400 focus:border-yellow-500 focus:ring-2 focus:ring-yellow-500/20 min-h-[80px] placeholder:text-gray-400 transition-colors resize-y"
                />
              </div>
            </CardContent>
          </Card>

          {/* Target Audience & Voice */}
          <Card className="border border-gray-300 bg-white shadow-md hover:shadow-xl transition-all duration-300 group">
            <CardHeader className="border-b border-gray-200/60 bg-gradient-to-r from-green-50/50 to-transparent">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 bg-gradient-to-br from-green-500 to-green-600 rounded-xl flex items-center justify-center shadow-md group-hover:scale-110 transition-transform duration-300">
                  <Users className="h-6 w-6 text-white" />
                </div>
                <div>
                  <CardTitle className="text-palette-navy text-lg font-semibold">Audience & Voice</CardTitle>
                  <CardDescription className="text-sm mt-0.5">Who you&apos;re speaking to and how you communicate</CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-5 pt-6">
              <div className="space-y-2.5">
                <Label htmlFor="targetAudience" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                  <Users className="h-4 w-4 text-green-500" />
                  Target Audience
                </Label>
                <Textarea
                  id="targetAudience"
                  value={brandProfile.targetAudience}
                  onChange={(e) => handleChange('targetAudience', e.target.value)}
                  placeholder="Describe your ideal customers (demographics, interests, pain points)"
                  className="bg-gray-50/80 border-gray-300 hover:border-gray-400 focus:border-green-500 focus:ring-2 focus:ring-green-500/20 min-h-[100px] placeholder:text-gray-400 transition-colors resize-y"
                />
              </div>

              <div className="space-y-2.5">
                <Label htmlFor="toneOfVoice" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                  <MessageSquare className="h-4 w-4 text-cyan-500" />
                  Tone of Voice
                </Label>
                <div className="p-3 bg-gray-50/60 rounded-lg border border-gray-200/60">
                  <MultiSelectChips
                    options={TONE_OPTIONS}
                    selected={selectedTones}
                    onChange={handleTonesChipsChange}
                    colorClass="bg-cyan-500"
                  />
                </div>
                <Textarea
                  id="toneOfVoice"
                  value={brandProfile.toneOfVoice}
                  onChange={(e) => handleChange('toneOfVoice', e.target.value)}
                  placeholder="Or describe your custom tone..."
                  className="bg-gray-50/80 border-gray-300 hover:border-gray-400 focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20 min-h-[60px] placeholder:text-gray-400 text-sm transition-colors resize-y"
                />
              </div>

              <div className="space-y-2.5">
                <Label htmlFor="brandPersonality" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                  <Palette className="h-4 w-4 text-pink-500" />
                  Brand Personality
                </Label>
                <div className="p-3 bg-gray-50/60 rounded-lg border border-gray-200/60">
                  <MultiSelectChips
                    options={PERSONALITY_OPTIONS}
                    selected={selectedPersonalities}
                    onChange={handlePersonalitiesChipsChange}
                    colorClass="bg-pink-500"
                  />
                </div>
                <Textarea
                  id="brandPersonality"
                  value={brandProfile.brandPersonality}
                  onChange={(e) => handleChange('brandPersonality', e.target.value)}
                  placeholder="Or describe custom personality traits..."
                  className="bg-gray-50/80 border-gray-300 hover:border-gray-400 focus:border-pink-500 focus:ring-2 focus:ring-pink-500/20 min-h-[60px] placeholder:text-gray-400 text-sm transition-colors resize-y"
                />
              </div>
            </CardContent>
          </Card>

          {/* Content Guidelines */}
          <Card className="border border-gray-300 bg-white shadow-md hover:shadow-xl transition-all duration-300 group">
            <CardHeader className="border-b border-gray-200/60 bg-gradient-to-r from-purple-50/50 to-transparent">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 bg-gradient-to-br from-purple-500 to-purple-600 rounded-xl flex items-center justify-center shadow-md group-hover:scale-110 transition-transform duration-300">
                  <FileText className="h-6 w-6 text-white" />
                </div>
                <div>
                  <CardTitle className="text-palette-navy text-lg font-semibold">Content Guidelines</CardTitle>
                  <CardDescription className="text-sm mt-0.5">What to include and what to avoid</CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-5 pt-6">
              <div className="space-y-2.5">
                <Label htmlFor="keyMessages" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                  <Megaphone className="h-4 w-4 text-purple-500" />
                  Key Messages
                </Label>
                <Textarea
                  id="keyMessages"
                  value={brandProfile.keyMessages}
                  onChange={(e) => handleChange('keyMessages', e.target.value)}
                  placeholder="Important messages you want to consistently communicate"
                  className="bg-gray-50/80 border-gray-300 hover:border-gray-400 focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20 min-h-[100px] placeholder:text-gray-400 transition-colors resize-y"
                />
              </div>

              <div className="space-y-2.5">
                <Label htmlFor="contentThemes" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                  <FileText className="h-4 w-4 text-teal-500" />
                  Preferred Content Themes
                </Label>
                <div className="p-3 bg-gray-50/60 rounded-lg border border-gray-200/60">
                  <MultiSelectChips
                    options={CONTENT_THEMES_OPTIONS}
                    selected={selectedContentThemes}
                    onChange={handleContentThemesChipsChange}
                    colorClass="bg-teal-500"
                  />
                </div>
                <Textarea
                  id="contentThemes"
                  value={brandProfile.contentThemes}
                  onChange={(e) => handleChange('contentThemes', e.target.value)}
                  placeholder="Or add custom content themes..."
                  className="bg-gray-50/80 border-gray-300 hover:border-gray-400 focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 min-h-[60px] placeholder:text-gray-400 text-sm transition-colors resize-y"
                />
              </div>

              <div className="space-y-2.5">
                <Label htmlFor="doNotMention" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                  <Ban className="h-4 w-4 text-red-500" />
                  Topics to Avoid
                  <Badge variant="outline" className="ml-auto text-xs bg-gray-100/80 text-gray-600 border-gray-300/60 font-normal">
                    Optional
                  </Badge>
                </Label>
                <Textarea
                  id="doNotMention"
                  value={brandProfile.doNotMention}
                  onChange={(e) => handleChange('doNotMention', e.target.value)}
                  placeholder="Sensitive topics, competitors, or subjects you prefer not to discuss"
                  className="bg-gray-50/80 border-gray-300 hover:border-gray-400 focus:border-red-500 focus:ring-2 focus:ring-red-500/20 min-h-[80px] placeholder:text-gray-400 transition-colors resize-y"
                />
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Fixed Save Button - Bottom Right (appears when there are unsaved changes or when coming from onboarding) */}
        {(hasUnsavedChanges || isFromOnboarding) && (
          <div className="fixed bottom-6 right-6 z-50">
            <Button
              onClick={handleSave}
              disabled={isSaving}
              className="bg-gradient-to-r from-palette-gold to-yellow-400 hover:from-palette-gold/90 hover:to-yellow-400/90 text-palette-navy font-semibold shadow-2xl hover:shadow-3xl transition-all duration-200 px-6 py-6 text-lg rounded-full h-auto"
              size="lg"
              title="Save brand profile changes"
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
    </div>
  )
}

