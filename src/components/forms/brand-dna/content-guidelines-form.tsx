"use client"

import React from 'react'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import { MultiSelect } from '@/components/ui/multi-select'
import { MultiSelectChips } from './multi-select-chips'
import { Megaphone, FileText, Lightbulb, Image as ImageIcon, AlertCircle } from 'lucide-react'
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
}

export interface ContentGuidelinesFormProps {
  data: ContentGuidelinesFormData
  onChange: (data: ContentGuidelinesFormData) => void
  showFullForm?: boolean // If false, show only basic fields (for campaign creation)
  showCampaignFields?: boolean // Reserved for future campaign-specific fields
}

export function ContentGuidelinesForm({ data, onChange, showCampaignFields = false }: ContentGuidelinesFormProps) {
  const t = useTranslations('dashboard.brandDna.forms.contentGuidelines')
  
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
  
  const CONTENT_THEMES_OPTIONS = [
    t('contentThemes.options.productEducation'),
    t('contentThemes.options.industryInsights'),
    t('contentThemes.options.customerStories'),
    t('contentThemes.options.behindTheScenes'),
    t('contentThemes.options.tipsHowTos'),
    t('contentThemes.options.companyNews'),
    t('contentThemes.options.caseStudies'),
    t('contentThemes.options.trendsAnalysis')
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
  
  // Input states for custom chip creation
  const [tonesInput, setTonesInput] = React.useState('')
  const [contentThemesInput, setContentThemesInput] = React.useState('')

  const updateData = (updates: Partial<ContentGuidelinesFormData>) => {
    onChange({ ...data, ...updates })
  }

  // Chip handlers
  const handleToneOfVoiceChange = (selected: string[]) => {
    const limited = selected.slice(0, MAX_CHIP_SELECTIONS)
    updateData({ toneOfVoice: limited })
  }

  const handleContentThemesChange = (selected: string[]) => {
    const limited = selected.slice(0, MAX_CHIP_SELECTIONS)
    updateData({ contentThemes: limited })
  }

  const handlePostStructureChange = (selected: string[]) => {
    updateData({ postStructure: selected })
  }

  const handleContentFormatsChange = (selected: string[]) => {
    updateData({ contentFormats: selected })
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

  const handleAddContentThemeChip = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && contentThemesInput.trim()) {
      e.preventDefault()
      if (!data.contentThemes.includes(contentThemesInput.trim()) && data.contentThemes.length < MAX_CHIP_SELECTIONS) {
        const updated = [...data.contentThemes, contentThemesInput.trim()]
        updateData({ contentThemes: updated })
        setContentThemesInput('')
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

      {/* Content Structure Section */}
      <div className="space-y-6">
        <div className="flex items-center gap-3 mb-2">
          <div className="p-2 bg-gradient-to-br from-green-50 to-green-100 dark:from-green-900/30 dark:to-green-800/30 rounded-lg">
            <FileText className="h-5 w-5 text-green-600 dark:text-green-400" />
          </div>
          <h3 className="text-xl font-semibold text-palette-navy dark:text-palette-cream">{t('contentStructure.title')}</h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Preferred Post Structure */}
          <div className="space-y-3">
            <Label className="text-sm font-semibold text-gray-700 dark:text-palette-cream flex items-center gap-2">
              {t('contentStructure.postStructure.label')}
              <span className="text-red-500 font-semibold">*</span>
            </Label>
            <MultiSelect
              options={POST_STRUCTURE_OPTIONS}
              value={data.postStructure}
              onChange={handlePostStructureChange}
              placeholder={t('contentStructure.postStructure.placeholder')}
              className="w-full"
            />
          </div>

          {/* Preferred Content Length */}
          <div className="space-y-3">
            <Label className="text-sm font-semibold text-gray-700 dark:text-palette-cream flex items-center gap-2">
              {t('contentStructure.contentLength.label')}
              <span className="text-red-500 font-semibold">*</span>
            </Label>
            <Select
              value={data.contentLength}
              onValueChange={(value) => updateData({ contentLength: value })}
            >
              <SelectTrigger className="!border-gray-300 dark:!border-palette-cream/10 bg-white dark:bg-[#2a2a2a] focus:!border-gray-400 dark:focus:!border-palette-cream/20 focus-visible:!border-gray-400 dark:focus-visible:!border-palette-cream/20 focus:ring-2 focus-visible:ring-2 focus:ring-gray-200 dark:focus:ring-[#ff6d1f]/20 dark:focus-visible:ring-[#ff6d1f]/20 transition-all duration-200 text-palette-navy dark:text-palette-cream h-11">
                <SelectValue placeholder={t('contentStructure.contentLength.placeholder')} />
              </SelectTrigger>
              <SelectContent>
                {CONTENT_LENGTH_OPTIONS.map((option, index) => {
                  // Map to English keys for storage (values are stored in English)
                  const englishKeys = ['Very Short (1-2 sentences)', 'Short (2-3 sentences)', 'Medium (1-2 paragraphs)', 'Long (3+ paragraphs)', 'Mix']
                  const englishValue = englishKeys[index]
                  return (
                    <SelectItem key={option} value={englishValue}>
                      {option}
                    </SelectItem>
                  )
                })}
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>

      {/* Content Themes Section */}
      <div className="space-y-6">
        <div className="flex items-center gap-3 mb-2">
          <div className="p-2 bg-gradient-to-br from-purple-50 to-purple-100 dark:from-purple-900/30 dark:to-purple-800/30 rounded-lg">
            <Lightbulb className="h-5 w-5 text-purple-600 dark:text-purple-400" />
          </div>
          <div className="flex-1">
            <h3 className="text-xl font-semibold text-palette-navy dark:text-palette-cream flex items-center gap-2">
              {t('contentThemes.title')}
              <span className="text-red-500 font-semibold">*</span>
            </h3>
            <p className="text-sm text-gray-500 dark:text-palette-cream/70 mt-1">{t('contentThemes.description')}</p>
          </div>
          <Badge variant="outline" className="text-sm font-medium border-gray-300 dark:border-border bg-gray-50 dark:bg-[#333333] text-gray-700 dark:text-palette-cream">
            {data.contentThemes.length} / {MAX_CHIP_SELECTIONS}
          </Badge>
        </div>
        <div className="space-y-4">
          <MultiSelectChips
            options={CONTENT_THEMES_OPTIONS}
            selected={data.contentThemes}
            onChange={handleContentThemesChange}
            colorClass="bg-palette-navy"
          />
          <div className="pt-2 border-t border-gray-100 dark:border-border">
            <Input
              id="contentThemes"
              value={contentThemesInput}
              onChange={(e) => setContentThemesInput(e.target.value)}
              onKeyDown={handleAddContentThemeChip}
              placeholder={t('contentThemes.placeholder')}
              className="!border-gray-300 dark:!border-palette-cream/10 bg-white dark:bg-[#2a2a2a] focus:!border-gray-400 dark:focus:!border-palette-cream/20 focus-visible:!border-gray-400 dark:focus-visible:!border-palette-cream/20 focus:ring-2 focus-visible:ring-2 focus:ring-gray-200 dark:focus:ring-[#ff6d1f]/20 dark:focus-visible:ring-[#ff6d1f]/20 transition-all duration-200 placeholder:text-gray-400 dark:placeholder:text-palette-cream/50 text-palette-navy dark:text-palette-cream h-10"
            />
          </div>
        </div>
      </div>

      {/* Content Formats Section */}
      <div className="space-y-6">
        <div className="flex items-center gap-3 mb-2">
          <div className="p-2 bg-gradient-to-br from-yellow-50 to-yellow-100 dark:from-yellow-900/30 dark:to-yellow-800/30 rounded-lg">
            <ImageIcon className="h-5 w-5 text-yellow-600 dark:text-yellow-400" />
          </div>
          <h3 className="text-xl font-semibold text-palette-navy dark:text-palette-cream">{t('contentFormats.title')}</h3>
        </div>
        <div className="space-y-4">
          <Label className="text-sm font-semibold text-gray-700 dark:text-palette-cream flex items-center gap-2">
            {t('contentFormats.label')}
            <span className="text-red-500 font-semibold">*</span>
          </Label>
          <MultiSelectChips
            options={CONTENT_FORMAT_OPTIONS}
            selected={data.contentFormats}
            onChange={handleContentFormatsChange}
            colorClass="bg-palette-navy"
            bypassLimitOptions={CONTENT_FORMAT_OPTIONS}
            disabledOptions={[t('contentFormats.video')]}
          />
          <p className="text-xs text-gray-500 dark:text-palette-cream/70 mt-2">
            <strong>{t('contentFormats.textImage')}:</strong> {t('contentFormats.textImageDescription')}
          </p>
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

          {/* Include Hashtags - Shown in campaign creation mode */}
          {showCampaignFields && (
            <div className="pt-6 border-t border-gray-100 dark:border-border">
              <div className="space-y-3">
                <Label className="text-sm font-semibold text-gray-700 dark:text-palette-cream flex items-center gap-2">
                  {t('guidelines.includeHashtags.label')}
                  <span className="text-red-500 font-semibold">*</span>
                </Label>
                <Select
                  value={data.includeHashtags || ''}
                  onValueChange={(value) => updateData({ includeHashtags: value })}
                >
                  <SelectTrigger className="!border-gray-300 dark:!border-palette-cream/10 bg-white dark:bg-[#2a2a2a] focus:!border-gray-400 dark:focus:!border-palette-cream/20 focus-visible:!border-gray-400 dark:focus-visible:!border-palette-cream/20 focus:ring-2 focus-visible:ring-2 focus:ring-gray-200 dark:focus:ring-[#ff6d1f]/20 dark:focus-visible:ring-[#ff6d1f]/20 transition-all duration-200 text-palette-navy dark:text-palette-cream h-11">
                    <SelectValue placeholder={t('guidelines.includeHashtags.placeholder')} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="always">{t('guidelines.includeHashtags.always')}</SelectItem>
                    <SelectItem value="sometimes">{t('guidelines.includeHashtags.sometimes')}</SelectItem>
                    <SelectItem value="never">{t('guidelines.includeHashtags.never')}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}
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

