"use client"

import React, { useState, useEffect } from 'react'
import { useWorkspace } from '@/contexts/workspace-context'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { DatabaseService } from '@/services/database-service'
import { BrandProfile } from '@/types/database'
import { toast } from 'sonner'
import { Sparkles, Save } from 'lucide-react'
import { BrandedLoading } from '@/components/ui/branded-loading'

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
              <Input
                id="website"
                type="url"
                value={brandProfile.website}
                onChange={(e) => handleChange('website', e.target.value)}
                placeholder="https://www.yourwebsite.com"
                className="bg-white border-gray-300 placeholder:text-gray-400"
              />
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

