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
    <div className="space-y-6">
      {/* Tone & Voice Section */}
      <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm">
        <div className="flex items-center gap-2 mb-6">
          <div className="p-2 bg-gradient-to-br from-blue-50 to-blue-100 rounded-lg">
            <Megaphone className="h-5 w-5 text-blue-600" />
          </div>
          <div className="flex-1">
            <h3 className="text-lg font-semibold text-palette-navy flex items-center gap-2">
              {t('toneAndVoice.title')}
              <span className="text-red-500 font-semibold">*</span>
            </h3>
            <p className="text-xs text-gray-500 mt-1">{t('toneAndVoice.description')}</p>
          </div>
          <Badge variant="outline" className="text-sm font-medium border-gray-300 bg-gray-50">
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
          <div className="pt-2 border-t border-gray-100">
            <Input
              value={tonesInput}
              onChange={(e) => setTonesInput(e.target.value)}
              onKeyDown={handleAddToneChip}
              placeholder={t('toneAndVoice.placeholder')}
              className="bg-white border-2 border-gray-200 hover:border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 placeholder:text-gray-400 transition-all h-10"
            />
          </div>
        </div>
      </div>

      {/* Content Structure Section */}
      <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm">
        <div className="flex items-center gap-2 mb-6">
          <div className="p-2 bg-gradient-to-br from-green-50 to-green-100 rounded-lg">
            <FileText className="h-5 w-5 text-green-600" />
          </div>
          <h3 className="text-lg font-semibold text-palette-navy">{t('contentStructure.title')}</h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Preferred Post Structure */}
          <div className="space-y-3">
            <Label className="text-sm font-semibold text-gray-700 flex items-center gap-2">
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
            <Label className="text-sm font-semibold text-gray-700 flex items-center gap-2">
              {t('contentStructure.contentLength.label')}
              <span className="text-red-500 font-semibold">*</span>
            </Label>
            <Select
              value={data.contentLength}
              onValueChange={(value) => updateData({ contentLength: value })}
            >
              <SelectTrigger className="bg-white border-2 border-gray-200 hover:border-gray-300 focus:border-green-500 focus:ring-2 focus:ring-green-500/20 h-11 transition-all">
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
      <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm">
        <div className="flex items-center gap-2 mb-6">
          <div className="p-2 bg-gradient-to-br from-purple-50 to-purple-100 rounded-lg">
            <Lightbulb className="h-5 w-5 text-purple-600" />
          </div>
          <div className="flex-1">
            <h3 className="text-lg font-semibold text-palette-navy flex items-center gap-2">
              {t('contentThemes.title')}
              <span className="text-red-500 font-semibold">*</span>
            </h3>
            <p className="text-xs text-gray-500 mt-1">{t('contentThemes.description')}</p>
          </div>
          <Badge variant="outline" className="text-sm font-medium border-gray-300 bg-gray-50">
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
          <div className="pt-2 border-t border-gray-100">
            <Input
              id="contentThemes"
              value={contentThemesInput}
              onChange={(e) => setContentThemesInput(e.target.value)}
              onKeyDown={handleAddContentThemeChip}
              placeholder={t('contentThemes.placeholder')}
              className="bg-white border-2 border-gray-200 hover:border-gray-300 focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20 placeholder:text-gray-400 transition-all h-10"
            />
          </div>
        </div>
      </div>

      {/* Content Formats Section */}
      <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm">
        <div className="flex items-center gap-2 mb-4">
          <div className="p-2 bg-gradient-to-br from-yellow-50 to-yellow-100 rounded-lg">
            <ImageIcon className="h-5 w-5 text-yellow-600" />
          </div>
          <h3 className="text-lg font-semibold text-palette-navy">{t('contentFormats.title')}</h3>
        </div>
        <div className="space-y-3">
          <Label className="text-sm font-semibold text-gray-700 flex items-center gap-2">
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
          <p className="text-xs text-gray-500 mt-2">
            <strong>{t('contentFormats.textImage')}:</strong> {t('contentFormats.textImageDescription')}
          </p>
        </div>
      </div>

      {/* Content Guidelines Section */}
      <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm">
        <div className="flex items-center gap-2 mb-6">
          <div className="p-2 bg-gradient-to-br from-red-50 to-red-100 rounded-lg">
            <AlertCircle className="h-5 w-5 text-red-600" />
          </div>
          <h3 className="text-lg font-semibold text-palette-navy">{t('guidelines.title')}</h3>
        </div>
        <div className="space-y-6">
          {/* Topics to Avoid */}
          <div className="space-y-3">
            <Label htmlFor="doNotMention" className="text-sm font-semibold text-gray-700 flex items-center justify-between">
              {t('guidelines.topicsToAvoid.label')}
              <Badge variant="outline" className="text-xs bg-gray-50 text-gray-500 border-gray-200 font-normal">
                {t('guidelines.topicsToAvoid.optional')}
              </Badge>
            </Label>
            <Textarea
              id="doNotMention"
              value={data.doNotMention}
              onChange={(e) => updateData({ doNotMention: e.target.value })}
              placeholder={t('guidelines.topicsToAvoid.placeholder')}
              className="bg-white border-2 border-gray-200 hover:border-gray-300 focus:border-red-500 focus:ring-2 focus:ring-red-500/20 min-h-[100px] placeholder:text-gray-400 transition-all resize-y"
            />
          </div>

          {/* Include Hashtags - Shown in campaign creation mode */}
          {showCampaignFields && (
            <div className="pt-6 border-t border-gray-100">
              <div className="space-y-3">
                <Label className="text-sm font-semibold text-gray-700 flex items-center gap-2">
                  {t('guidelines.includeHashtags.label')}
                  <span className="text-red-500 font-semibold">*</span>
                </Label>
                <Select
                  value={data.includeHashtags || ''}
                  onValueChange={(value) => updateData({ includeHashtags: value })}
                >
                  <SelectTrigger className="bg-white border-2 border-gray-200 hover:border-gray-300 focus:border-red-500 focus:ring-2 focus:ring-red-500/20 h-11 transition-all">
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

