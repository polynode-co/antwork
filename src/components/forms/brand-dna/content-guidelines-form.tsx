"use client"

import React from 'react'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import { MultiSelect } from '@/components/ui/multi-select'
import { MultiSelectChips } from './multi-select-chips'

// Constants
const TONE_OPTIONS = [
  'Professional', 'Casual', 'Friendly', 'Authoritative', 'Conversational',
  'Playful', 'Inspirational', 'Educational', 'Empathetic', 'Bold'
]

const CONTENT_THEMES_OPTIONS = [
  'Product Education', 'Industry Insights', 'Customer Stories', 'Behind-the-scenes',
  'Tips & How-tos', 'Company News', 'Case Studies', 'Trends & Analysis'
]

const CONTENT_PURPOSE_OPTIONS = [
  'Educate', 'Inspire', 'Entertain', 'Sell', 'Build community', 'Build brand awareness',
  'Generate leads', 'Showcase products',
]

const POST_STRUCTURE_OPTIONS = [
  'Hook → Value → CTA',
  'Story → Lesson → Invite',
  'Problem → Solution → Benefit',
  'Question → Insight → Call to Action',
  'Fact → Explanation → Takeaway',
  'Tip → Why it Works → CTA',
  'Quote → Reflection → Engagement',
  'Hook → Story → CTA',
  'Problem → Agitation → Solution (PAS)',
  'Before → After → Bridge (BAB)'
]

const CONTENT_FORMAT_OPTIONS = [
  'Text',
  'Image',
  'Video',
  'Carousel'
]

const CONTENT_LENGTH_OPTIONS = [
  'Very Short (1-2 sentences)',
  'Short (2-3 sentences)',
  'Medium (1-2 paragraphs)',
  'Long (3+ paragraphs)',
  'Varies by platform'
]

const POSTING_FREQUENCY_OPTIONS = [
  'Multiple times per day',
  'Once per day',
  '3-5 times per week',
  '2-3 times per week',
  'Once per week',
  'A few times per month',
  'Varies'
]

const MAX_CHIP_SELECTIONS = 5
const MAX_POST_STRUCTURE_SELECTIONS = 3

export interface ContentGuidelinesFormData {
  contentPurpose: string[]
  toneOfVoice: string[]
  postStructure: string[]
  contentLength: string
  postingFrequency: string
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
  // Input states for custom chip creation
  const [contentPurposeInput, setContentPurposeInput] = React.useState('')
  const [tonesInput, setTonesInput] = React.useState('')
  const [contentThemesInput, setContentThemesInput] = React.useState('')

  const updateData = (updates: Partial<ContentGuidelinesFormData>) => {
    onChange({ ...data, ...updates })
  }

  // Chip handlers
  const handleContentPurposeChange = (selected: string[]) => {
    const limited = selected.slice(0, MAX_CHIP_SELECTIONS)
    updateData({ contentPurpose: limited })
  }

  const handleToneOfVoiceChange = (selected: string[]) => {
    const limited = selected.slice(0, MAX_CHIP_SELECTIONS)
    updateData({ toneOfVoice: limited })
  }

  const handleContentThemesChange = (selected: string[]) => {
    const limited = selected.slice(0, MAX_CHIP_SELECTIONS)
    updateData({ contentThemes: limited })
  }

  const handlePostStructureChange = (selected: string[]) => {
    const limited = selected.slice(0, MAX_POST_STRUCTURE_SELECTIONS)
    updateData({ postStructure: limited })
  }

  const handleContentFormatsChange = (selected: string[]) => {
    updateData({ contentFormats: selected })
  }

