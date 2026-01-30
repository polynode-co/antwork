"use client"

import React from 'react'
import { Textarea } from '@/components/ui/textarea'
import { Input } from '@/components/ui/input'
import { MultiSelectChips } from './multi-select-chips'
import { Sparkles, Info, Globe } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SUPPORTED_LANGUAGES } from '@/lib/languages'

// Removed selection limit - users can add as many as needed

export interface ContentGuidelinesStepData {
  mainGoals: string[]
  toneOfVoice: string[]
  additionalGuidance: string
  targetAudience: string[]
  language?: string
}

export interface ContentGuidelinesStepProps {
  step: 'goals' | 'tone' | 'audience' | 'guidelines' | 'language'
  data: ContentGuidelinesStepData
  suggestions?: Partial<ContentGuidelinesStepData>
  onChange: (updates: Partial<ContentGuidelinesStepData>) => void
  onNext: () => void
  onBack?: () => void
  isFirst?: boolean
  isLast?: boolean
}

/**
 * Step 1: Main Goals
 */
export function MainGoalsStep({ 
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
  const tSetup = useTranslations('brandSetup.contentSteps.goals')
  
  const [goalsInput, setGoalsInput] = React.useState('')
  
  // Initialize with suggestions if available and data is empty
  React.useEffect(() => {
    if (suggestions?.mainGoals && data.mainGoals.length === 0) {
      onChange({ mainGoals: suggestions.mainGoals })
    }
  }, [suggestions, data.mainGoals.length, onChange])
  
  // Build options from suggestions + existing selections (no fixed list)
  const availableOptions = React.useMemo(() => {
    const allOptions = new Set<string>()
    // Add suggestions
    if (suggestions?.mainGoals) {
      suggestions.mainGoals.forEach(goal => allOptions.add(goal))
    }
    // Add already selected ones
    data.mainGoals.forEach(goal => allOptions.add(goal))
    return Array.from(allOptions)
  }, [suggestions?.mainGoals, data.mainGoals])
  
  const handleMainGoalsChange = (selected: string[]) => {
    onChange({ mainGoals: selected })
  }
  
  const handleAddGoalChip = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && goalsInput.trim()) {
      e.preventDefault()
      if (!data.mainGoals.includes(goalsInput.trim())) {
        const updated = [...data.mainGoals, goalsInput.trim()]
        onChange({ mainGoals: updated })
        setGoalsInput('')
      }
    }
  }
  
  const canContinue = data.mainGoals.length > 0
  
  return (
    <div className="space-y-8 w-full">
      {suggestions?.mainGoals && suggestions.mainGoals.length > 0 && (
        <div className="flex items-center gap-2 text-sm text-gray-400 mb-2">
          <Sparkles className="w-4 h-4 text-blue-400" />
          <span>{tSetup('aiExtractedNote')}</span>
        </div>
      )}
      <div className="space-y-6">
        
        <div className="space-y-6">
        {availableOptions.length > 0 ? (
          <MultiSelectChips
            options={availableOptions}
            selected={data.mainGoals}
            onChange={handleMainGoalsChange}
            colorClass="bg-palette-orange"
          />
        ) : (
          <div className="text-center py-8 text-gray-400">
            <p>{tSetup('addGoalPrompt')}</p>
          </div>
        )}
        <div className="pt-4 border-t border-gray-700">
          <Input
            value={goalsInput}
            onChange={(e) => setGoalsInput(e.target.value)}
            onKeyDown={handleAddGoalChip}
            placeholder={tSetup('placeholder')}
            className="!border-gray-600 dark:!border-gray-600 bg-gray-800/50 dark:bg-gray-800/50 focus:!border-blue-500 dark:focus:!border-blue-500 focus-visible:!border-blue-500 dark:focus-visible:!border-blue-500 focus:ring-2 focus-visible:ring-2 focus:ring-blue-500/20 dark:focus:ring-blue-500/20 dark:focus-visible:ring-blue-500/20 transition-all duration-200 placeholder:text-gray-500 dark:placeholder:text-gray-500 text-white dark:text-white h-12 text-base"
          />
        </div>
        </div>
        
        {!canContinue && (
          <p className="text-sm text-red-400 mt-4">
            {tSetup('required')}
          </p>
        )}
      </div>
    </div>
  )
}

