"use client"

import React from 'react'
import { Textarea } from '@/components/ui/textarea'
import { ChipInput } from '@/components/ui/chip-input'
import { Sparkles, Keyboard } from 'lucide-react'
import { useTranslations } from 'next-intl'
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

  // Initialize with suggestions if available and data is empty (only once)
  const initializedRef = React.useRef(false)
  React.useEffect(() => {
    if (!initializedRef.current && suggestions?.mainGoals && data.mainGoals.length === 0) {
      initializedRef.current = true
      onChange({ mainGoals: suggestions.mainGoals })
    }
  }, [suggestions, data.mainGoals.length, onChange])

  const handleMainGoalsChange = (goals: string[]) => {
    onChange({ mainGoals: goals })
  }

  const canContinue = data.mainGoals.length > 0

  return (
    <div className="space-y-4 w-full">
      {suggestions?.mainGoals && suggestions.mainGoals.length > 0 && (
        <div className="flex items-center gap-2 text-xs text-white/60">
          <Sparkles className="w-3.5 h-3.5 text-palette-orange/70" />
          <span>{tSetup('aiExtractedNote')}</span>
        </div>
      )}

      <ChipInput
        value={data.mainGoals}
        onChange={handleMainGoalsChange}
        placeholder={tSetup('placeholder')}
        className="!border-0 !bg-white/5 !min-h-[280px] !max-h-none !shadow-none rounded-xl"
      />

      <div className="flex items-center gap-2 text-xs text-white/60">
        <Keyboard className="w-3.5 h-3.5" />
        <span>{tSetup('hint')}</span>
      </div>

      {!canContinue && (
        <p className="text-xs text-red-400/80">
          {tSetup('required')}
        </p>
      )}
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

  // Initialize with suggestions if available and data is empty (only once)
  const initializedRef = React.useRef(false)
  React.useEffect(() => {
    if (!initializedRef.current && suggestions?.toneOfVoice && data.toneOfVoice.length === 0) {
      initializedRef.current = true
      onChange({ toneOfVoice: suggestions.toneOfVoice })
    }
  }, [suggestions, data.toneOfVoice.length, onChange])

  const handleToneOfVoiceChange = (tones: string[]) => {
    onChange({ toneOfVoice: tones })
  }

  const canContinue = data.toneOfVoice.length > 0

  return (
    <div className="space-y-4 w-full">
      {suggestions?.toneOfVoice && suggestions.toneOfVoice.length > 0 && (
        <div className="flex items-center gap-2 text-xs text-white/60">
          <Sparkles className="w-3.5 h-3.5 text-palette-orange/70" />
          <span>{tSetup('aiExtractedNote')}</span>
        </div>
      )}

      <ChipInput
        value={data.toneOfVoice}
        onChange={handleToneOfVoiceChange}
        placeholder={t('toneAndVoice.placeholder')}
        className="!border-0 !bg-white/5 !min-h-[280px] !max-h-none !shadow-none rounded-xl"
      />

      <div className="flex items-center gap-2 text-xs text-white/60">
        <Keyboard className="w-3.5 h-3.5" />
        <span>{tSetup('hint')}</span>
      </div>

      {!canContinue && (
        <p className="text-xs text-red-400/80">
          {tSetup('required')}
        </p>
      )}
    </div>
  )
}

/**
 * Step 3: Target Audience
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

  // Initialize with suggestions if available and data is empty (only once)
  const initializedRef = React.useRef(false)
  React.useEffect(() => {
    if (!initializedRef.current && suggestions?.targetAudience && data.targetAudience.length === 0) {
      initializedRef.current = true
      onChange({ targetAudience: suggestions.targetAudience })
    }
  }, [suggestions, data.targetAudience.length, onChange])

  const handleTargetAudienceChange = (audiences: string[]) => {
    onChange({ targetAudience: audiences })
  }

  const canContinue = data.targetAudience.length > 0

  return (
    <div className="space-y-4 w-full">
      {suggestions?.targetAudience && suggestions.targetAudience.length > 0 && (
        <div className="flex items-center gap-2 text-xs text-white/60">
          <Sparkles className="w-3.5 h-3.5 text-palette-orange/70" />
          <span>{tSetup('aiExtractedNote')}</span>
        </div>
      )}

      <ChipInput
        value={data.targetAudience}
        onChange={handleTargetAudienceChange}
        placeholder={tSetup('placeholder')}
        className="!border-0 !bg-white/5 !min-h-[280px] !max-h-none !shadow-none rounded-xl"
      />

      <div className="flex items-center gap-2 text-xs text-white/60">
        <Keyboard className="w-3.5 h-3.5" />
        <span>{tSetup('hint')}</span>
      </div>

      {!canContinue && (
        <p className="text-xs text-red-400/80">
          {tSetup('required')}
        </p>
      )}
    </div>
  )
}

/**
 * Step 4: Additional Brand Guidance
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
    <div className="space-y-4 w-full">
      {suggestions?.additionalGuidance && suggestions.additionalGuidance.trim() !== '' && (
        <div className="flex items-center gap-2 text-xs text-white/60">
          <Sparkles className="w-3.5 h-3.5 text-palette-orange/70" />
          <span>{tSetup('aiExtractedNote')}</span>
        </div>
      )}

      <Textarea
        id="additionalGuidance"
        value={data.additionalGuidance}
        onChange={(e) => onChange({ additionalGuidance: e.target.value })}
        placeholder={t('guidelines.additionalGuidance.placeholder')}
        className="!border-0 !bg-white/5 focus:ring-0 focus-visible:ring-0 placeholder:text-gray-500 text-white min-h-[280px] resize-y !text-xl md:!text-xl !shadow-none rounded-xl"
      />

      <p className="text-xs text-gray-500">
        {tSetup('optional')}
      </p>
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
    <div className="space-y-4 w-full">
      {suggestions?.language && (
        <div className="flex items-center gap-2 text-xs text-white/60">
          <Sparkles className="w-3.5 h-3.5 text-palette-orange/70" />
          <span>{tSetup('aiExtractedNote')}</span>
        </div>
      )}

      <Select
        value={currentLanguage}
        onValueChange={(value) => onChange({ language: value })}
      >
        <SelectTrigger className="w-full !border-0 !bg-white/5 focus:ring-0 focus-visible:ring-0 text-white h-12 text-base !shadow-none rounded-xl">
          <SelectValue placeholder="Select a language" />
        </SelectTrigger>
        <SelectContent className="bg-[#2a2a2a] border-palette-cream/10 max-h-[300px]">
          {SUPPORTED_LANGUAGES.map((lang) => (
            <SelectItem
              key={lang.code}
              value={lang.code}
              className="text-white hover:!text-white hover:bg-[#3a3a3a] focus:!text-white focus:bg-[#3a3a3a] cursor-pointer"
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
  )
}
