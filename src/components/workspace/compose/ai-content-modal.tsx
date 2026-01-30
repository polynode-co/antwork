'use client'

import React, { useState, useEffect, useCallback, useMemo } from 'react'
import { useTranslations } from 'next-intl'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Loader2,
  Sparkles,
  FileText,
  Target,
  Users,
  MessageSquare,
  Layers,
  ImageIcon,
  Info,
} from 'lucide-react'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { useAuth } from '@/components/auth/auth-context'
import { useAICreditToast } from '@/hooks/use-ai-credit-toast'
import { useGeneratePostIdea } from '@/hooks/use-generate-post-idea'
import { BrandDNA, Campaign, resolveBilingualArray } from '@/types/database'
import { useParams } from 'next/navigation'

export interface ImageGenerationOptions {
  generateImage: boolean
  imageInstructions?: string
  // Generated image data (populated after generation)
  generatedImage?: {
    base64Data: string
    mimeType: string
  }
}

interface AIContentModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  workspaceId: string
  brandDna: BrandDNA | null
  campaign?: Campaign | null // Campaign settings override Brand DNA when available
  selectedPlatforms: string[]
  onGenerateContent: (content: string, imageOptions?: ImageGenerationOptions) => void
  onGeneratePlatformContent: (platformTexts: Record<string, string>, imageOptions?: ImageGenerationOptions) => void
}

// Default options when brand DNA doesn't provide them
const DEFAULT_GOALS = [
  'Educate',
  'Inspire',
  'Entertain',
  'Promote',
  'Engage',
  'Inform',
]

const DEFAULT_VOICES = [
  'Professional',
  'Casual',
  'Friendly',
  'Authoritative',
  'Playful',
  'Empathetic',
]

const DEFAULT_AUDIENCES = [
  'General audience',
  'Professionals',
  'Entrepreneurs',
  'Consumers',
  'Tech enthusiasts',
]

