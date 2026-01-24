"use client"

import React from 'react'
import { Textarea } from '@/components/ui/textarea'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { MultiSelectChips } from './multi-select-chips'
import { Megaphone, Users, Target, BookOpen, Info } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'

export interface ContentGuidelinesFormData {
  mainGoals: string[]
  toneOfVoice: string[]
  additionalGuidance: string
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
  const tGoals = useTranslations('dashboard.brandDna.forms.brandIdentity.goals')
  
  // Ensure arrays are always defined
  const safeData = {
    ...data,
    mainGoals: data.mainGoals || [],
    targetAudience: data.targetAudience || [],
    toneOfVoice: data.toneOfVoice || [],
    additionalGuidance: data.additionalGuidance || ''
  }
  
  // Build dynamic options from existing selections only (no predefined lists)
  const goalsOptions = React.useMemo(() => {
    return Array.from(new Set(safeData.mainGoals))
  }, [safeData.mainGoals])
  
  const toneOptions = React.useMemo(() => {
    return Array.from(new Set(safeData.toneOfVoice))
  }, [safeData.toneOfVoice])
  
  const targetAudienceOptions = React.useMemo(() => {
    return Array.from(new Set(safeData.targetAudience))
  }, [safeData.targetAudience])
  
  // Input states for custom chip creation
  const [goalsInput, setGoalsInput] = React.useState('')
  const [tonesInput, setTonesInput] = React.useState('')
  const [targetAudienceInput, setTargetAudienceInput] = React.useState('')

  const updateData = (updates: Partial<ContentGuidelinesFormData>) => {
    onChange({ 
      ...data, 
      mainGoals: data.mainGoals || [],
      targetAudience: data.targetAudience || [],
      toneOfVoice: data.toneOfVoice || [],
      ...updates 
    })
  }

  // Chip handlers - no limits
  const handleMainGoalsChange = (selected: string[]) => {
    updateData({ mainGoals: selected })
  }

  const handleToneOfVoiceChange = (selected: string[]) => {
    updateData({ toneOfVoice: selected })
  }

  const handleTargetAudienceChange = (selected: string[]) => {
    updateData({ targetAudience: selected })
  }

