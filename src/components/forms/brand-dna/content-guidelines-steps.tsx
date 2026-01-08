"use client"

import React from 'react'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { MultiSelectChips } from './multi-select-chips'
import { Megaphone, AlertCircle, Users } from 'lucide-react'
import { useTranslations } from 'next-intl'

const MAX_CHIP_SELECTIONS = 5

export interface ContentGuidelinesStepData {
  toneOfVoice: string[]
  doNotMention: string
  targetAudience: string[]
}

export interface ContentGuidelinesStepProps {
  step: 'tone' | 'audience' | 'guidelines'
  data: ContentGuidelinesStepData
  suggestions?: Partial<ContentGuidelinesStepData>
  onChange: (updates: Partial<ContentGuidelinesStepData>) => void
  onNext: () => void
  onBack?: () => void
  isFirst?: boolean
  isLast?: boolean
}

/**
 * Step 1: Tone of Voice
 */
export function ToneOfVoiceStep({ 
  data, 
  suggestions, 
  onChange,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onNext: _onNext,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onBack: _onBack,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  isFirst: _isFirst = false,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  isLast: _isLast = false
}: Omit<ContentGuidelinesStepProps, 'step'>) {
  const t = useTranslations('dashboard.brandDna.forms.contentGuidelines')
  
  const [tonesInput, setTonesInput] = React.useState('')
  
  // Initialize with suggestions if available and data is empty
  React.useEffect(() => {
    if (suggestions?.toneOfVoice && data.toneOfVoice.length === 0) {
      onChange({ toneOfVoice: suggestions.toneOfVoice })
    }
  }, [suggestions, data.toneOfVoice.length, onChange])
  
  // Build options from suggestions + existing selections (no fixed list)
  const availableOptions = React.useMemo(() => {
    const allOptions = new Set<string>()
    // Add suggestions
    if (suggestions?.toneOfVoice) {
      suggestions.toneOfVoice.forEach(tone => allOptions.add(tone))
    }
    // Add already selected ones
    data.toneOfVoice.forEach(tone => allOptions.add(tone))
    return Array.from(allOptions)
  }, [suggestions?.toneOfVoice, data.toneOfVoice])
  
  const handleToneOfVoiceChange = (selected: string[]) => {
    const limited = selected.slice(0, MAX_CHIP_SELECTIONS)
    onChange({ toneOfVoice: limited })
  }
  
  const handleAddToneChip = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && tonesInput.trim()) {
      e.preventDefault()
      if (!data.toneOfVoice.includes(tonesInput.trim()) && data.toneOfVoice.length < MAX_CHIP_SELECTIONS) {
        const updated = [...data.toneOfVoice, tonesInput.trim()]
        onChange({ toneOfVoice: updated })
        setTonesInput('')
      }
    }
  }
  
  const canContinue = data.toneOfVoice.length > 0
  
  return (
    <div className="space-y-8 w-full">
      {/* Suggestions Banner - Full Width */}
      {suggestions?.toneOfVoice && suggestions.toneOfVoice.length > 0 && (
        <div className="bg-gradient-to-r from-blue-500/20 to-blue-600/20 border border-blue-400/30 rounded-xl p-6 mb-8">
          <div className="flex items-start gap-3">
            <Megaphone className="h-6 w-6 text-blue-400 mt-1 flex-shrink-0" />
            <div className="flex-1">
              <p className="text-base font-semibold text-blue-200 mb-3">
                Suggested based on your brand research:
              </p>
              <div className="flex flex-wrap gap-3">
                {suggestions.toneOfVoice.map((tone) => (
                  <Badge 
                    key={tone}
                    variant="outline"
                    className="bg-blue-500/30 border-blue-400/50 text-blue-100 text-sm px-4 py-2"
                  >
                    {tone}
                  </Badge>
                ))}
              </div>
              <p className="text-sm text-blue-300/80 mt-3">
                You can edit, add, or remove these suggestions
              </p>
            </div>
          </div>
        </div>
      )}
      
      <div className="space-y-6">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-gradient-to-br from-blue-500/20 to-blue-600/20 rounded-xl">
              <Megaphone className="h-6 w-6 text-blue-400" />
            </div>
            <div>
              <h3 className="text-2xl font-semibold text-white flex items-center gap-2">
                {t('toneAndVoice.title')}
                <span className="text-red-400 font-semibold">*</span>
              </h3>
              <p className="text-sm text-gray-400 mt-1">{t('toneAndVoice.description')}</p>
            </div>
          </div>
          <Badge variant="outline" className="text-sm font-medium border-gray-500 bg-gray-800/50 text-gray-300 px-3 py-1">
            {data.toneOfVoice.length} / {MAX_CHIP_SELECTIONS}
          </Badge>
        </div>
        
        <div className="space-y-6">
        {availableOptions.length > 0 ? (
          <MultiSelectChips
            options={availableOptions}
            selected={data.toneOfVoice}
            onChange={handleToneOfVoiceChange}
            colorClass="bg-palette-navy"
          />
        ) : (
          <div className="text-center py-8 text-gray-400">
            <p>Add tone options using the input field below</p>
          </div>
        )}
        <div className="pt-4 border-t border-gray-700">
          <Input
            value={tonesInput}
            onChange={(e) => setTonesInput(e.target.value)}
            onKeyDown={handleAddToneChip}
            placeholder={t('toneAndVoice.placeholder')}
            className="!border-gray-600 dark:!border-gray-600 bg-gray-800/50 dark:bg-gray-800/50 focus:!border-blue-500 dark:focus:!border-blue-500 focus-visible:!border-blue-500 dark:focus-visible:!border-blue-500 focus:ring-2 focus-visible:ring-2 focus:ring-blue-500/20 dark:focus:ring-blue-500/20 dark:focus-visible:ring-blue-500/20 transition-all duration-200 placeholder:text-gray-500 dark:placeholder:text-gray-500 text-white dark:text-white h-12 text-base"
          />
        </div>
        </div>
        
        {!canContinue && (
          <p className="text-sm text-red-400 mt-4">
            Please select at least one tone of voice
          </p>
        )}
      </div>
    </div>
  )
}

