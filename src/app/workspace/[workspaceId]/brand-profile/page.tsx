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
    <div className="flex flex-wrap gap-2">
      {options.map((option) => {
        const isSelected = selected.includes(option)
        return (
          <Badge
            key={option}
            variant="outline"
            className={`cursor-pointer transition-all hover:scale-105 border-transparent ${
              isSelected 
                ? `${colorClass} text-white hover:brightness-110` 
                : 'bg-white border-gray-300 text-palette-navy hover:border-gray-400 hover:bg-gray-50'
            }`}
            onClick={() => toggleOption(option)}
          >
            {option}
            {isSelected && <X className="ml-1 h-3 w-3" />}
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
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Profile Completion Bar */}
        <Card className={`border-2 shadow-md ${
          isProfileComplete 
            ? 'bg-green-50 border-green-300' 
            : 'bg-amber-50 border-amber-300'
        }`}>
          <CardContent className="pt-6 pb-6">
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-start gap-3 flex-1">
                  {isProfileComplete ? (
                    <div className="w-10 h-10 bg-green-500 rounded-full flex items-center justify-center flex-shrink-0">
                      <CheckCircle2 className="h-6 w-6 text-white" />
                    </div>
                  ) : (
                    <div className="w-10 h-10 bg-amber-500 rounded-full flex items-center justify-center flex-shrink-0">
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
                    <p className={`text-sm leading-relaxed ${
                      isProfileComplete ? 'text-green-700' : 'text-amber-700'
                    }`}>
                      {isProfileComplete ? (
                        <>
                          <CheckCircle2 className="inline h-4 w-4 mr-1" />
                          Your brand profile is complete! You can now generate AI-powered posts for your campaigns.
                        </>
                      ) : (
                        <>
                          Complete your brand profile to unlock AI-powered post generation. 
                          Fill in all essential fields (Brand Name, Mission, Target Audience, etc.) to reach 100%.
                        </>
                      )}
                    </p>
                  </div>
                </div>
                <div className="text-right flex-shrink-0">
                  <div className={`text-3xl font-bold ${
                    isProfileComplete ? 'text-green-600' : 'text-amber-600'
                  }`}>
                    {completionPercentage}%
                  </div>
                  <div className="text-xs text-gray-600 mt-1">
                    {isProfileComplete ? 'Complete' : 'In Progress'}
                  </div>
                </div>
              </div>
              
              {/* Progress Bar */}
              <div className="space-y-2">
                <Progress 
                  value={completionPercentage} 
                  className="h-3 bg-white/50"
                  indicatorClassName={isProfileComplete ? 'bg-green-500' : 'bg-amber-500'}
                />
                {!isProfileComplete && (
                  <p className="text-xs text-amber-700">
                    <strong>Help AI Understand Your Brand:</strong> The more details you add about your brand, the better the AI can match your brand&apos;s target audience, goals, voice and values.
                  </p>
                )}
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Two Column Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Brand Basics */}
          <Card className="border-gray-300 bg-white shadow-sm hover:shadow-md transition-shadow">
            <CardHeader>
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-blue-500/10 rounded-lg flex items-center justify-center">
                  <Building2 className="h-5 w-5 text-blue-500" />
                </div>
                <div>
                  <CardTitle className="text-palette-navy">Brand Basics</CardTitle>
                  <CardDescription>Essential information about your brand</CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="website" className="text-palette-navy flex items-center gap-2">
                  <Globe className="h-4 w-4 text-blue-500" />
                  Website URL
                  <Badge variant="outline" className="ml-auto text-xs bg-gray-100 text-gray-600 border-gray-300">
                    Optional
                  </Badge>
                </Label>
                <Input
                  id="website"
                  type="url"
                  value={brandProfile.website}
                  onChange={(e) => handleChange('website', e.target.value)}
                  placeholder="https://www.yourwebsite.com"
                  className="bg-gray-50 border-gray-300 placeholder:text-gray-400"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="brandName" className="text-palette-navy flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-purple-500" />
                  Brand Name
                </Label>
                <Input
                  id="brandName"
                  value={brandProfile.brandName}
                  onChange={(e) => handleChange('brandName', e.target.value)}
                  placeholder="e.g., Acme Corp"
                  className="bg-gray-50 border-gray-300 placeholder:text-gray-400"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="industry" className="text-palette-navy flex items-center gap-2">
                  <Briefcase className="h-4 w-4 text-green-500" />
                  Industry
                </Label>
                <MultiSelectChips
                  options={INDUSTRY_OPTIONS}
                  selected={selectedIndustries}
                  onChange={handleIndustryChipsChange}
                  colorClass="bg-green-500"
                />
                <Input
                  id="industry"
                  value={brandProfile.industry}
                  onChange={(e) => handleChange('industry', e.target.value)}
                  placeholder="Or add custom industries..."
                  className="bg-gray-50 border-gray-300 placeholder:text-gray-400 text-sm"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="tagline" className="text-palette-navy flex items-center gap-2">
                  <Tag className="h-4 w-4 text-orange-500" />
                  Tagline / Slogan
                  <Badge variant="outline" className="ml-auto text-xs bg-gray-100 text-gray-600 border-gray-300">
                    Optional
                  </Badge>
                </Label>
                <Input
                  id="tagline"
                  value={brandProfile.tagline}
                  onChange={(e) => handleChange('tagline', e.target.value)}
                  placeholder="e.g., Innovation that inspires"
                  className="bg-gray-50 border-gray-300 placeholder:text-gray-400"
                />
              </div>
            </CardContent>
          </Card>

          {/* Brand Identity */}
          <Card className="border-gray-300 bg-white shadow-sm hover:shadow-md transition-shadow">
            <CardHeader>
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-red-500/10 rounded-lg flex items-center justify-center">
                  <Heart className="h-5 w-5 text-red-500" />
                </div>
                <div>
                  <CardTitle className="text-palette-navy">Brand Identity</CardTitle>
                  <CardDescription>What your brand stands for</CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="mission" className="text-palette-navy flex items-center gap-2">
                  <Target className="h-4 w-4 text-red-500" />
                  Mission Statement
                </Label>
                <Textarea
                  id="mission"
                  value={brandProfile.mission}
                  onChange={(e) => handleChange('mission', e.target.value)}
                  placeholder="Describe your brand's purpose and what you aim to achieve"
                  className="bg-gray-50 border-gray-300 min-h-[100px] placeholder:text-gray-400"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="values" className="text-palette-navy flex items-center gap-2">
                  <Shield className="h-4 w-4 text-indigo-500" />
                  Core Values
                </Label>
                <MultiSelectChips
                  options={VALUES_OPTIONS}
                  selected={selectedValues}
                  onChange={handleValuesChipsChange}
                  colorClass="bg-indigo-500"
                />
                <Textarea
                  id="values"
                  value={brandProfile.values}
                  onChange={(e) => handleChange('values', e.target.value)}
                  placeholder="Or add custom values..."
                  className="bg-gray-50 border-gray-300 min-h-[60px] placeholder:text-gray-400 text-sm"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="competitiveDifferentiators" className="text-palette-navy flex items-center gap-2">
                  <Lightbulb className="h-4 w-4 text-yellow-500" />
                  What Makes You Unique?
                  <Badge variant="outline" className="ml-auto text-xs bg-gray-100 text-gray-600 border-gray-300">
                    Optional
                  </Badge>
                </Label>
                <Textarea
                  id="competitiveDifferentiators"
                  value={brandProfile.competitiveDifferentiators}
                  onChange={(e) => handleChange('competitiveDifferentiators', e.target.value)}
                  placeholder="Describe what sets your brand apart from competitors"
                  className="bg-gray-50 border-gray-300 min-h-[80px] placeholder:text-gray-400"
                />
              </div>
            </CardContent>
          </Card>

          {/* Target Audience & Voice */}
          <Card className="border-gray-300 bg-white shadow-sm hover:shadow-md transition-shadow">
            <CardHeader>
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-green-500/10 rounded-lg flex items-center justify-center">
                  <Users className="h-5 w-5 text-green-500" />
                </div>
                <div>
                  <CardTitle className="text-palette-navy">Audience & Voice</CardTitle>
                  <CardDescription>Who you&apos;re speaking to and how you communicate</CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="targetAudience" className="text-palette-navy flex items-center gap-2">
                  <Users className="h-4 w-4 text-green-500" />
                  Target Audience
                </Label>
                <Textarea
                  id="targetAudience"
                  value={brandProfile.targetAudience}
                  onChange={(e) => handleChange('targetAudience', e.target.value)}
                  placeholder="Describe your ideal customers (demographics, interests, pain points)"
                  className="bg-gray-50 border-gray-300 min-h-[100px] placeholder:text-gray-400"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="toneOfVoice" className="text-palette-navy flex items-center gap-2">
                  <MessageSquare className="h-4 w-4 text-cyan-500" />
                  Tone of Voice
                </Label>
                <MultiSelectChips
                  options={TONE_OPTIONS}
                  selected={selectedTones}
                  onChange={handleTonesChipsChange}
                  colorClass="bg-cyan-500"
                />
                <Textarea
                  id="toneOfVoice"
                  value={brandProfile.toneOfVoice}
                  onChange={(e) => handleChange('toneOfVoice', e.target.value)}
                  placeholder="Or describe your custom tone..."
                  className="bg-gray-50 border-gray-300 min-h-[60px] placeholder:text-gray-400 text-sm"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="brandPersonality" className="text-palette-navy flex items-center gap-2">
                  <Palette className="h-4 w-4 text-pink-500" />
                  Brand Personality
                </Label>
                <MultiSelectChips
                  options={PERSONALITY_OPTIONS}
                  selected={selectedPersonalities}
                  onChange={handlePersonalitiesChipsChange}
                  colorClass="bg-pink-500"
                />
                <Textarea
                  id="brandPersonality"
                  value={brandProfile.brandPersonality}
                  onChange={(e) => handleChange('brandPersonality', e.target.value)}
                  placeholder="Or describe custom personality traits..."
                  className="bg-gray-50 border-gray-300 min-h-[60px] placeholder:text-gray-400 text-sm"
                />
              </div>
            </CardContent>
          </Card>

          {/* Content Guidelines */}
          <Card className="border-gray-300 bg-white shadow-sm hover:shadow-md transition-shadow">
            <CardHeader>
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-purple-500/10 rounded-lg flex items-center justify-center">
                  <FileText className="h-5 w-5 text-purple-500" />
                </div>
                <div>
                  <CardTitle className="text-palette-navy">Content Guidelines</CardTitle>
                  <CardDescription>What to include and what to avoid</CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="keyMessages" className="text-palette-navy flex items-center gap-2">
                  <Megaphone className="h-4 w-4 text-purple-500" />
                  Key Messages
                </Label>
                <Textarea
                  id="keyMessages"
                  value={brandProfile.keyMessages}
                  onChange={(e) => handleChange('keyMessages', e.target.value)}
                  placeholder="Important messages you want to consistently communicate"
                  className="bg-gray-50 border-gray-300 min-h-[100px] placeholder:text-gray-400"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="contentThemes" className="text-palette-navy flex items-center gap-2">
                  <FileText className="h-4 w-4 text-teal-500" />
                  Preferred Content Themes
                </Label>
                <MultiSelectChips
                  options={CONTENT_THEMES_OPTIONS}
                  selected={selectedContentThemes}
                  onChange={handleContentThemesChipsChange}
                  colorClass="bg-teal-500"
                />
                <Textarea
                  id="contentThemes"
                  value={brandProfile.contentThemes}
                  onChange={(e) => handleChange('contentThemes', e.target.value)}
                  placeholder="Or add custom content themes..."
                  className="bg-gray-50 border-gray-300 min-h-[60px] placeholder:text-gray-400 text-sm"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="doNotMention" className="text-palette-navy flex items-center gap-2">
                  <Ban className="h-4 w-4 text-red-500" />
                  Topics to Avoid
                  <Badge variant="outline" className="ml-auto text-xs bg-gray-100 text-gray-600 border-gray-300">
                    Optional
                  </Badge>
                </Label>
                <Textarea
                  id="doNotMention"
                  value={brandProfile.doNotMention}
                  onChange={(e) => handleChange('doNotMention', e.target.value)}
                  placeholder="Sensitive topics, competitors, or subjects you prefer not to discuss"
                  className="bg-gray-50 border-gray-300 min-h-[80px] placeholder:text-gray-400"
                />
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Save Button */}
        <div className="flex items-center justify-end gap-3 pb-6">
          <Button
            onClick={handleSave}
            disabled={isSaving}
            size="lg"
            className="bg-palette-gold hover:bg-palette-gold/90 text-palette-navy font-semibold shadow-md hover:shadow-lg transition-all"
          >
            {isSaving ? (
              <>
                <div className="w-4 h-4 border-2 border-palette-navy border-t-transparent rounded-full animate-spin mr-2" />
                Saving...
              </>
            ) : (
              <>
                <Save className="h-5 w-5 mr-2" />
                Save Brand Profile
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
  )
}