/**
 * Step 2: Tone of Voice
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
  const tSetup = useTranslations('brandSetup.contentSteps.tone')
  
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
    onChange({ toneOfVoice: selected })
  }
  
  const handleAddToneChip = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && tonesInput.trim()) {
      e.preventDefault()
      if (!data.toneOfVoice.includes(tonesInput.trim())) {
        const updated = [...data.toneOfVoice, tonesInput.trim()]
        onChange({ toneOfVoice: updated })
        setTonesInput('')
      }
    }
  }
  
  const canContinue = data.toneOfVoice.length > 0
  
  return (
    <div className="space-y-8 w-full">
      {suggestions?.toneOfVoice && suggestions.toneOfVoice.length > 0 && (
        <div className="flex items-center gap-2 text-sm text-gray-400 mb-2">
          <Sparkles className="w-4 h-4 text-blue-400" />
          <span>{tSetup('aiExtractedNote')}</span>
        </div>
      )}
      <div className="space-y-6">
        
        <div className="space-y-6">
        {availableOptions.length > 0 ? (
          <MultiSelectChips
            options={availableOptions}
            selected={data.toneOfVoice}
            onChange={handleToneOfVoiceChange}
            colorClass="bg-palette-orange"
          />
        ) : (
          <div className="text-center py-8 text-gray-400">
            <p>{tSetup('addTonePrompt')}</p>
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
            {tSetup('required')}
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
  const tSetup = useTranslations('brandSetup.contentSteps.audience')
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
    onChange({ targetAudience: selected })
  }
  
  const handleAddTargetAudienceChip = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && targetAudienceInput.trim()) {
      e.preventDefault()
      if (!data.targetAudience.includes(targetAudienceInput.trim())) {
        const updated = [...data.targetAudience, targetAudienceInput.trim()]
        onChange({ targetAudience: updated })
        setTargetAudienceInput('')
      }
    }
  }
  
  const canContinue = data.targetAudience.length > 0
  
  return (
    <div className="space-y-8 w-full">
      {suggestions?.targetAudience && suggestions.targetAudience.length > 0 && (
        <div className="flex items-center gap-2 text-sm text-gray-400 mb-2">
          <Sparkles className="w-4 h-4 text-blue-400" />
          <span>{tSetup('aiExtractedNote')}</span>
        </div>
      )}
      <div className="space-y-6">
        
        <div className="space-y-6">
        {availableOptions.length > 0 ? (
          <MultiSelectChips
            options={availableOptions}
            selected={data.targetAudience}
            onChange={handleTargetAudienceChange}
            colorClass="bg-palette-orange"
          />
        ) : (
          <div className="text-center py-8 text-gray-400">
            <p>{tSetup('addAudiencePrompt')}</p>
          </div>
        )}
        <div className="pt-4 border-t border-gray-700">
          <Input
            value={targetAudienceInput}
            onChange={(e) => setTargetAudienceInput(e.target.value)}
            onKeyDown={handleAddTargetAudienceChip}
            placeholder={tSetup('placeholder')}
            className="!border-gray-600 dark:!border-gray-600 bg-gray-800/50 dark:bg-gray-800/50 focus:!border-green-500 dark:focus:!border-green-500 focus-visible:!border-green-500 dark:focus-visible:!border-green-500 focus:ring-2 focus-visible:ring-2 focus:ring-green-500/20 dark:focus:ring-green-500/20 dark:focus-visible:ring-green-500/20 transition-all duration-200 placeholder:text-gray-500 dark:placeholder:text-gray-500 text-white dark:text-white h-12 text-base"
          />
        </div>
        </div>
        
        {!canContinue && (
          <p className="text-sm text-red-400 mt-4">
            {tSetup('required')}
          </p>
        )}
      </div>
    </div>
  )
}

/**
 * Step 3: Additional Brand Guidance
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
  const tSetup = useTranslations('brandSetup.contentSteps.guidelines')
  
  // Initialize with suggestions if available and data is empty
  React.useEffect(() => {
    if (suggestions?.additionalGuidance && !data.additionalGuidance) {
      onChange({ additionalGuidance: suggestions.additionalGuidance })
    }
  }, [suggestions, data.additionalGuidance, onChange])
  
  return (
    <div className="space-y-8 w-full">
      {/* Header with tooltip */}
      <div className="flex items-center gap-2 mb-4">
        <h3 className="text-lg font-semibold text-white flex items-center gap-2">
          {tSetup('fieldDescription')}
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Info className="h-4 w-4 text-gray-400 cursor-help" />
              </TooltipTrigger>
              <TooltipContent side="top" className="max-w-xs bg-white dark:bg-palette-dark-lighter border border-gray-300 dark:border-palette-cream/10">
                <p className="text-sm text-gray-700 dark:text-palette-cream">
                  {t('guidelines.additionalGuidance.tooltip')}
                </p>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </h3>
      </div>

      {suggestions?.additionalGuidance && suggestions.additionalGuidance.trim() !== '' && (
        <div className="flex items-center gap-2 text-sm text-gray-400 mb-2">
          <Sparkles className="w-4 h-4 text-blue-400" />
          <span>{tSetup('aiExtractedNote')}</span>
        </div>
      )}
      <div className="space-y-6">
        
        <div className="space-y-4">
          <Textarea
            id="additionalGuidance"
            value={data.additionalGuidance}
            onChange={(e) => onChange({ additionalGuidance: e.target.value })}
            placeholder={t('guidelines.additionalGuidance.placeholder')}
            className="!border-gray-600 dark:!border-gray-600 bg-gray-800/50 dark:bg-gray-800/50 focus:!border-purple-500 dark:focus:!border-purple-500 focus-visible:!border-purple-500 dark:focus-visible:!border-purple-500 focus:ring-2 focus-visible:ring-2 focus:ring-purple-500/20 dark:focus:ring-purple-500/20 dark:focus-visible:ring-purple-500/20 transition-all duration-200 placeholder:text-gray-500 dark:placeholder:text-gray-500 text-white dark:text-white min-h-[150px] resize-y text-base"
          />
        </div>
        
        <p className="text-sm text-gray-400">
          {tSetup('optional')}
        </p>
      </div>
    </div>
  )
}