  const handleAddGoalChip = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && goalsInput.trim()) {
      e.preventDefault()
      if (!safeData.mainGoals.includes(goalsInput.trim())) {
        const updated = [...safeData.mainGoals, goalsInput.trim()]
        updateData({ mainGoals: updated })
        setGoalsInput('')
      }
    }
  }

  const handleAddToneChip = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && tonesInput.trim()) {
      e.preventDefault()
      if (!safeData.toneOfVoice.includes(tonesInput.trim())) {
        const updated = [...safeData.toneOfVoice, tonesInput.trim()]
        updateData({ toneOfVoice: updated })
        setTonesInput('')
      }
    }
  }

  const handleAddTargetAudienceChip = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && targetAudienceInput.trim()) {
      e.preventDefault()
      if (!safeData.targetAudience.includes(targetAudienceInput.trim())) {
        const updated = [...safeData.targetAudience, targetAudienceInput.trim()]
        updateData({ targetAudience: updated })
        setTargetAudienceInput('')
      }
    }
  }

  return (
    <div className="space-y-10">
      {/* Goals Section */}
      <div className="space-y-6">
        <div className="flex items-center gap-3 mb-2">
          <div className="p-2 bg-gradient-to-br from-orange-50 to-orange-100 dark:from-orange-900/30 dark:to-orange-800/30 rounded-lg">
            <Target className="h-5 w-5 text-orange-600 dark:text-orange-400" />
          </div>
          <div className="flex-1">
            <h3 className="text-xl font-semibold text-palette-navy dark:text-palette-cream flex items-center gap-2">
              {tGoals('title')}
              <span className="text-red-500 font-semibold">*</span>
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Info className="h-4 w-4 text-gray-400 dark:text-palette-cream/50 cursor-help" />
                  </TooltipTrigger>
                  <TooltipContent side="top" className="max-w-xs bg-white dark:bg-palette-dark-lighter border border-gray-300 dark:border-palette-cream/10">
                    <p className="text-sm text-gray-700 dark:text-palette-cream">
                      {tGoals('tooltip')}
                    </p>
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            </h3>
            <p className="text-sm text-gray-500 dark:text-palette-cream/70 mt-1">{tGoals('description')}</p>
          </div>
          <Badge variant="outline" className="text-sm font-medium border-gray-300 dark:border-border bg-gray-50 dark:bg-[#333333] text-gray-700 dark:text-palette-cream">
            {safeData.mainGoals.length}
          </Badge>
        </div>
        <div className="space-y-4">
          {goalsOptions.length > 0 ? (
            <MultiSelectChips
              options={goalsOptions}
              selected={safeData.mainGoals}
              onChange={handleMainGoalsChange}
              colorClass="bg-palette-navy"
            />
          ) : (
            <div className="text-center py-4 text-gray-400 dark:text-palette-cream/50 text-sm">
              {tGoals('noGoalsYet')}
            </div>
          )}
          <div className="pt-2 border-t border-gray-100 dark:border-border">
            <Input
              value={goalsInput}
              onChange={(e) => setGoalsInput(e.target.value)}
              onKeyDown={handleAddGoalChip}
              placeholder={tGoals('placeholder')}
              className="!border-gray-300 dark:!border-palette-cream/10 bg-white dark:bg-palette-dark-lighter focus:!border-gray-400 dark:focus:!border-palette-cream/20 focus-visible:!border-gray-400 dark:focus-visible:!border-palette-cream/20 focus:ring-2 focus-visible:ring-2 focus:ring-gray-200 dark:focus:ring-palette-orange/20 dark:focus-visible:ring-palette-orange/20 transition-all duration-200 placeholder:text-gray-400 dark:placeholder:text-palette-cream/50 text-palette-navy dark:text-palette-cream h-10"
            />
          </div>
        </div>
      </div>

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
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Info className="h-4 w-4 text-gray-400 dark:text-palette-cream/50 cursor-help" />
                  </TooltipTrigger>
                  <TooltipContent side="top" className="max-w-xs bg-white dark:bg-palette-dark-lighter border border-gray-300 dark:border-palette-cream/10">
                    <p className="text-sm text-gray-700 dark:text-palette-cream">
                      {t('toneAndVoice.tooltip')}
                    </p>
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            </h3>
            <p className="text-sm text-gray-500 dark:text-palette-cream/70 mt-1">{t('toneAndVoice.description')}</p>
          </div>
          <Badge variant="outline" className="text-sm font-medium border-gray-300 dark:border-border bg-gray-50 dark:bg-[#333333] text-gray-700 dark:text-palette-cream">
            {safeData.toneOfVoice.length}
          </Badge>
        </div>
        <div className="space-y-4">
          {toneOptions.length > 0 ? (
            <MultiSelectChips
              options={toneOptions}
              selected={safeData.toneOfVoice}
              onChange={handleToneOfVoiceChange}
              colorClass="bg-palette-navy"
            />
          ) : (
            <div className="text-center py-4 text-gray-400 dark:text-palette-cream/50 text-sm">
              No tone options yet. Add custom tones using the input field below.
            </div>
          )}
          <div className="pt-2 border-t border-gray-100 dark:border-border">
            <Input
              value={tonesInput}
              onChange={(e) => setTonesInput(e.target.value)}
              onKeyDown={handleAddToneChip}
              placeholder={t('toneAndVoice.placeholder')}
              className="!border-gray-300 dark:!border-palette-cream/10 bg-white dark:bg-palette-dark-lighter focus:!border-gray-400 dark:focus:!border-palette-cream/20 focus-visible:!border-gray-400 dark:focus-visible:!border-palette-cream/20 focus:ring-2 focus-visible:ring-2 focus:ring-gray-200 dark:focus:ring-palette-orange/20 dark:focus-visible:ring-palette-orange/20 transition-all duration-200 placeholder:text-gray-400 dark:placeholder:text-palette-cream/50 text-palette-navy dark:text-palette-cream h-10"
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
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Info className="h-4 w-4 text-gray-400 dark:text-palette-cream/50 cursor-help" />
                  </TooltipTrigger>
                  <TooltipContent side="top" className="max-w-xs bg-white dark:bg-palette-dark-lighter border border-gray-300 dark:border-palette-cream/10">
                    <p className="text-sm text-gray-700 dark:text-palette-cream">
                      {t('targetAudience.tooltip')}
                    </p>
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            </h3>
            <p className="text-sm text-gray-500 dark:text-palette-cream/70 mt-1">Define who your content is for</p>
          </div>
          <Badge variant="outline" className="text-sm font-medium border-gray-300 dark:border-border bg-gray-50 dark:bg-[#333333] text-gray-700 dark:text-palette-cream">
            {safeData.targetAudience.length}
          </Badge>
        </div>
        <div className="space-y-4">
          {targetAudienceOptions.length > 0 ? (
            <MultiSelectChips
              options={targetAudienceOptions}
              selected={safeData.targetAudience}
              onChange={handleTargetAudienceChange}
              colorClass="bg-palette-navy"
            />
          ) : (
            <div className="text-center py-4 text-gray-400 dark:text-palette-cream/50 text-sm">
              No target audience options yet. Add custom audiences using the input field below.
            </div>
          )}
          <div className="pt-2 border-t border-gray-100 dark:border-border">
            <Input
              value={targetAudienceInput}
              onChange={(e) => setTargetAudienceInput(e.target.value)}
              onKeyDown={handleAddTargetAudienceChip}
              placeholder="Add custom target audience and press Enter"
              className="!border-gray-300 dark:!border-palette-cream/10 bg-white dark:bg-palette-dark-lighter focus:!border-gray-400 dark:focus:!border-palette-cream/20 focus-visible:!border-gray-400 dark:focus-visible:!border-palette-cream/20 focus:ring-2 focus-visible:ring-2 focus:ring-gray-200 dark:focus:ring-palette-orange/20 dark:focus-visible:ring-palette-orange/20 transition-all duration-200 placeholder:text-gray-400 dark:placeholder:text-palette-cream/50 text-palette-navy dark:text-palette-cream h-10"
            />
          </div>
        </div>
      </div>



      {/* Additional Brand Guidance Section */}
      <div className="space-y-6">
        <div className="flex items-center gap-3 mb-2">
          <div className="p-2 bg-gradient-to-br from-purple-50 to-purple-100 dark:from-purple-900/30 dark:to-purple-800/30 rounded-lg">
            <BookOpen className="h-5 w-5 text-purple-600 dark:text-purple-400" />
          </div>
          <div className="flex-1">
            <h3 className="text-xl font-semibold text-palette-navy dark:text-palette-cream flex items-center gap-2">
              {t('guidelines.additionalGuidance.label')}
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Info className="h-4 w-4 text-gray-400 dark:text-palette-cream/50 cursor-help" />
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
          <Badge variant="outline" className="text-xs bg-gray-50 dark:bg-[#333333] text-gray-500 dark:text-palette-cream/70 border-gray-200 dark:border-border font-normal">
            {t('guidelines.additionalGuidance.optional')}
          </Badge>
        </div>
        <div className="space-y-3">
          <Textarea
            id="additionalGuidance"
            value={data.additionalGuidance}
            onChange={(e) => updateData({ additionalGuidance: e.target.value })}
            placeholder={t('guidelines.additionalGuidance.placeholder')}
            className="!border-gray-300 dark:!border-palette-cream/10 bg-white dark:bg-palette-dark-lighter focus:!border-gray-400 dark:focus:!border-palette-cream/20 focus-visible:!border-gray-400 dark:focus-visible:!border-palette-cream/20 focus:ring-2 focus-visible:ring-2 focus:ring-gray-200 dark:focus:ring-palette-orange/20 dark:focus-visible:ring-palette-orange/20 transition-all duration-200 placeholder:text-gray-400 dark:placeholder:text-palette-cream/50 text-palette-navy dark:text-palette-cream min-h-[120px] resize-y"
          />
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