/**
 * Step 2: Target Audience
 */
export function TargetAudienceStep({ 
  data, 
  suggestions, 
  onChange,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onNext: _onNext,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onBack: _onBack,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  isFirst: _isFirst = false,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  isLast: _isLast = false
}: Omit<ContentGuidelinesStepProps, 'step'>) {
  const [targetAudienceInput, setTargetAudienceInput] = React.useState('')
  
  // Initialize with suggestions if available and data is empty
  React.useEffect(() => {
    if (suggestions?.targetAudience && data.targetAudience.length === 0) {
      onChange({ targetAudience: suggestions.targetAudience })
    }
  }, [suggestions, data.targetAudience.length, onChange])
  
  // Build options from suggestions + existing selections (no fixed list)
  const availableOptions = React.useMemo(() => {
    const allOptions = new Set<string>()
    // Add suggestions
    if (suggestions?.targetAudience) {
      suggestions.targetAudience.forEach(audience => allOptions.add(audience))
    }
    // Add already selected ones
    data.targetAudience.forEach(audience => allOptions.add(audience))
    return Array.from(allOptions)
  }, [suggestions?.targetAudience, data.targetAudience])
  
  const handleTargetAudienceChange = (selected: string[]) => {
    const limited = selected.slice(0, MAX_CHIP_SELECTIONS)
    onChange({ targetAudience: limited })
  }
  
  const handleAddTargetAudienceChip = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && targetAudienceInput.trim()) {
      e.preventDefault()
      if (!data.targetAudience.includes(targetAudienceInput.trim()) && data.targetAudience.length < MAX_CHIP_SELECTIONS) {
        const updated = [...data.targetAudience, targetAudienceInput.trim()]
        onChange({ targetAudience: updated })
        setTargetAudienceInput('')
      }
    }
  }
  
  const canContinue = data.targetAudience.length > 0
  
  return (
    <div className="space-y-8 w-full">
      {/* Suggestions Banner - Full Width */}
      {suggestions?.targetAudience && suggestions.targetAudience.length > 0 && (
        <div className="bg-gradient-to-r from-green-500/20 to-green-600/20 border border-green-400/30 rounded-xl p-6 mb-8">
          <div className="flex items-start gap-3">
            <Users className="h-6 w-6 text-green-400 mt-1 flex-shrink-0" />
            <div className="flex-1">
              <p className="text-base font-semibold text-green-200 mb-3">
                Suggested based on your brand research:
              </p>
              <div className="flex flex-wrap gap-3">
                {suggestions.targetAudience.map((audience) => (
                  <Badge 
                    key={audience}
                    variant="outline"
                    className="bg-green-500/30 border-green-400/50 text-green-100 text-sm px-4 py-2"
                  >
                    {audience}
                  </Badge>
                ))}
              </div>
              <p className="text-sm text-green-300/80 mt-3">
                You can edit, add, or remove these suggestions
              </p>
            </div>
          </div>
        </div>
      )}
      
      <div className="space-y-6">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-gradient-to-br from-green-500/20 to-green-600/20 rounded-xl">
              <Users className="h-6 w-6 text-green-400" />
            </div>
            <div>
              <h3 className="text-2xl font-semibold text-white flex items-center gap-2">
                Target Audience
                <span className="text-red-400 font-semibold">*</span>
              </h3>
              <p className="text-sm text-gray-400 mt-1">Define who your content is for</p>
            </div>
          </div>
          <Badge variant="outline" className="text-sm font-medium border-gray-500 bg-gray-800/50 text-gray-300 px-3 py-1">
            {data.targetAudience.length} / {MAX_CHIP_SELECTIONS}
          </Badge>
        </div>
        
        <div className="space-y-6">
        {availableOptions.length > 0 ? (
          <MultiSelectChips
            options={availableOptions}
            selected={data.targetAudience}
            onChange={handleTargetAudienceChange}
            colorClass="bg-palette-navy"
          />
        ) : (
          <div className="text-center py-8 text-gray-400">
            <p>Add target audience options using the input field below</p>
          </div>
        )}
        <div className="pt-4 border-t border-gray-700">
          <Input
            value={targetAudienceInput}
            onChange={(e) => setTargetAudienceInput(e.target.value)}
            onKeyDown={handleAddTargetAudienceChip}
            placeholder="Add custom target audience and press Enter"
            className="!border-gray-600 dark:!border-gray-600 bg-gray-800/50 dark:bg-gray-800/50 focus:!border-green-500 dark:focus:!border-green-500 focus-visible:!border-green-500 dark:focus-visible:!border-green-500 focus:ring-2 focus-visible:ring-2 focus:ring-green-500/20 dark:focus:ring-green-500/20 dark:focus-visible:ring-green-500/20 transition-all duration-200 placeholder:text-gray-500 dark:placeholder:text-gray-500 text-white dark:text-white h-12 text-base"
          />
        </div>
        </div>
        
        {!canContinue && (
          <p className="text-sm text-red-400 mt-4">
            Please select at least one target audience
          </p>
        )}
      </div>
    </div>
  )
}