export function AIContentModal({
  open,
  onOpenChange,
  workspaceId,
  brandDna,
  campaign,
  selectedPlatforms,
  onGenerateContent,
  onGeneratePlatformContent,
}: AIContentModalProps) {
  const t = useTranslations('compose.aiContentModal')
  const tCommon = useTranslations('common')
  const { user } = useAuth()
  const { showCreditErrorToast } = useAICreditToast()

  // Form state
  const [postFocus, setPostFocus] = useState('')
  const [goal, setGoal] = useState('')
  const [targetAudience, setTargetAudience] = useState('')
  const [voice, setVoice] = useState('')
  const [additionalInstructions, setAdditionalInstructions] = useState('')
  const [optimizePerPlatform, setOptimizePerPlatform] = useState(false)
  const [generateImage, setGenerateImage] = useState(false)
  const [imageInstructions, setImageInstructions] = useState('')

  // Dropdown open state - only one can be open at a time
  const [openDropdown, setOpenDropdown] = useState<'goal' | 'audience' | 'voice' | null>(null)

  // Generation state
  const [isGenerating, setIsGenerating] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Post idea generation hook
  const {
    generateIdea,
    isGenerating: isGeneratingIdea,
    lastIdea,
    clearIdea,
  } = useGeneratePostIdea()

  // Get current locale for bilingual resolution
  const params = useParams()
  const locale = (params?.locale as string) || 'en'

  // Get available options from workspace settings (brand DNA content guidelines)
  // Falls back to defaults if workspace settings are empty
  // Uses bilingual resolution to get the correct language based on current locale
  // Priority: Campaign settings > Brand DNA > Defaults
  const filterValidStrings = (arr: string[]) =>
    arr.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)

  // Campaign settings (override Brand DNA when a campaign is selected)
  const campaignGoals = filterValidStrings(campaign?.settings?.contentPurpose || [])
  const campaignVoices = filterValidStrings(campaign?.settings?.toneOfVoice || [])
  // Campaign targetAudience is a string, convert to array if present
  const campaignAudiences = campaign?.settings?.targetAudience
    ? filterValidStrings([campaign.settings.targetAudience])
    : []

  // Brand DNA goals: mainGoals (from settings form) or contentPurpose (legacy)
  const mainGoals = filterValidStrings(resolveBilingualArray(brandDna?.contentGuidelines?.mainGoals, locale))
  const contentPurpose = filterValidStrings(brandDna?.contentGuidelines?.contentPurpose || [])
  const brandDnaGoals = mainGoals.length > 0 ? mainGoals : contentPurpose

  const brandDnaVoices = filterValidStrings(resolveBilingualArray(brandDna?.contentGuidelines?.toneOfVoice, locale))
  const brandDnaAudiences = filterValidStrings(resolveBilingualArray(brandDna?.contentGuidelines?.targetAudience, locale))

  // Resolve with priority: Campaign > Brand DNA > Defaults
  const baseGoals = campaignGoals.length > 0 ? campaignGoals : (brandDnaGoals.length > 0 ? brandDnaGoals : DEFAULT_GOALS)
  const baseVoices = campaignVoices.length > 0 ? campaignVoices : (brandDnaVoices.length > 0 ? brandDnaVoices : DEFAULT_VOICES)
  const baseAudiences = campaignAudiences.length > 0 ? campaignAudiences : (brandDnaAudiences.length > 0 ? brandDnaAudiences : DEFAULT_AUDIENCES)

  // Include AI-suggested values in options so Select can display them
  // This ensures the suggested value appears even if it's not in the base options
  const availableGoals = useMemo(
    () =>
      lastIdea?.suggestedGoal &&
      !baseGoals.some(g => g.toLowerCase() === lastIdea.suggestedGoal?.toLowerCase())
        ? [...baseGoals, lastIdea.suggestedGoal]
        : baseGoals,
    [lastIdea?.suggestedGoal, baseGoals]
  )

  const availableAudiences = useMemo(
    () =>
      lastIdea?.suggestedAudience &&
      !baseAudiences.some(a => a.toLowerCase() === lastIdea.suggestedAudience?.toLowerCase())
        ? [...baseAudiences, lastIdea.suggestedAudience]
        : baseAudiences,
    [lastIdea?.suggestedAudience, baseAudiences]
  )

  const availableVoices = useMemo(
    () =>
      lastIdea?.suggestedVoice &&
      !baseVoices.some(v => v.toLowerCase() === lastIdea.suggestedVoice?.toLowerCase())
        ? [...baseVoices, lastIdea.suggestedVoice]
        : baseVoices,
    [lastIdea?.suggestedVoice, baseVoices]
  )

  // Update form fields when idea is generated
  useEffect(() => {
    if (lastIdea) {
      if (lastIdea.postFocus) {
        setPostFocus(lastIdea.postFocus)
      }
      // Also set goal, audience, and voice if suggested
      if (lastIdea.suggestedGoal) {
        // Match to available goals or use as-is
        const matchedGoal = availableGoals.find(
          g => g.toLowerCase() === lastIdea.suggestedGoal?.toLowerCase()
        )
        setGoal(matchedGoal || lastIdea.suggestedGoal)
      }
      if (lastIdea.suggestedAudience) {
        // Match to available audiences or use as-is
        const matchedAudience = availableAudiences.find(
          a => a.toLowerCase() === lastIdea.suggestedAudience?.toLowerCase()
        )
        setTargetAudience(matchedAudience || lastIdea.suggestedAudience)
      }
      if (lastIdea.suggestedVoice) {
        // Match to available voices or use as-is
        const matchedVoice = availableVoices.find(
          v => v.toLowerCase() === lastIdea.suggestedVoice?.toLowerCase()
        )
        setVoice(matchedVoice || lastIdea.suggestedVoice)
      }
    }
  }, [lastIdea, availableGoals, availableAudiences, availableVoices])

  // Handle regenerate idea
  const handleRegenerateIdea = useCallback(async () => {
    const result = await generateIdea({
      workspaceId,
      platforms: selectedPlatforms,
      currentIdea: postFocus || undefined,
      // Pass available options so AI picks the best fit for each idea
      availableGoals: baseGoals,
      availableAudiences: baseAudiences,
      availableVoices: baseVoices,
      locale, // Pass locale for content generation in user's language
    })

    if (result?.postFocus) {
      setPostFocus(result.postFocus)
    }
  }, [generateIdea, workspaceId, selectedPlatforms, postFocus, baseGoals, baseAudiences, baseVoices, locale])

  // Helper function to generate image
  const generateImageForContent = async (
    token: string,
    postText: string
  ): Promise<{ base64Data: string; mimeType: string } | null> => {
    try {
      const imageResponse = await fetch('/api/ai/generate-image', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          workspaceId,
          brandName: brandDna?.brandIdentity?.brandName || 'Brand',
          postText,
          goal: goal || undefined,
          postFocus: postFocus || undefined,
          voice: voice || undefined,
          targetAudience: targetAudience || undefined,
          imageInstructions: imageInstructions || undefined,
        }),
      })

      const imageData = await imageResponse.json()

      if (!imageResponse.ok) {
        console.error('[AI Modal] Image generation API failed:', imageData.error)
        return null
      }

      if (imageData.success && imageData.image) {
        console.log('[AI Modal] Image API response received, has base64:', !!imageData.image.base64Data)
        return {
          base64Data: imageData.image.base64Data,
          mimeType: imageData.image.mimeType,
        }
      }

      console.error('[AI Modal] Unexpected image API response structure:', { success: imageData.success, hasImage: !!imageData.image })
      return null
    } catch (err) {
      console.error('Error generating image:', err)
      return null
    }
  }

  // Handle generate content
  const handleGenerate = async () => {
    if (!postFocus.trim()) {
      setError(t('postFocusRequired'))
      return
    }

    if (!user) {
      setError('You must be logged in')
      return
    }

    setIsGenerating(true)
    setError(null)

    try {
      const token = await user.getIdToken()

      if (optimizePerPlatform && selectedPlatforms.length > 0) {
        // Call optimize-for-platforms endpoint
        const response = await fetch('/api/ai/optimize-for-platforms', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
          },
          body: JSON.stringify({
            workspaceId,
            baseContent: buildBasePrompt(),
            platforms: selectedPlatforms.map(p => {
              // Extract platform name from platform ID if needed
              return p.toLowerCase()
            }),
          }),
        })

        const data = await response.json()

        if (!response.ok) {
          throw new Error(data.error || 'Failed to optimize content')
        }

        if (data.platformTexts) {
          let imageOptions: ImageGenerationOptions = {
            generateImage,
            imageInstructions: imageInstructions || undefined,
          }

          // Generate image if requested
          if (generateImage) {
            // Use the first platform's content for image generation
            const firstPlatformContent = Object.values(data.platformTexts)[0] as string
            const generatedImage = await generateImageForContent(token, firstPlatformContent || postFocus)
            if (generatedImage) {
              console.log('[AI Modal] Image generated successfully, size:', generatedImage.base64Data.length)
              imageOptions = {
                ...imageOptions,
                generatedImage,
              }
            } else {
              console.error('[AI Modal] Image generation returned null')
            }
          }

          onGeneratePlatformContent(data.platformTexts, imageOptions)
          onOpenChange(false)
          resetForm()
        }
      } else {
        // Call generate-text endpoint
        const response = await fetch('/api/ai/generate-text', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
          },
          body: JSON.stringify({
            workspaceId,
            brandName: brandDna?.brandIdentity?.brandName || 'Brand',
            postFocus,
            goal,
            targetAudience,
            voice,
            userPrompt: additionalInstructions || undefined,
          }),
        })

        const data = await response.json()

        if (!response.ok) {
          throw new Error(data.error || 'Failed to generate content')
        }

        if (data.content) {
          console.log('[AI Modal] Text generated successfully, length:', data.content.length)
          let imageOptions: ImageGenerationOptions = {
            generateImage,
            imageInstructions: imageInstructions || undefined,
          }

          // Generate image if requested
          if (generateImage) {
            const generatedImage = await generateImageForContent(token, data.content)
            if (generatedImage) {
              console.log('[AI Modal] Image generated successfully, size:', generatedImage.base64Data.length)
              imageOptions = {
                ...imageOptions,
                generatedImage,
              }
            } else {
              console.error('[AI Modal] Image generation returned null')
            }
          }

          console.log('[AI Modal] Calling onGenerateContent with content length:', data.content.length, 'hasImage:', !!imageOptions.generatedImage)
          onGenerateContent(data.content, imageOptions)
          onOpenChange(false)
          resetForm()
        } else {
          console.error('[AI Modal] No content in response:', data)
        }
      }
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'An error occurred'
      setError(errorMessage)

      // Show persistent toast for credits errors with pay-as-you-go option
      const isCreditsError = errorMessage.toLowerCase().includes('credit')
      if (isCreditsError) {
        const isTrialing = errorMessage.toLowerCase().includes('trial')
        showCreditErrorToast({ isTrialing })
      }
    } finally {
      setIsGenerating(false)
    }
  }

  // Build base prompt for optimize-for-platforms
  const buildBasePrompt = () => {
    let prompt = postFocus

    if (additionalInstructions) {
      prompt += `\n\nAdditional context: ${additionalInstructions}`
    }

    return prompt
  }

  // Reset form
  const resetForm = () => {
    setPostFocus('')
    setAdditionalInstructions('')
    setGenerateImage(false)
    setImageInstructions('')
    setError(null)
    clearIdea()
  }

  // Handle close
  const handleClose = (openState: boolean) => {
    if (!openState) {
      resetForm()
    }
    onOpenChange(openState)
  }

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-[600px] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-palette-orange" />
            {t('title')}
          </DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>

        <div className="space-y-5 py-4">
          {/* Post Focus */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="flex items-center gap-2 text-sm font-medium">
                <FileText className="h-4 w-4 text-gray-500" />
                {t('postFocus')}
                <span className="text-red-500">*</span>
              </Label>
              <Button
                size="sm"
                onClick={handleRegenerateIdea}
                disabled={isGeneratingIdea}
                className="h-7 px-3 text-xs gap-1.5 bg-gray-900 dark:bg-palette-orange text-white hover:bg-gray-800 dark:hover:bg-palette-orange/90"
              >
                {isGeneratingIdea ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <Sparkles className="h-3 w-3" />
                )}
                {t('generateWithAI')}
              </Button>
            </div>
            {isGeneratingIdea ? (
              <div className="min-h-[80px] rounded-md border border-gray-200 dark:border-palette-cream/10 bg-gray-50 dark:bg-palette-dark p-3 space-y-2">
                <div className="h-4 bg-gray-200 dark:bg-gray-700 rounded animate-pulse w-full" />
                <div className="h-4 bg-gray-200 dark:bg-gray-700 rounded animate-pulse w-5/6" />
                <div className="h-4 bg-gray-200 dark:bg-gray-700 rounded animate-pulse w-4/6" />
              </div>
            ) : (
              <Textarea
                value={postFocus}
                onChange={(e) => setPostFocus(e.target.value)}
                placeholder={t('postFocusPlaceholder')}
                className="min-h-[80px] resize-none border-gray-200 dark:border-palette-cream/10 bg-gray-50 dark:bg-palette-dark text-gray-900 dark:text-palette-cream focus:border-palette-orange focus:ring-palette-orange/20 placeholder:text-gray-400 dark:placeholder:text-gray-500"
                maxLength={500}
              />
            )}
          </div>

          {/* Goal, Audience, Voice - Same Row */}
          <div className="grid grid-cols-3 gap-3">
            {/* Goal */}
            <div className="space-y-2">
              <Label className="flex items-center gap-1.5 text-sm font-medium">
                <Target className="h-3.5 w-3.5 text-gray-500" />
                {t('goal')}
              </Label>
              {isGeneratingIdea ? (
                <div className="h-9 rounded-md border border-gray-200 dark:border-palette-cream/10 bg-gray-50 dark:bg-palette-dark px-3 flex items-center">
                  <div className="h-3.5 bg-gray-200 dark:bg-gray-700 rounded animate-pulse w-full" />
                </div>
              ) : (
                <Select
                  value={goal}
                  onValueChange={setGoal}
                  open={openDropdown === 'goal'}
                  onOpenChange={(isOpen) => setOpenDropdown(isOpen ? 'goal' : null)}
                >
                  <SelectTrigger className="h-9 border-gray-200 dark:border-palette-cream/10 bg-gray-50 dark:bg-palette-dark text-gray-900 dark:text-palette-cream focus:border-palette-orange focus:ring-palette-orange/20">
                    <SelectValue placeholder={t('selectGoal')} />
                  </SelectTrigger>
                  <SelectContent>
                    {availableGoals.map((g) => (
                      <SelectItem key={g} value={g}>
                        {g}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>

            {/* Target Audience */}
            <div className="space-y-2">
              <Label className="flex items-center gap-1.5 text-sm font-medium">
                <Users className="h-3.5 w-3.5 text-gray-500" />
                {t('audience')}
              </Label>
              {isGeneratingIdea ? (
                <div className="h-9 rounded-md border border-gray-200 dark:border-palette-cream/10 bg-gray-50 dark:bg-palette-dark px-3 flex items-center">
                  <div className="h-3.5 bg-gray-200 dark:bg-gray-700 rounded animate-pulse w-full" />
                </div>
              ) : (
                <Select
                  value={targetAudience}
                  onValueChange={setTargetAudience}
                  open={openDropdown === 'audience'}
                  onOpenChange={(isOpen) => setOpenDropdown(isOpen ? 'audience' : null)}
                >
                  <SelectTrigger className="h-9 border-gray-200 dark:border-palette-cream/10 bg-gray-50 dark:bg-palette-dark text-gray-900 dark:text-palette-cream focus:border-palette-orange focus:ring-palette-orange/20">
                    <SelectValue placeholder={t('selectAudience')} />
                  </SelectTrigger>
                  <SelectContent>
                    {availableAudiences.map((a) => (
                      <SelectItem key={a} value={a}>
                        {a}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>

            {/* Voice */}
            <div className="space-y-2">
              <Label className="flex items-center gap-1.5 text-sm font-medium">
                <MessageSquare className="h-3.5 w-3.5 text-gray-500" />
                {t('voice')}
              </Label>
              {isGeneratingIdea ? (
                <div className="h-9 rounded-md border border-gray-200 dark:border-palette-cream/10 bg-gray-50 dark:bg-palette-dark px-3 flex items-center">
                  <div className="h-3.5 bg-gray-200 dark:bg-gray-700 rounded animate-pulse w-full" />
                </div>
              ) : (
                <Select
                  value={voice}
                  onValueChange={setVoice}
                  open={openDropdown === 'voice'}
                  onOpenChange={(isOpen) => setOpenDropdown(isOpen ? 'voice' : null)}
                >
                  <SelectTrigger className="h-9 border-gray-200 dark:border-palette-cream/10 bg-gray-50 dark:bg-palette-dark text-gray-900 dark:text-palette-cream focus:border-palette-orange focus:ring-palette-orange/20">
                    <SelectValue placeholder={t('selectVoice')} />
                  </SelectTrigger>
                  <SelectContent>
                    {availableVoices.map((v) => (
                      <SelectItem key={v} value={v}>
                        {v}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          </div>

          {/* Additional Instructions */}
          <div className="space-y-2">
            <Label className="text-sm font-medium text-gray-600 dark:text-gray-400">
              {t('additionalInstructions')}
            </Label>
            <Textarea
              value={additionalInstructions}
              onChange={(e) => setAdditionalInstructions(e.target.value)}
              placeholder={t('additionalInstructionsPlaceholder')}
              className="min-h-[60px] resize-none border-gray-200 dark:border-palette-cream/10 bg-gray-50 dark:bg-palette-dark text-gray-900 dark:text-palette-cream focus:border-palette-orange focus:ring-palette-orange/20 placeholder:text-gray-400 dark:placeholder:text-gray-500"
              maxLength={500}
            />
          </div>

          {/* Generate Image Toggle */}
          <div className="flex items-center justify-between p-3 bg-gray-50 dark:bg-gray-800/50 rounded-lg">
            <div className="flex items-center gap-2">
              <ImageIcon className="h-4 w-4 text-palette-orange" />
              <div className="flex items-center gap-1.5">
                <p className="text-sm font-medium">{t('generateImage')}</p>
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Info className="h-3.5 w-3.5 text-gray-400 cursor-help" />
                    </TooltipTrigger>
                    <TooltipContent side="top" className="max-w-[250px]">
                      <p className="text-xs">{t('generateImageTooltip')}</p>
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              </div>
            </div>
            <Switch
              checked={generateImage}
              onCheckedChange={setGenerateImage}
            />
          </div>

          {/* Image Instructions (shown when generateImage is enabled) */}
          {generateImage && (
            <div className="space-y-2">
              <Label className="text-sm font-medium text-gray-600 dark:text-gray-400">
                {t('imageInstructions')}
              </Label>
              <Textarea
                value={imageInstructions}
                onChange={(e) => setImageInstructions(e.target.value)}
                placeholder={t('imageInstructionsPlaceholder')}
                className="min-h-[60px] resize-none border-gray-200 dark:border-palette-cream/10 bg-gray-50 dark:bg-palette-dark text-gray-900 dark:text-palette-cream focus:border-palette-orange focus:ring-palette-orange/20 placeholder:text-gray-400 dark:placeholder:text-gray-500"
                maxLength={300}
              />
            </div>
          )}

          {/* Optimize Per Platform Toggle */}
          {selectedPlatforms.length > 1 && (
            <div className="flex items-center justify-between p-3 bg-gray-50 dark:bg-gray-800/50 rounded-lg">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-palette-orange" />
                <div>
                  <p className="text-sm font-medium">{t('optimizePerPlatform')}</p>
                  <p className="text-xs text-gray-500">{t('optimizePerPlatformDescription')}</p>
                </div>
              </div>
              <Switch
                checked={optimizePerPlatform}
                onCheckedChange={setOptimizePerPlatform}
              />
            </div>
          )}

          {/* Error Message */}
          {error && (
            <div className="p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg">
              <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex justify-end gap-3 pt-4 border-t">
          <Button variant="outline" onClick={() => handleClose(false)}>
            {tCommon('cancel')}
          </Button>
          <Button
            onClick={handleGenerate}
            disabled={isGenerating || !postFocus.trim()}
            className={cn(
              'gap-2',
              'bg-palette-dark dark:bg-palette-orange hover:bg-palette-dark/80 dark:hover:bg-palette-orange/90 text-white'
            )}
          >
            {isGenerating ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                {t('generating')}
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                {t('generate')}
              </>
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
