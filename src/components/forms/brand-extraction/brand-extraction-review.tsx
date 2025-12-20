"use client"

import React, { useState, useCallback, useEffect } from 'react'
import { Stepper, StepperStep } from '@/components/ui/stepper'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { ChevronLeft, ChevronRight, Sparkles, Palette, Building2, Users, Upload } from 'lucide-react'
import { cn } from '@/components/ui/utils'
import Image from 'next/image'

// Types matching the extraction API responses
interface BrandingColors {
  primary?: string
  secondary?: string
  accent?: string
  background?: string
  textPrimary?: string
  textSecondary?: string
}

interface BrandingFont {
  family: string
}

interface BrandingInfo {
  logo?: string
  colors?: BrandingColors
  fonts?: BrandingFont[]
}

interface BrandData {
  brandName?: string
  brandType?: 'personal' | 'business'
  industry?: string
  tagline?: string
  mission?: string
  values?: string[]
  tone?: string
  energy?: string
  competitiveDifferentiators?: string
}

interface TargetAudienceData {
  demographics?: {
    ageRange?: string
    gender?: string
    location?: string
    occupation?: string
    incomeLevel?: string
  }
  psychographics?: {
    interests?: string[]
    values?: string[]
    lifestyle?: string
    painPoints?: string[]
  }
  goals?: string[]
  challenges?: string[]
}

interface AIInsights {
  personality: string
  toneDescription: string
  visualIdentity: string
  audienceInsight: string
  recommendations: string[]
}

export interface ExtractedBrandData {
  branding?: BrandingInfo
  brandData?: BrandData
  targetAudience?: TargetAudienceData
  insights?: AIInsights
}

interface BrandExtractionReviewProps {
  extractedData: ExtractedBrandData
  onSave: (data: ExtractedBrandData) => void | Promise<void>
  onSkip?: () => void
  className?: string
  isSliding?: boolean
}