/**
 * Step 3: Content Guidelines (Do Not Mention)
 */
export function ContentGuidelinesStep({ 
  data, 
  suggestions, 
  onChange,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onNext: _onNext,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onBack: _onBack,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  isFirst: _isFirst = false,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  isLast: _isLast = false
}: Omit<ContentGuidelinesStepProps, 'step'>) {
  const t = useTranslations('dashboard.brandDna.forms.contentGuidelines')
  
  // Initialize with suggestions if available and data is empty
  React.useEffect(() => {
    if (suggestions?.doNotMention && !data.doNotMention) {
      onChange({ doNotMention: suggestions.doNotMention })
    }
  }, [suggestions, data.doNotMention, onChange])
  
  return (
    <div className="space-y-8 w-full">
      {/* Suggestions Banner - Full Width */}
      {suggestions?.doNotMention && suggestions.doNotMention.trim() && (
        <div className="bg-gradient-to-r from-red-500/20 to-red-600/20 border border-red-400/30 rounded-xl p-6 mb-8">
          <div className="flex items-start gap-3">
            <AlertCircle className="h-6 w-6 text-red-400 mt-1 flex-shrink-0" />
            <div className="flex-1">
              <p className="text-base font-semibold text-red-200 mb-2">
                Suggested based on your brand research:
              </p>
              <p className="text-sm text-red-100/90">
                {suggestions.doNotMention}
              </p>
              <p className="text-sm text-red-300/80 mt-3">
                You can edit or remove this suggestion
              </p>
            </div>
          </div>
        </div>
      )}
      
      <div className="space-y-6">
        <div className="flex items-center gap-3 mb-6">
          <div className="p-3 bg-gradient-to-br from-red-500/20 to-red-600/20 rounded-xl">
            <AlertCircle className="h-6 w-6 text-red-400" />
          </div>
          <div className="flex-1">
            <h3 className="text-2xl font-semibold text-white flex items-center gap-2">
              {t('guidelines.title')}
              <Badge variant="outline" className="text-xs bg-gray-800/50 text-gray-400 border-gray-600 font-normal ml-2">
                {t('guidelines.topicsToAvoid.optional')}
              </Badge>
            </h3>
            <p className="text-sm text-gray-400 mt-1">Topics or themes to avoid in your content</p>
          </div>
        </div>
        
        <div className="space-y-4">
          <Label htmlFor="doNotMention" className="text-base font-semibold text-gray-300">
            {t('guidelines.topicsToAvoid.label')}
          </Label>
          <Textarea
            id="doNotMention"
            value={data.doNotMention}
            onChange={(e) => onChange({ doNotMention: e.target.value })}
            placeholder={t('guidelines.topicsToAvoid.placeholder')}
            className="!border-gray-600 dark:!border-gray-600 bg-gray-800/50 dark:bg-gray-800/50 focus:!border-red-500 dark:focus:!border-red-500 focus-visible:!border-red-500 dark:focus-visible:!border-red-500 focus:ring-2 focus-visible:ring-2 focus:ring-red-500/20 dark:focus:ring-red-500/20 dark:focus-visible:ring-red-500/20 transition-all duration-200 placeholder:text-gray-500 dark:placeholder:text-gray-500 text-white dark:text-white min-h-[150px] resize-y text-base"
          />
        </div>
        
        <p className="text-sm text-gray-400">
          This step is optional. You can skip it if you don&apos;t have any topics to avoid.
        </p>
      </div>
    </div>
  )
}