  const handleAddContentPurposeChip = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && contentPurposeInput.trim()) {
      e.preventDefault()
      if (!data.contentPurpose.includes(contentPurposeInput.trim()) && data.contentPurpose.length < MAX_CHIP_SELECTIONS) {
        const updated = [...data.contentPurpose, contentPurposeInput.trim()]
        updateData({ contentPurpose: updated })
        setContentPurposeInput('')
      }
    }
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
      {/* Content Purpose and Tone of Voice - Side by Side */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Content Purpose - First Question */}
        <div className="space-y-2.5">
          <Label className="text-xs text-gray-600 font-medium">
            What is the primary purpose of your brand&apos;s content? <span className="text-gray-500 font-normal">{data.contentPurpose.length} / {MAX_CHIP_SELECTIONS}</span>
          </Label>
          <MultiSelectChips
            options={CONTENT_PURPOSE_OPTIONS}
            selected={data.contentPurpose}
            onChange={handleContentPurposeChange}
            colorClass="bg-palette-navy"
          />
          <Input
            value={contentPurposeInput}
            onChange={(e) => setContentPurposeInput(e.target.value)}
            onKeyDown={handleAddContentPurposeChip}
            placeholder="Type and press Enter to add custom purpose..."
            className="bg-transparent border-0 hover:border-0 focus:border-0 focus:ring-0 placeholder:text-gray-400 text-sm transition-all shadow-none"
          />
        </div>

        {/* Tone of Voice - Second Question */}
        <div className="space-y-2.5">
          <Label className="text-xs text-gray-600 font-medium">
            Tone of Voice <span className="text-gray-500 font-normal">{data.toneOfVoice.length} / {MAX_CHIP_SELECTIONS}</span>
          </Label>
          <MultiSelectChips
            options={TONE_OPTIONS}
            selected={data.toneOfVoice}
            onChange={handleToneOfVoiceChange}
            colorClass="bg-palette-navy"
          />
          <Input
            value={tonesInput}
            onChange={(e) => setTonesInput(e.target.value)}
            onKeyDown={handleAddToneChip}
            placeholder="Type and press Enter to add a custom tone..."
            className="bg-transparent border-0 hover:border-0 focus:border-0 focus:ring-0 placeholder:text-gray-400 text-sm transition-all shadow-none"
          />
        </div>
      </div>

      {/* Multi-select Dropdowns - Horizontal Row */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Preferred Post Structure */}
        <div className="space-y-2">
          <Label className="text-xs text-gray-600 font-medium">
            Preferred Post Structure <span className="text-gray-500 font-normal">{data.postStructure.length} / {MAX_POST_STRUCTURE_SELECTIONS}</span>
          </Label>
          <MultiSelect
            options={POST_STRUCTURE_OPTIONS}
            value={data.postStructure}
            onChange={(selected) => {
              const limited = selected.slice(0, MAX_POST_STRUCTURE_SELECTIONS)
              handlePostStructureChange(limited)
            }}
            placeholder="Select post structures..."
            className="w-full"
          />
        </div>

        {/* Preferred Content Length */}
        <div className="space-y-2">
          <Label className="text-xs text-gray-600 font-medium">
            Preferred Content Length
          </Label>
          <Select
            value={data.contentLength}
            onValueChange={(value) => updateData({ contentLength: value })}
          >
            <SelectTrigger className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-gray-400 focus:ring-2 focus:ring-gray-400/20 shadow-sm transition-all hover:bg-white/60 hover:text-inherit">
              <SelectValue placeholder="Select content length..." />
            </SelectTrigger>
            <SelectContent>
              {CONTENT_LENGTH_OPTIONS.map((option) => (
                <SelectItem key={option} value={option} className="hover:bg-white focus:bg-white">
                  {option}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Preferred Posting Frequency */}
        <div className="space-y-2">
          <Label className="text-xs text-gray-600 font-medium">
            Preferred Posting Frequency
          </Label>
          <Select
            value={data.postingFrequency}
            onValueChange={(value) => updateData({ postingFrequency: value })}
          >
            <SelectTrigger className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-gray-400 focus:ring-2 focus:ring-gray-400/20 shadow-sm transition-all hover:bg-white/60 hover:text-inherit">
              <SelectValue placeholder="Select posting frequency..." />
            </SelectTrigger>
            <SelectContent>
              {POSTING_FREQUENCY_OPTIONS.map((option) => (
                <SelectItem key={option} value={option} className="hover:bg-white focus:bg-white">
                  {option}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Preferred Content Themes */}
      <div className="space-y-2.5">
        <Label htmlFor="contentThemes" className="text-xs text-gray-600 font-medium">
          Preferred Content Themes <span className="text-gray-500 font-normal">{data.contentThemes.length} / {MAX_CHIP_SELECTIONS}</span>
        </Label>
        <MultiSelectChips
          options={CONTENT_THEMES_OPTIONS}
          selected={data.contentThemes}
          onChange={handleContentThemesChange}
          colorClass="bg-palette-navy"
        />
        <Input
          id="contentThemes"
          value={contentThemesInput}
          onChange={(e) => setContentThemesInput(e.target.value)}
          onKeyDown={handleAddContentThemeChip}
          placeholder="Type and press Enter to add a custom content theme..."
          className="bg-transparent border-0 hover:border-0 focus:border-0 focus:ring-0 placeholder:text-gray-400 text-sm transition-all shadow-none"
        />
      </div>

      {/* Preferred Content Formats */}
      <div className="space-y-2.5">
        <Label className="text-xs text-gray-600 font-medium">
          Preferred Content Formats
        </Label>
        <MultiSelectChips
          options={CONTENT_FORMAT_OPTIONS}
          selected={data.contentFormats}
          onChange={handleContentFormatsChange}
          colorClass="bg-yellow-500"
          bypassLimitOptions={CONTENT_FORMAT_OPTIONS}
        />
      </div>

      {/* Topics to Avoid - Bottom */}
      <div className="space-y-2.5">
        <Label htmlFor="doNotMention" className="text-xs text-gray-600 font-medium flex items-center justify-between">
          Topics to Avoid
          <Badge variant="outline" className="text-xs bg-white/50 text-gray-500 border-gray-200/50 font-normal">
            Optional
          </Badge>
        </Label>
        <Textarea
          id="doNotMention"
          value={data.doNotMention}
          onChange={(e) => updateData({ doNotMention: e.target.value })}
          placeholder="Sensitive topics, competitors, or subjects you prefer not to discuss"
          className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-red-500 focus:ring-2 focus:ring-red-500/20 min-h-[80px] placeholder:text-gray-400 transition-all resize-y shadow-sm"
        />
      </div>

      {/* Include Hashtags - Always shown */}
      <div className="space-y-2">
        <Label className="text-xs text-gray-600 font-medium">
          Include Hashtags
        </Label>
        <Select
          value={data.includeHashtags || ''}
          onValueChange={(value) => updateData({ includeHashtags: value })}
        >
          <SelectTrigger className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-gray-400 focus:ring-2 focus:ring-gray-400/20 shadow-sm transition-all hover:bg-white/60 hover:text-inherit">
            <SelectValue placeholder="Select..." />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="always" className="hover:bg-white focus:bg-white">Always</SelectItem>
            <SelectItem value="sometimes" className="hover:bg-white focus:bg-white">Sometimes</SelectItem>
            <SelectItem value="never" className="hover:bg-white focus:bg-white">Never</SelectItem>
          </SelectContent>
        </Select>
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

