"use client"

import React, { useState, useEffect } from 'react'
import { useWorkspace } from '@/contexts/workspace-context'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { DatabaseService } from '@/services/database-service'
import { BrandProfile } from '@/types/database'
import { toast } from 'sonner'
import { Save, Globe, Building2, Heart, Users, FileText, Target, Briefcase, Tag, Lightbulb, Shield, MessageSquare, Megaphone, Palette, Ban, X, CheckCircle2, AlertCircle } from 'lucide-react'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { Progress } from '@/components/ui/progress'

// Predefined options for multi-select fields
const INDUSTRY_OPTIONS = [
  'Technology', 'Healthcare', 'Finance', 'E-commerce', 'Education',
  'Real Estate', 'Fashion', 'Food & Beverage', 'Travel', 'Entertainment',
  'Professional Services', 'Manufacturing', 'Non-profit', 'Other'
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
  const { currentWorkspace } = useWorkspace()
  
  const [isSaving, setIsSaving] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [brandProfile, setBrandProfile] = useState<BrandProfile>({
    workspaceId: '',
    website: '',
    brandName: '',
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
    doNotMention: ''
  })

  // Selected chips state
  const [selectedIndustries, setSelectedIndustries] = useState<string[]>([])
  const [selectedTones, setSelectedTones] = useState<string[]>([])
  const [selectedPersonalities, setSelectedPersonalities] = useState<string[]>([])
  const [selectedValues, setSelectedValues] = useState<string[]>([])
  const [selectedContentThemes, setSelectedContentThemes] = useState<string[]>([])

  // Helper function to parse comma-separated values
  const parseValues = (value: string): string[] => {
    return value ? value.split(',').map(v => v.trim()).filter(v => v) : []
  }

  // Update chip selections when brand profile changes
  useEffect(() => {
    setSelectedIndustries(parseValues(brandProfile.industry))
    setSelectedTones(parseValues(brandProfile.toneOfVoice))
    setSelectedPersonalities(parseValues(brandProfile.brandPersonality))
    setSelectedValues(parseValues(brandProfile.values))
    setSelectedContentThemes(parseValues(brandProfile.contentThemes))
  }, [brandProfile.industry, brandProfile.toneOfVoice, brandProfile.brandPersonality, brandProfile.values, brandProfile.contentThemes])

  useEffect(() => {
    const loadBrandProfile = async () => {
      if (!currentWorkspace) return
      
      setIsLoading(true)
      
      // Reset brand profile state to default values first
      setBrandProfile({
        workspaceId: currentWorkspace.id,
        website: '',
        brandName: '',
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
        doNotMention: ''
      })
      
      try {
        // Load brand profile from standalone collection
        const brandProfileDoc = await DatabaseService.getDoc(
          `brand_profiles/${currentWorkspace.id}`
        )
        
        if (brandProfileDoc.exists()) {
          const profileData = brandProfileDoc.data() as BrandProfile
          setBrandProfile(profileData)
        } else {
          // Initialize with workspace name if no profile exists
          setBrandProfile(prev => ({
            ...prev,
            brandName: currentWorkspace.name
          }))
        }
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
        doNotMention: ''
      })
      setIsLoading(false)
    }
  }, [currentWorkspace])

  const handleChange = (field: keyof BrandProfile, value: string) => {
    setBrandProfile(prev => ({
      ...prev,
      [field]: value
    }))
  }

  // Handlers for chip selections
  const handleIndustryChipsChange = (selected: string[]) => {
    setSelectedIndustries(selected)
    handleChange('industry', selected.join(', '))
  }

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

  const handleSave = async () => {
    if (!currentWorkspace) return

    setIsSaving(true)
    try {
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
          <p className="text-muted-foreground">Define your brand identity to help AI generate content that matches your voice and values.</p>
        </div>

        {/* Profile Completion Bar */}
        <Card className={`border-2 shadow-lg transition-all duration-300 ${
          isProfileComplete 
            ? 'bg-gradient-to-br from-green-50 to-emerald-50 border-green-300/60' 
            : 'bg-gradient-to-br from-amber-50 to-orange-50 border-amber-300/60'
        }`}>
          <CardContent className="pt-4 pb-4">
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
          </CardContent>
        </Card>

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
                <Label htmlFor="industry" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                  <Briefcase className="h-4 w-4 text-green-500" />
                  Industry
                </Label>
                <div className="p-3 bg-gray-50/60 rounded-lg border border-gray-200/60">
                  <MultiSelectChips
                    options={INDUSTRY_OPTIONS}
                    selected={selectedIndustries}
                    onChange={handleIndustryChipsChange}
                    colorClass="bg-green-500"
                  />
                </div>
                <Input
                  id="industry"
                  value={brandProfile.industry}
                  onChange={(e) => handleChange('industry', e.target.value)}
                  placeholder="Or add custom industries..."
                  className="bg-gray-50/80 border-gray-300 hover:border-gray-400 focus:border-green-500 focus:ring-2 focus:ring-green-500/20 placeholder:text-gray-400 text-sm transition-colors"
                />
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

        {/* Save Button */}
        <div className="flex items-center justify-end gap-3 pb-6 pt-2">
          <Button
            onClick={handleSave}
            disabled={isSaving}
            size="lg"
            className="bg-gradient-to-r from-palette-gold to-yellow-400 hover:from-palette-gold/90 hover:to-yellow-400/90 text-palette-navy font-semibold shadow-lg hover:shadow-xl transition-all duration-300 px-8 py-6 text-base group"
          >
            {isSaving ? (
              <>
                <div className="w-5 h-5 border-2 border-palette-navy border-t-transparent rounded-full animate-spin mr-2" />
                Saving...
              </>
            ) : (
              <>
                <Save className="h-5 w-5 mr-2 group-hover:scale-110 transition-transform duration-300" />
                Save Brand Profile
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
  )
}