/**
 * Step 5: Default Content Language
 */
export function LanguageStep({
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
  const tSetup = useTranslations('brandSetup.contentSteps.language')

  // Initialize with suggestions if available and data is empty
  React.useEffect(() => {
    if (suggestions?.language && !data.language) {
      onChange({ language: suggestions.language })
    }
  }, [suggestions, data.language, onChange])

  // Default to 'en' if no language is set
  const currentLanguage = data.language || 'en'

  return (
    <div className="space-y-8 w-full">
      {/* Header with tooltip */}
      <div className="flex items-center gap-2 mb-4">
        <div className="p-2 bg-gradient-to-br from-teal-900/30 to-teal-800/30 rounded-lg">
          <Globe className="h-5 w-5 text-teal-400" />
        </div>
        <h3 className="text-lg font-semibold text-white">
          {tSetup('fieldTitle')}
        </h3>
      </div>

      {suggestions?.language && (
        <div className="flex items-center gap-2 text-sm text-gray-400 mb-2">
          <Sparkles className="w-4 h-4 text-blue-400" />
          <span>{tSetup('aiExtractedNote')}</span>
        </div>
      )}

      <div className="space-y-6">
        <Select
          value={currentLanguage}
          onValueChange={(value) => onChange({ language: value })}
        >
          <SelectTrigger className="w-full !border-gray-600 dark:!border-gray-600 bg-gray-800/50 dark:bg-gray-800/50 focus:!border-teal-500 dark:focus:!border-teal-500 focus-visible:!border-teal-500 dark:focus-visible:!border-teal-500 focus:ring-2 focus-visible:ring-2 focus:ring-teal-500/20 dark:focus:ring-teal-500/20 dark:focus-visible:ring-teal-500/20 transition-all duration-200 text-white dark:text-white h-12 text-base">
            <SelectValue placeholder="Select a language" />
          </SelectTrigger>
          <SelectContent className="bg-gray-800 border-gray-700 max-h-[300px]">
            {SUPPORTED_LANGUAGES.map((lang) => (
              <SelectItem
                key={lang.code}
                value={lang.code}
                className="text-white hover:bg-gray-700 focus:bg-gray-700 cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <span>{lang.nativeName}</span>
                  <span className="text-gray-400">({lang.name})</span>
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  )
}