export function BrandExtractionReview({
  extractedData: initialData,
  onSave,
  onSkip,
  className,
  isSliding = false,
}: BrandExtractionReviewProps) {
  const [currentStep, setCurrentStep] = useState(1)
  const [visitedSteps, setVisitedSteps] = useState<Set<number>>(new Set([1]))
  const [editedData, setEditedData] = useState<ExtractedBrandData>(initialData)
  const [isSaving, setIsSaving] = useState(false)

  // Update edited data when initial data changes
  useEffect(() => {
    setEditedData(initialData)
  }, [initialData])

  const steps: StepperStep[] = [
    {
      number: 1,
      title: 'Visual Identity',
      description: 'Logo, colors & fonts',
      icon: <Palette className="w-4 h-4" />,
    },
    {
      number: 2,
      title: 'Brand Profile',
      description: 'Name, mission & values',
      icon: <Building2 className="w-4 h-4" />,
    },
    {
      number: 3,
      title: 'Target Audience',
      description: 'Demographics & insights',
      icon: <Users className="w-4 h-4" />,
    },
  ]

  const handleNext = () => {
    if (currentStep < 3) {
      const nextStep = currentStep + 1
      setCurrentStep(nextStep)
      setVisitedSteps(prev => new Set([...prev, nextStep]))
    }
  }

  const handleBack = () => {
    if (currentStep > 1) {
      setCurrentStep(currentStep - 1)
    }
  }

  const handleSave = async () => {
    setIsSaving(true)
    try {
      await onSave(editedData)
    } finally {
      setIsSaving(false)
    }
  }

  const updateBranding = useCallback((updates: Partial<BrandingInfo>) => {
    setEditedData(prev => ({
      ...prev,
      branding: { ...prev.branding, ...updates },
    }))
  }, [])

  const updateBrandData = useCallback((updates: Partial<BrandData>) => {
    setEditedData(prev => ({
      ...prev,
      brandData: { ...prev.brandData, ...updates },
    }))
  }, [])

  const updateTargetAudience = useCallback((updates: Partial<TargetAudienceData>) => {
    setEditedData(prev => ({
      ...prev,
      targetAudience: { ...prev.targetAudience, ...updates },
    }))
  }, [])

  const updateColor = (colorKey: keyof BrandingColors, value: string) => {
    setEditedData(prev => ({
      ...prev,
      branding: {
        ...prev.branding,
        colors: {
          ...prev.branding?.colors,
          [colorKey]: value,
        },
      },
    }))
  }

  const updateValues = (values: string[]) => {
    updateBrandData({ values })
  }

  const addValue = () => {
    const currentValues = editedData.brandData?.values || []
    updateValues([...currentValues, ''])
  }

  const removeValue = (index: number) => {
    const currentValues = editedData.brandData?.values || []
    updateValues(currentValues.filter((_, i) => i !== index))
  }

  const updateValueAt = (index: number, value: string) => {
    const currentValues = editedData.brandData?.values || []
    const newValues = [...currentValues]
    newValues[index] = value
    updateValues(newValues)
  }

  return (
    <div
      className={cn(
        "fixed inset-0 z-50 bg-white overflow-hidden",
        "transition-transform duration-400 ease-out",
        isSliding ? "translate-x-0" : "translate-x-full",
        className
      )}
    >
      <div className="h-full flex flex-col">
        {/* Header with Stepper */}
        <div className="border-b border-gray-200 bg-white">
          <div className="max-w-5xl mx-auto px-6 py-6">
            <h1 className="text-2xl font-bold text-palette-navy mb-6">
              ✨ Your Brand Identity
            </h1>
            <Stepper
              steps={steps}
              currentStep={currentStep}
              visitedSteps={visitedSteps}
              onStepClick={setCurrentStep}
              orientation="horizontal"
            />
          </div>
        </div>

        {/* Main Content Area - Scrollable */}
        <div className="flex-1 overflow-y-auto">
          <div className="max-w-3xl mx-auto px-6 py-8">
            {/* AI Insights Card */}
            {editedData.insights && (
              <div className="mb-8 p-6 rounded-lg bg-gradient-to-br from-palette-gold/10 to-palette-orange/10 border border-palette-gold/20">
                <div className="flex items-start gap-3 mb-3">
                  <Sparkles className="w-5 h-5 text-palette-gold flex-shrink-0 mt-0.5" />
                  <div>
                    <h3 className="font-semibold text-palette-navy mb-2">AI Insights</h3>
                    <p className="text-gray-700 text-sm leading-relaxed">
                      {currentStep === 1 && editedData.insights.visualIdentity}
                      {currentStep === 2 && editedData.insights.personality}
                      {currentStep === 3 && editedData.insights.audienceInsight}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Step 1: Visual Identity */}
            {currentStep === 1 && (
              <div className="space-y-6">
                <h2 className="text-xl font-bold text-palette-navy">Visual Identity</h2>

                {/* Logo Section */}
                <div className="space-y-3">
                  <label className="block text-sm font-medium text-gray-700">Brand Logo</label>
                  {editedData.branding?.logo ? (
                    <div className="relative w-full h-48 border-2 border-gray-200 rounded-lg overflow-hidden bg-gray-50 flex items-center justify-center">
                      <Image
                        src={editedData.branding.logo}
                        alt="Brand logo"
                        fill
                        className="object-contain p-4"
                      />
                    </div>
                  ) : (
                    <div className="w-full h-48 border-2 border-dashed border-gray-300 rounded-lg flex flex-col items-center justify-center text-gray-400 bg-gray-50">
                      <Upload className="w-8 h-8 mb-2" />
                      <p className="text-sm">No logo extracted</p>
                    </div>
                  )}
                </div>

                {/* Color Palette */}
                <div className="space-y-3">
                  <label className="block text-sm font-medium text-gray-700">Color Palette</label>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                    {(['primary', 'secondary', 'accent', 'background', 'textPrimary', 'textSecondary'] as const).map((colorKey) => {
                      const color = editedData.branding?.colors?.[colorKey]
                      return (
                        <div key={colorKey} className="space-y-2">
                          <label className="text-xs text-gray-600 capitalize">
                            {colorKey.replace(/([A-Z])/g, ' $1').trim()}
                          </label>
                          <div className="flex items-center gap-2">
                            <div
                              className="w-12 h-12 rounded-lg border-2 border-gray-200 flex-shrink-0"
                              style={{ backgroundColor: color || '#e5e7eb' }}
                            />
                            <Input
                              value={color || ''}
                              onChange={(e) => updateColor(colorKey, e.target.value)}
                              placeholder="#000000"
                              className="text-sm font-mono"
                            />
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>

                {/* Typography */}
                <div className="space-y-3">
                  <label className="block text-sm font-medium text-gray-700">Typography</label>
                  {editedData.branding?.fonts && editedData.branding.fonts.length > 0 ? (
                    <div className="space-y-2">
                      {editedData.branding.fonts.map((font, index) => (
                        <div
                          key={index}
                          className="p-4 border border-gray-200 rounded-lg bg-gray-50"
                        >
                          <p className="text-sm text-gray-600 mb-1">Font Family {index + 1}</p>
                          <p className="font-semibold text-lg" style={{ fontFamily: font.family }}>
                            {font.family}
                          </p>
                          <p className="text-sm text-gray-500 mt-2" style={{ fontFamily: font.family }}>
                            The quick brown fox jumps over the lazy dog
                          </p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm text-gray-500 p-4 border border-dashed border-gray-300 rounded-lg bg-gray-50">
                      No fonts extracted
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Step 2: Brand Profile */}
            {currentStep === 2 && (
              <div className="space-y-6">
                <h2 className="text-xl font-bold text-palette-navy">Brand Profile</h2>

                <div className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Brand Name
                    </label>
                    <Input
                      value={editedData.brandData?.brandName || ''}
                      onChange={(e) => updateBrandData({ brandName: e.target.value })}
                      placeholder="Enter brand name"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Industry
                    </label>
                    <Input
                      value={editedData.brandData?.industry || ''}
                      onChange={(e) => updateBrandData({ industry: e.target.value })}
                      placeholder="e.g., Technology, Healthcare, Retail"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Tagline
                    </label>
                    <Input
                      value={editedData.brandData?.tagline || ''}
                      onChange={(e) => updateBrandData({ tagline: e.target.value })}
                      placeholder="Your brand's tagline"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Mission Statement
                    </label>
                    <Textarea
                      value={editedData.brandData?.mission || ''}
                      onChange={(e) => updateBrandData({ mission: e.target.value })}
                      placeholder="What is your brand's mission?"
                      rows={4}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-2">
                        Tone
                      </label>
                      <Input
                        value={editedData.brandData?.tone || ''}
                        onChange={(e) => updateBrandData({ tone: e.target.value })}
                        placeholder="e.g., Professional, Friendly"
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-gray-700 mb-2">
                        Energy
                      </label>
                      <Input
                        value={editedData.brandData?.energy || ''}
                        onChange={(e) => updateBrandData({ energy: e.target.value })}
                        placeholder="e.g., Calm, Energetic"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Core Values
                    </label>
                    <div className="space-y-2">
                      {(editedData.brandData?.values || []).map((value, index) => (
                        <div key={index} className="flex gap-2">
                          <Input
                            value={value}
                            onChange={(e) => updateValueAt(index, e.target.value)}
                            placeholder="Enter a core value"
                          />
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => removeValue(index)}
                          >
                            Remove
                          </Button>
                        </div>
                      ))}
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={addValue}
                        className="w-full"
                      >
                        + Add Value
                      </Button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Competitive Differentiators
                    </label>
                    <Textarea
                      value={editedData.brandData?.competitiveDifferentiators || ''}
                      onChange={(e) =>
                        updateBrandData({ competitiveDifferentiators: e.target.value })
                      }
                      placeholder="What makes your brand unique?"
                      rows={4}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Step 3: Target Audience */}
            {currentStep === 3 && (
              <div className="space-y-6">
                <h2 className="text-xl font-bold text-palette-navy">Target Audience</h2>

                <div className="space-y-6">
                  {/* Demographics */}
                  <div>
                    <h3 className="text-sm font-semibold text-gray-700 mb-3">Demographics</h3>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs text-gray-600 mb-1">Age Range</label>
                        <Input
                          value={editedData.targetAudience?.demographics?.ageRange || ''}
                          onChange={(e) =>
                            updateTargetAudience({
                              demographics: {
                                ...editedData.targetAudience?.demographics,
                                ageRange: e.target.value,
                              },
                            })
                          }
                          placeholder="e.g., 25-45"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-600 mb-1">Gender</label>
                        <Input
                          value={editedData.targetAudience?.demographics?.gender || ''}
                          onChange={(e) =>
                            updateTargetAudience({
                              demographics: {
                                ...editedData.targetAudience?.demographics,
                                gender: e.target.value,
                              },
                            })
                          }
                          placeholder="e.g., All, Male, Female"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-600 mb-1">Location</label>
                        <Input
                          value={editedData.targetAudience?.demographics?.location || ''}
                          onChange={(e) =>
                            updateTargetAudience({
                              demographics: {
                                ...editedData.targetAudience?.demographics,
                                location: e.target.value,
                              },
                            })
                          }
                          placeholder="e.g., United States"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-600 mb-1">Occupation</label>
                        <Input
                          value={editedData.targetAudience?.demographics?.occupation || ''}
                          onChange={(e) =>
                            updateTargetAudience({
                              demographics: {
                                ...editedData.targetAudience?.demographics,
                                occupation: e.target.value,
                              },
                            })
                          }
                          placeholder="e.g., Professionals"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Psychographics */}
                  <div>
                    <h3 className="text-sm font-semibold text-gray-700 mb-3">Psychographics</h3>
                    <div className="space-y-3">
                      <div>
                        <label className="block text-xs text-gray-600 mb-1">Lifestyle</label>
                        <Input
                          value={editedData.targetAudience?.psychographics?.lifestyle || ''}
                          onChange={(e) =>
                            updateTargetAudience({
                              psychographics: {
                                ...editedData.targetAudience?.psychographics,
                                lifestyle: e.target.value,
                              },
                            })
                          }
                          placeholder="Describe their lifestyle"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-600 mb-1">
                          Interests (comma-separated)
                        </label>
                        <Input
                          value={editedData.targetAudience?.psychographics?.interests?.join(', ') || ''}
                          onChange={(e) =>
                            updateTargetAudience({
                              psychographics: {
                                ...editedData.targetAudience?.psychographics,
                                interests: e.target.value.split(',').map(s => s.trim()).filter(Boolean),
                              },
                            })
                          }
                          placeholder="e.g., Technology, Health, Travel"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-600 mb-1">
                          Pain Points (comma-separated)
                        </label>
                        <Input
                          value={
                            editedData.targetAudience?.psychographics?.painPoints?.join(', ') || ''
                          }
                          onChange={(e) =>
                            updateTargetAudience({
                              psychographics: {
                                ...editedData.targetAudience?.psychographics,
                                painPoints: e.target.value.split(',').map(s => s.trim()).filter(Boolean),
                              },
                            })
                          }
                          placeholder="What challenges do they face?"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Goals */}
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Goals & Motivations
                    </label>
                    <Textarea
                      value={editedData.targetAudience?.goals?.join('\n') || ''}
                      onChange={(e) =>
                        updateTargetAudience({
                          goals: e.target.value.split('\n').filter(Boolean),
                        })
                      }
                      placeholder="What are their goals? (one per line)"
                      rows={4}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer with Navigation */}
        <div className="border-t border-gray-200 bg-white">
          <div className="max-w-5xl mx-auto px-6 py-4 flex items-center justify-end">
            <div className="flex items-center gap-3">
              {currentStep > 1 && (
                <Button variant="outline" onClick={handleBack}>
                  <ChevronLeft className="w-4 h-4 mr-1" />
                  Back
                </Button>
              )}
              {currentStep < 3 ? (
                <Button onClick={handleNext}>
                  Next
                  <ChevronRight className="w-4 h-4 ml-1" />
                </Button>
              ) : (
                <Button onClick={handleSave} disabled={isSaving}>
                  {isSaving ? 'Saving...' : 'Save & Continue'}
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

