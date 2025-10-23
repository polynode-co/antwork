"use client"

import React, { useState, useEffect } from 'react'
import { useWorkspace } from '@/contexts/workspace-context'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { DatabaseService } from '@/services/database-service'
import { toast } from 'sonner'
import { Sparkles, Save, Globe, Loader2 } from 'lucide-react'
import { BrandedLoading } from '@/components/ui/branded-loading'

interface BrandProfile {
  website?: string
  brandName: string
  industry: string
  tagline: string
  mission: string
  values: string
  targetAudience: string
  toneOfVoice: string
  brandPersonality: string
  keyMessages: string
  competitiveDifferentiators: string
  contentThemes: string
  doNotMention: string
}

export default function BrandProfilePage() {
  const { currentWorkspace, refreshData } = useWorkspace()
  
  const [isSaving, setIsSaving] = useState(false)
  const [isAnalyzing, setIsAnalyzing] = useState(false)
  const [brandProfile, setBrandProfile] = useState<BrandProfile>({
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

  useEffect(() => {
    if (currentWorkspace) {
      // Load brand profile from workspace settings
      const profile = currentWorkspace.settings?.brandProfile as BrandProfile | undefined
      if (profile) {
        setBrandProfile(profile)
      } else {
        // Initialize with workspace name if available
        setBrandProfile(prev => ({
          ...prev,
          brandName: currentWorkspace.name
        }))
      }
    }
  }, [currentWorkspace])

  const handleChange = (field: keyof BrandProfile, value: string) => {
    setBrandProfile(prev => ({
      ...prev,
      [field]: value
    }))
  }

  const handleAnalyzeWebsite = async () => {
    if (!brandProfile.website) {
      toast.error('Please enter a website URL first')
      return
    }

    setIsAnalyzing(true)
    try {
      const response = await fetch('/api/brand/analyze-website', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ 
          website: brandProfile.website,
          workspaceId: currentWorkspace?.id
        }),
      })

      if (!response.ok) {
        throw new Error('Failed to analyze website')
      }

      const data = await response.json()
      
      // Update brand profile with extracted data, but don't overwrite existing values
      setBrandProfile(prev => ({
        ...prev,
        brandName: data.brandName || prev.brandName,
        industry: data.industry || prev.industry,
        tagline: data.tagline || prev.tagline,
        mission: data.mission || prev.mission,
        values: data.values || prev.values,
        targetAudience: data.targetAudience || prev.targetAudience,
        toneOfVoice: data.toneOfVoice || prev.toneOfVoice,
        brandPersonality: data.brandPersonality || prev.brandPersonality,
        keyMessages: data.keyMessages || prev.keyMessages,
        competitiveDifferentiators: data.competitiveDifferentiators || prev.competitiveDifferentiators,
        contentThemes: data.contentThemes || prev.contentThemes,
      }))
      
      toast.success('Brand information extracted from website!')
    } catch (error) {
      console.error('Error analyzing website:', error)
      toast.error('Failed to analyze website. Please check the URL and try again.')
    } finally {
      setIsAnalyzing(false)
    }
  }

  const handleSave = async () => {
    if (!currentWorkspace) return

    setIsSaving(true)
    try {
      await DatabaseService.updateWorkspace(currentWorkspace.id, {
        settings: {
          ...currentWorkspace.settings,
          brandProfile
        }
      })
      
      await refreshData()
      toast.success('Brand profile saved successfully!')
    } catch (error) {
      console.error('Error saving brand profile:', error)
      toast.error('Failed to save brand profile')
    } finally {
      setIsSaving(false)
    }
  }

  if (!currentWorkspace) {
    return (
      <div className="flex items-center justify-center h-full">
        <BrandedLoading />
      </div>
    )
  }

  return (
    <div className="flex-1 overflow-auto p-6 bg-sidebar">
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Introduction Card */}
        <Card className="bg-gradient-to-br from-palette-gold/10 to-palette-blue/10 border-gray-300">
          <CardContent className="pt-6">
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 bg-palette-gold/20 rounded-full flex items-center justify-center flex-shrink-0">
                <Sparkles className="h-6 w-6 text-palette-gold" />
              </div>
              <div>
                <h3 className="text-lg font-semibold text-palette-navy mb-2">
                  Help AI Understand Your Brand
                </h3>
                <p className="text-sm text-palette-navy/70">
                  Provide details about your brand to help our AI create more personalized and on-brand content. 
                  The more information you provide, the better the AI can match your brand&apos;s voice and values.
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Brand Basics */}
        <Card className="border-gray-300 bg-white">
          <CardHeader>
            <CardTitle className="text-palette-navy">Brand Basics</CardTitle>
            <CardDescription>Essential information about your brand</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="website" className="text-palette-navy">Website URL</Label>
              <div className="flex gap-2">
                <Input
                  id="website"
                  type="url"
                  value={brandProfile.website}
                  onChange={(e) => handleChange('website', e.target.value)}
                  placeholder="https://www.yourwebsite.com"
                  className="bg-white border-gray-300 placeholder:text-gray-400"
                />
                <Button
                  onClick={handleAnalyzeWebsite}
                  disabled={isAnalyzing || !brandProfile.website}
                  variant="outline"
                  className="border-palette-gold text-palette-gold hover:bg-palette-gold/10 flex-shrink-0"
                >
                  {isAnalyzing ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      Analyzing...
                    </>
                  ) : (
                    <>
                      <Globe className="h-4 w-4 mr-2" />
                      Analyze
                    </>
                  )}
                </Button>
              </div>
              <p className="text-xs text-gray-500">
                Enter your website URL and click Analyze to automatically extract brand information
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="brandName" className="text-palette-navy">Brand Name</Label>
              <Input
                id="brandName"
                value={brandProfile.brandName}
                onChange={(e) => handleChange('brandName', e.target.value)}
                placeholder="e.g., Acme Corp"
                className="bg-white border-gray-300 placeholder:text-gray-400"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="industry" className="text-palette-navy">Industry</Label>
              <Input
                id="industry"
                value={brandProfile.industry}
                onChange={(e) => handleChange('industry', e.target.value)}
                placeholder="e.g., Technology, Healthcare, Fashion"
                className="bg-white border-gray-300 placeholder:text-gray-400"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="tagline" className="text-palette-navy">Tagline / Slogan</Label>
              <Input
                id="tagline"
                value={brandProfile.tagline}
                onChange={(e) => handleChange('tagline', e.target.value)}
                placeholder="e.g., Innovation that inspires"
                className="bg-white border-gray-300 placeholder:text-gray-400"
              />
            </div>
          </CardContent>
        </Card>

        {/* Brand Identity */}
        <Card className="border-gray-300 bg-white">
          <CardHeader>
            <CardTitle className="text-palette-navy">Brand Identity</CardTitle>
            <CardDescription>What your brand stands for</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="mission" className="text-palette-navy">Mission Statement</Label>
              <Textarea
                id="mission"
                value={brandProfile.mission}
                onChange={(e) => handleChange('mission', e.target.value)}
                placeholder="Describe your brand's purpose and what you aim to achieve"
                className="bg-white border-gray-300 min-h-[100px] placeholder:text-gray-400"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="values" className="text-palette-navy">Core Values</Label>
              <Textarea
                id="values"
                value={brandProfile.values}
                onChange={(e) => handleChange('values', e.target.value)}
                placeholder="e.g., Innovation, Integrity, Customer-first, Sustainability"
                className="bg-white border-gray-300 min-h-[80px] placeholder:text-gray-400"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="competitiveDifferentiators" className="text-palette-navy">
                What Makes You Unique?
              </Label>
              <Textarea
                id="competitiveDifferentiators"
                value={brandProfile.competitiveDifferentiators}
                onChange={(e) => handleChange('competitiveDifferentiators', e.target.value)}
                placeholder="Describe what sets your brand apart from competitors"
                className="bg-white border-gray-300 min-h-[80px] placeholder:text-gray-400"
              />
            </div>
          </CardContent>
        </Card>

        {/* Target Audience & Voice */}
        <Card className="border-gray-300 bg-white">
          <CardHeader>
            <CardTitle className="text-palette-navy">Audience & Voice</CardTitle>
            <CardDescription>Who you&apos;re speaking to and how you communicate</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="targetAudience" className="text-palette-navy">Target Audience</Label>
              <Textarea
                id="targetAudience"
                value={brandProfile.targetAudience}
                onChange={(e) => handleChange('targetAudience', e.target.value)}
                placeholder="Describe your ideal customers (demographics, interests, pain points)"
                className="bg-white border-gray-300 min-h-[100px] placeholder:text-gray-400"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="toneOfVoice" className="text-palette-navy">Tone of Voice</Label>
              <Textarea
                id="toneOfVoice"
                value={brandProfile.toneOfVoice}
                onChange={(e) => handleChange('toneOfVoice', e.target.value)}
                placeholder="e.g., Professional yet approachable, Casual and friendly, Authoritative and expert"
                className="bg-white border-gray-300 min-h-[80px] placeholder:text-gray-400"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="brandPersonality" className="text-palette-navy">Brand Personality</Label>
              <Textarea
                id="brandPersonality"
                value={brandProfile.brandPersonality}
                onChange={(e) => handleChange('brandPersonality', e.target.value)}
                placeholder="e.g., Innovative, Trustworthy, Bold, Caring, Playful"
                className="bg-white border-gray-300 min-h-[80px] placeholder:text-gray-400"
              />
            </div>
          </CardContent>
        </Card>

        {/* Content Guidelines */}
        <Card className="border-gray-300 bg-white">
          <CardHeader>
            <CardTitle className="text-palette-navy">Content Guidelines</CardTitle>
            <CardDescription>What to include and what to avoid</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="keyMessages" className="text-palette-navy">Key Messages</Label>
              <Textarea
                id="keyMessages"
                value={brandProfile.keyMessages}
                onChange={(e) => handleChange('keyMessages', e.target.value)}
                placeholder="Important messages you want to consistently communicate"
                className="bg-white border-gray-300 min-h-[100px] placeholder:text-gray-400"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="contentThemes" className="text-palette-navy">Preferred Content Themes</Label>
              <Textarea
                id="contentThemes"
                value={brandProfile.contentThemes}
                onChange={(e) => handleChange('contentThemes', e.target.value)}
                placeholder="e.g., Product education, Industry insights, Customer success stories, Behind-the-scenes"
                className="bg-white border-gray-300 min-h-[80px] placeholder:text-gray-400"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="doNotMention" className="text-palette-navy">Topics to Avoid</Label>
              <Textarea
                id="doNotMention"
                value={brandProfile.doNotMention}
                onChange={(e) => handleChange('doNotMention', e.target.value)}
                placeholder="Sensitive topics, competitors, or subjects you prefer not to discuss"
                className="bg-white border-gray-300 min-h-[80px] placeholder:text-gray-400"
              />
            </div>
          </CardContent>
        </Card>

        {/* Save Button */}
        <div className="flex items-center justify-end gap-3 pb-6">
          <Button
            onClick={handleSave}
            disabled={isSaving}
            className="bg-palette-gold hover:bg-palette-gold/90 text-palette-navy font-semibold"
          >
            {isSaving ? (
              <>
                <div className="w-4 h-4 border-2 border-palette-navy border-t-transparent rounded-full animate-spin mr-2" />
                Saving...
              </>
            ) : (
              <>
                <Save className="h-4 w-4 mr-2" />
                Save Brand Profile
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
  )
}

