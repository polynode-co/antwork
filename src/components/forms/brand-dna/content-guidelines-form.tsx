"use client"

import React from 'react'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import { MultiSelect } from '@/components/ui/multi-select'
import { MultiSelectChips } from './multi-select-chips'
import { Megaphone, FileText, Image as ImageIcon, AlertCircle, Users } from 'lucide-react'
import { useTranslations } from 'next-intl'

const MAX_CHIP_SELECTIONS = 5

export interface ContentGuidelinesFormData {
  contentPurpose: string[]
  toneOfVoice: string[]
  postStructure: string[]
  contentLength: string
  postingFrequency: string // Kept for backward compatibility, but not displayed in form
  contentThemes: string[]
  contentFormats: string[]
  doNotMention: string
  includeHashtags?: string // Optional, for campaign creation
  targetAudience: string[]
}

export interface ContentGuidelinesFormProps {
  data: ContentGuidelinesFormData
  onChange: (data: ContentGuidelinesFormData) => void
  showFullForm?: boolean // If false, show only basic fields (for campaign creation)
  showCampaignFields?: boolean // Reserved for future campaign-specific fields
}

export function ContentGuidelinesForm({ data, onChange, showCampaignFields = false }: ContentGuidelinesFormProps) {
  const t = useTranslations('dashboard.brandDna.forms.contentGuidelines')
  
  // Ensure targetAudience is always an array
  const safeData = {
    ...data,
    targetAudience: data.targetAudience || []
  }
  
  // Translated options
  const TONE_OPTIONS = [
    t('toneAndVoice.options.professional'),
    t('toneAndVoice.options.casual'),
    t('toneAndVoice.options.friendly'),
    t('toneAndVoice.options.authoritative'),
    t('toneAndVoice.options.conversational'),
    t('toneAndVoice.options.playful'),
    t('toneAndVoice.options.inspirational'),
    t('toneAndVoice.options.educational'),
    t('toneAndVoice.options.empathetic'),
    t('toneAndVoice.options.bold')
  ]
  
  const POST_STRUCTURE_OPTIONS = [
    t('contentStructure.postStructure.options.hookValueCta'),
    t('contentStructure.postStructure.options.storyLessonInvite'),
    t('contentStructure.postStructure.options.problemSolutionBenefit'),
    t('contentStructure.postStructure.options.questionInsightCta'),
    t('contentStructure.postStructure.options.factExplanationTakeaway'),
    t('contentStructure.postStructure.options.tipWhyItWorksCta'),
    t('contentStructure.postStructure.options.quoteReflectionEngagement'),
    t('contentStructure.postStructure.options.hookStoryCta'),
    t('contentStructure.postStructure.options.problemAgitationSolution'),
    t('contentStructure.postStructure.options.beforeAfterBridge')
  ]
  
  const CONTENT_FORMAT_OPTIONS = [
    t('contentFormats.textOnly'),
    t('contentFormats.textImage'),
    t('contentFormats.video')
  ]
  
  const CONTENT_LENGTH_OPTIONS = [
    t('contentStructure.contentLength.veryShort'),
    t('contentStructure.contentLength.short'),
    t('contentStructure.contentLength.medium'),
    t('contentStructure.contentLength.long'),
    t('contentStructure.contentLength.mix')
  ]

  const TARGET_AUDIENCE_OPTIONS = [
    'Entrepreneurs',
    'Small business owners',
    'Startup founders',
    'Marketing professionals',
    'Product managers',
    'Developers',
    'Designers',
    'Sales professionals',
    'Decision makers',
    'General audience'
  ]
  
  // Input states for custom chip creation
  const [tonesInput, setTonesInput] = React.useState('')
  const [targetAudienceInput, setTargetAudienceInput] = React.useState('')

  const updateData = (updates: Partial<ContentGuidelinesFormData>) => {
    onChange({ ...data, targetAudience: data.targetAudience || [], ...updates })
  }

  // Chip handlers
  const handleToneOfVoiceChange = (selected: string[]) => {
    const limited = selected.slice(0, MAX_CHIP_SELECTIONS)
    updateData({ toneOfVoice: limited })
  }

  const handlePostStructureChange = (selected: string[]) => {
    updateData({ postStructure: selected })
  }

  const handleContentFormatsChange = (selected: string[]) => {
    updateData({ contentFormats: selected })
  }

  const handleTargetAudienceChange = (selected: string[]) => {
    const limited = selected.slice(0, MAX_CHIP_SELECTIONS)
    updateData({ targetAudience: limited })
  }

  const handleAddToneChip = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && tonesInput.trim()) {
      e.preventDefault()
      if (!data.toneOfVoice.includes(tonesInput.trim()) && data.toneOfVoice.length < MAX_CHIP_SELECTIONS) {
        const updated = [...data.toneOfVoice, tonesInput.trim()]
        updateData({ toneOfVoice: updated })
        setTonesInput('')
      }
    }
  }

  const handleAddTargetAudienceChip = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && targetAudienceInput.trim()) {
      e.preventDefault()
      const currentAudience = safeData.targetAudience
      if (!currentAudience.includes(targetAudienceInput.trim()) && currentAudience.length < MAX_CHIP_SELECTIONS) {
        const updated = [...currentAudience, targetAudienceInput.trim()]
        updateData({ targetAudience: updated })
        setTargetAudienceInput('')
      }
    }
  }

  return (
    <div className="space-y-10">
      {/* Tone & Voice Section */}
      <div className="space-y-6">
        <div className="flex items-center gap-3 mb-2">
          <div className="p-2 bg-gradient-to-br from-blue-50 to-blue-100 dark:from-blue-900/30 dark:to-blue-800/30 rounded-lg">
            <Megaphone className="h-5 w-5 text-blue-600 dark:text-blue-400" />
          </div>
          <div className="flex-1">
            <h3 className="text-xl font-semibold text-palette-navy dark:text-palette-cream flex items-center gap-2">
              {t('toneAndVoice.title')}
              <span className="text-red-500 font-semibold">*</span>
            </h3>
            <p className="text-sm text-gray-500 dark:text-palette-cream/70 mt-1">{t('toneAndVoice.description')}</p>
          </div>
          <Badge variant="outline" className="text-sm font-medium border-gray-300 dark:border-border bg-gray-50 dark:bg-[#333333] text-gray-700 dark:text-palette-cream">
            {data.toneOfVoice.length} / {MAX_CHIP_SELECTIONS}
          </Badge>
        </div>
        <div className="space-y-4">
          <MultiSelectChips
            options={TONE_OPTIONS}
            selected={data.toneOfVoice}
            onChange={handleToneOfVoiceChange}
            colorClass="bg-palette-navy"
          />
          <div className="pt-2 border-t border-gray-100 dark:border-border">
            <Input
              value={tonesInput}
              onChange={(e) => setTonesInput(e.target.value)}
              onKeyDown={handleAddToneChip}
              placeholder={t('toneAndVoice.placeholder')}
              className="!border-gray-300 dark:!border-palette-cream/10 bg-white dark:bg-[#2a2a2a] focus:!border-gray-400 dark:focus:!border-palette-cream/20 focus-visible:!border-gray-400 dark:focus-visible:!border-palette-cream/20 focus:ring-2 focus-visible:ring-2 focus:ring-gray-200 dark:focus:ring-[#ff6d1f]/20 dark:focus-visible:ring-[#ff6d1f]/20 transition-all duration-200 placeholder:text-gray-400 dark:placeholder:text-palette-cream/50 text-palette-navy dark:text-palette-cream h-10"
            />
          </div>
        </div>
      </div>

      {/* Target Audience Section */}
      <div className="space-y-6">
        <div className="flex items-center gap-3 mb-2">
          <div className="p-2 bg-gradient-to-br from-green-50 to-green-100 dark:from-green-900/30 dark:to-green-800/30 rounded-lg">
            <Users className="h-5 w-5 text-green-600 dark:text-green-400" />
          </div>
          <div className="flex-1">
            <h3 className="text-xl font-semibold text-palette-navy dark:text-palette-cream flex items-center gap-2">
              Target Audience
              <span className="text-red-500 font-semibold">*</span>
            </h3>
            <p className="text-sm text-gray-500 dark:text-palette-cream/70 mt-1">Define who your content is for</p>
          </div>
          <Badge variant="outline" className="text-sm font-medium border-gray-300 dark:border-border bg-gray-50 dark:bg-[#333333] text-gray-700 dark:text-palette-cream">
            {safeData.targetAudience.length} / {MAX_CHIP_SELECTIONS}
          </Badge>
        </div>
        <div className="space-y-4">
          <MultiSelectChips
            options={TARGET_AUDIENCE_OPTIONS}
            selected={safeData.targetAudience}
            onChange={handleTargetAudienceChange}
            colorClass="bg-palette-navy"
          />
          <div className="pt-2 border-t border-gray-100 dark:border-border">
            <Input
              value={targetAudienceInput}
              onChange={(e) => setTargetAudienceInput(e.target.value)}
              onKeyDown={handleAddTargetAudienceChip}
              placeholder="Add custom target audience and press Enter"
              className="!border-gray-300 dark:!border-palette-cream/10 bg-white dark:bg-[#2a2a2a] focus:!border-gray-400 dark:focus:!border-palette-cream/20 focus-visible:!border-gray-400 dark:focus-visible:!border-palette-cream/20 focus:ring-2 focus-visible:ring-2 focus:ring-gray-200 dark:focus:ring-[#ff6d1f]/20 dark:focus-visible:ring-[#ff6d1f]/20 transition-all duration-200 placeholder:text-gray-400 dark:placeholder:text-palette-cream/50 text-palette-navy dark:text-palette-cream h-10"
            />
          </div>
        </div>
      </div>



      {/* Content Guidelines Section */}
      <div className="space-y-6">
        <div className="flex items-center gap-3 mb-2">
          <div className="p-2 bg-gradient-to-br from-red-50 to-red-100 dark:from-red-900/30 dark:to-red-800/30 rounded-lg">
            <AlertCircle className="h-5 w-5 text-red-600 dark:text-red-400" />
          </div>
          <h3 className="text-xl font-semibold text-palette-navy dark:text-palette-cream">{t('guidelines.title')}</h3>
        </div>
        <div className="space-y-6">
          {/* Topics to Avoid */}
          <div className="space-y-3">
            <Label htmlFor="doNotMention" className="text-sm font-semibold text-gray-700 dark:text-palette-cream flex items-center justify-between">
              {t('guidelines.topicsToAvoid.label')}
              <Badge variant="outline" className="text-xs bg-gray-50 dark:bg-[#333333] text-gray-500 dark:text-palette-cream/70 border-gray-200 dark:border-border font-normal">
                {t('guidelines.topicsToAvoid.optional')}
              </Badge>
            </Label>
            <Textarea
              id="doNotMention"
              value={data.doNotMention}
              onChange={(e) => updateData({ doNotMention: e.target.value })}
              placeholder={t('guidelines.topicsToAvoid.placeholder')}
              className="!border-gray-300 dark:!border-palette-cream/10 bg-white dark:bg-[#2a2a2a] focus:!border-gray-400 dark:focus:!border-palette-cream/20 focus-visible:!border-gray-400 dark:focus-visible:!border-palette-cream/20 focus:ring-2 focus-visible:ring-2 focus:ring-gray-200 dark:focus:ring-[#ff6d1f]/20 dark:focus-visible:ring-[#ff6d1f]/20 transition-all duration-200 placeholder:text-gray-400 dark:placeholder:text-palette-cream/50 text-palette-navy dark:text-palette-cream min-h-[100px] resize-y"
            />
          </div>

        </div>
      </div>

      {/* Campaign-specific fields */}
      {showCampaignFields && (
        <>
          {/* Reserved for future campaign-specific fields */}
        </>
      )}
    </div>
  )
}

