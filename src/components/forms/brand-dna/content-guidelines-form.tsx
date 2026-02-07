"use client"

import React from 'react'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { ChipInput } from '@/components/ui/chip-input'
import { Megaphone, Users, Target, BookOpen, Info, Globe, Layers, Hash, Smile } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { SUPPORTED_LANGUAGES } from '@/lib/languages'

export interface ContentGuidelinesFormData {
  mainGoals: string[]
  toneOfVoice: string[]
  additionalGuidance: string
  targetAudience: string[]
  language?: string
  optimizeByPlatform?: boolean
  includeHashtags?: string
  includeEmojis?: string
}

export interface ContentGuidelinesFormProps {
  data: ContentGuidelinesFormData
  onChange: (data: ContentGuidelinesFormData) => void
  showFullForm?: boolean // If false, show only basic fields (for campaign creation)
  showCampaignFields?: boolean // When true, hides Goals and Language (already in campaign step 1)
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

  const updateData = (updates: Partial<ContentGuidelinesFormData>) => {
    onChange({
      ...data,
      mainGoals: data.mainGoals || [],
      targetAudience: data.targetAudience || [],
      toneOfVoice: data.toneOfVoice || [],
      ...updates
    })
  }

  return (
    <div className="space-y-5">
      {/* Content Defaults Row - Hidden in campaign creation */}
      {!showCampaignFields && (
        <div className="grid grid-cols-2 gap-3">
          {/* Language */}
          <div className="bg-gray-100 dark:bg-palette-dark-lighter rounded-xl px-4 py-3 border-2 border-gray-200 dark:border-palette-cream/10 flex flex-col gap-2">
            <p className="text-xs font-medium text-palette-navy dark:text-palette-cream flex items-center gap-1.5">
              <Globe className="h-3.5 w-3.5 text-palette-orange shrink-0" />
              {t('language.title')}
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Info className="h-3 w-3 text-gray-400 dark:text-palette-cream/50 cursor-help shrink-0" />
                  </TooltipTrigger>
                  <TooltipContent side="top" className="max-w-[250px] bg-white dark:bg-palette-dark-lighter border border-gray-300 dark:border-palette-cream/10">
                    <p className="text-xs text-gray-700 dark:text-palette-cream">{t('language.tooltip')}</p>
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            </p>
            <Select
              value={data.language || 'en'}
              onValueChange={(value) => updateData({ language: value })}
            >
              <SelectTrigger className="w-full bg-white dark:bg-palette-dark border-2 border-gray-200 dark:border-palette-cream/10 hover:border-gray-300 dark:hover:border-palette-cream/20 focus:border-blue-500 dark:focus:border-palette-orange focus:ring-2 focus:ring-blue-500/20 dark:focus:ring-palette-orange/20 h-9 transition-all text-palette-navy dark:text-palette-cream text-sm">
                <SelectValue placeholder={t('language.placeholder')} />
              </SelectTrigger>
              <SelectContent className="bg-white dark:bg-palette-dark-lighter border-gray-300 dark:border-palette-cream/10 max-h-[300px]">
                {SUPPORTED_LANGUAGES.map((lang) => (
                  <SelectItem
                    key={lang.code}
                    value={lang.code}
                    className="text-palette-navy dark:text-palette-cream hover:bg-gray-100 dark:hover:bg-gray-700 focus:bg-gray-100 dark:focus:bg-gray-700 cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <span>{lang.nativeName}</span>
                      <span className="text-gray-400 dark:text-palette-cream/50">({lang.name})</span>
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Optimize Per Platform */}
          <div className="bg-gray-100 dark:bg-palette-dark-lighter rounded-xl px-4 py-3 border-2 border-gray-200 dark:border-palette-cream/10 flex flex-col gap-2">
            <p className="text-xs font-medium text-palette-navy dark:text-palette-cream flex items-center gap-1.5">
              <Layers className="h-3.5 w-3.5 text-palette-orange shrink-0" />
              {t('optimizeByPlatform.title')}
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Info className="h-3 w-3 text-gray-400 dark:text-palette-cream/50 cursor-help shrink-0" />
                  </TooltipTrigger>
                  <TooltipContent side="top" className="max-w-[250px] bg-white dark:bg-palette-dark-lighter border border-gray-300 dark:border-palette-cream/10">
                    <p className="text-xs text-gray-700 dark:text-palette-cream">{t('optimizeByPlatform.tooltip')}</p>
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            </p>
            <div className="flex items-center h-9">
              <Switch
                checked={data.optimizeByPlatform ?? false}
                onCheckedChange={(checked) => updateData({ optimizeByPlatform: checked })}
              />
            </div>
          </div>

          {/* Include Hashtags */}
          <div className="bg-gray-100 dark:bg-palette-dark-lighter rounded-xl px-4 py-3 border-2 border-gray-200 dark:border-palette-cream/10 flex flex-col gap-2">
            <p className="text-xs font-medium text-palette-navy dark:text-palette-cream flex items-center gap-1.5">
              <Hash className="h-3.5 w-3.5 text-palette-orange shrink-0" />
              {t('includeHashtags.title')}
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Info className="h-3 w-3 text-gray-400 dark:text-palette-cream/50 cursor-help shrink-0" />
                  </TooltipTrigger>
                  <TooltipContent side="top" className="max-w-[250px] bg-white dark:bg-palette-dark-lighter border border-gray-300 dark:border-palette-cream/10">
                    <p className="text-xs text-gray-700 dark:text-palette-cream">{t('includeHashtags.tooltip')}</p>
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            </p>
            <Select
              value={data.includeHashtags || 'sometimes'}
              onValueChange={(value) => updateData({ includeHashtags: value })}
            >
              <SelectTrigger className="w-full bg-white dark:bg-palette-dark border-2 border-gray-200 dark:border-palette-cream/10 hover:border-gray-300 dark:hover:border-palette-cream/20 focus:border-blue-500 dark:focus:border-palette-orange focus:ring-2 focus:ring-blue-500/20 dark:focus:ring-palette-orange/20 h-9 transition-all text-palette-navy dark:text-palette-cream text-sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="bg-white dark:bg-palette-dark-lighter border-gray-300 dark:border-palette-cream/10">
                <SelectItem value="always">{t('includeHashtags.always')}</SelectItem>
                <SelectItem value="sometimes">{t('includeHashtags.sometimes')}</SelectItem>
                <SelectItem value="never">{t('includeHashtags.never')}</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Include Emojis */}
          <div className="bg-gray-100 dark:bg-palette-dark-lighter rounded-xl px-4 py-3 border-2 border-gray-200 dark:border-palette-cream/10 flex flex-col gap-2">
            <p className="text-xs font-medium text-palette-navy dark:text-palette-cream flex items-center gap-1.5">
              <Smile className="h-3.5 w-3.5 text-palette-orange shrink-0" />
              {t('includeEmojis.title')}
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Info className="h-3 w-3 text-gray-400 dark:text-palette-cream/50 cursor-help shrink-0" />
                  </TooltipTrigger>
                  <TooltipContent side="top" className="max-w-[250px] bg-white dark:bg-palette-dark-lighter border border-gray-300 dark:border-palette-cream/10">
                    <p className="text-xs text-gray-700 dark:text-palette-cream">{t('includeEmojis.tooltip')}</p>
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            </p>
            <Select
              value={data.includeEmojis || 'sometimes'}
              onValueChange={(value) => updateData({ includeEmojis: value })}
            >
              <SelectTrigger className="w-full bg-white dark:bg-palette-dark border-2 border-gray-200 dark:border-palette-cream/10 hover:border-gray-300 dark:hover:border-palette-cream/20 focus:border-blue-500 dark:focus:border-palette-orange focus:ring-2 focus:ring-blue-500/20 dark:focus:ring-palette-orange/20 h-9 transition-all text-palette-navy dark:text-palette-cream text-sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="bg-white dark:bg-palette-dark-lighter border-gray-300 dark:border-palette-cream/10">
                <SelectItem value="always">{t('includeEmojis.always')}</SelectItem>
                <SelectItem value="sometimes">{t('includeEmojis.sometimes')}</SelectItem>
                <SelectItem value="never">{t('includeEmojis.never')}</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
      )}

      {/* Goals Section - Hidden in campaign creation (already in step 1) */}
      {!showCampaignFields && (
        <div className="space-y-2">
          <Label className="text-palette-navy dark:text-palette-cream flex items-center gap-2 text-sm font-semibold">
            <Target className="h-3.5 w-3.5 text-gray-600 dark:text-palette-cream/70" />
            {tGoals('title')} <span className="text-red-500">*</span>
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Info className="h-3.5 w-3.5 text-gray-400 dark:text-palette-cream/50 cursor-help" />
                </TooltipTrigger>
                <TooltipContent side="top" className="max-w-xs bg-white dark:bg-palette-dark-lighter border border-gray-300 dark:border-palette-cream/10">
                  <p className="text-sm text-gray-700 dark:text-palette-cream">
                    {tGoals('tooltip')}
                  </p>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </Label>
          <div className="bg-gray-100 dark:bg-palette-dark-lighter border-2 border-gray-200 dark:border-palette-cream/10 hover:border-gray-300 dark:hover:border-palette-cream/20 focus-within:border-blue-500 dark:focus-within:border-palette-orange focus-within:ring-2 focus-within:ring-blue-500/20 dark:focus-within:ring-palette-orange/20 transition-all rounded-md min-h-[80px]">
            <ChipInput
              value={safeData.mainGoals}
              onChange={(goals) => updateData({ mainGoals: goals })}
              placeholder={tGoals('placeholder')}
              className="border-0 shadow-none"
              size="sm"
            />
          </div>
        </div>
      )}

      {/* Tone & Voice Section */}
      <div className="space-y-2">
        <Label className="text-palette-navy dark:text-palette-cream flex items-center gap-2 text-sm font-semibold">
          <Megaphone className="h-3.5 w-3.5 text-gray-600 dark:text-palette-cream/70" />
          {t('toneAndVoice.title')} <span className="text-red-500">*</span>
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Info className="h-3.5 w-3.5 text-gray-400 dark:text-palette-cream/50 cursor-help" />
              </TooltipTrigger>
              <TooltipContent side="top" className="max-w-xs bg-white dark:bg-palette-dark-lighter border border-gray-300 dark:border-palette-cream/10">
                <p className="text-sm text-gray-700 dark:text-palette-cream">
                  {t('toneAndVoice.tooltip')}
                </p>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </Label>
        <div className="bg-gray-100 dark:bg-palette-dark-lighter border-2 border-gray-200 dark:border-palette-cream/10 hover:border-gray-300 dark:hover:border-palette-cream/20 focus-within:border-blue-500 dark:focus-within:border-palette-orange focus-within:ring-2 focus-within:ring-blue-500/20 dark:focus-within:ring-palette-orange/20 transition-all rounded-md min-h-[80px]">
          <ChipInput
            value={safeData.toneOfVoice}
            onChange={(tones) => updateData({ toneOfVoice: tones })}
            placeholder={t('toneAndVoice.placeholder')}
            className="border-0 shadow-none"
            size="sm"
          />
        </div>
      </div>

      {/* Target Audience Section */}
      <div className="space-y-2">
        <Label className="text-palette-navy dark:text-palette-cream flex items-center gap-2 text-sm font-semibold">
          <Users className="h-3.5 w-3.5 text-gray-600 dark:text-palette-cream/70" />
          {t('targetAudience.title')} <span className="text-red-500">*</span>
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Info className="h-3.5 w-3.5 text-gray-400 dark:text-palette-cream/50 cursor-help" />
              </TooltipTrigger>
              <TooltipContent side="top" className="max-w-xs bg-white dark:bg-palette-dark-lighter border border-gray-300 dark:border-palette-cream/10">
                <p className="text-sm text-gray-700 dark:text-palette-cream">
                  {t('targetAudience.tooltip')}
                </p>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </Label>
        <div className="bg-gray-100 dark:bg-palette-dark-lighter border-2 border-gray-200 dark:border-palette-cream/10 hover:border-gray-300 dark:hover:border-palette-cream/20 focus-within:border-blue-500 dark:focus-within:border-palette-orange focus-within:ring-2 focus-within:ring-blue-500/20 dark:focus-within:ring-palette-orange/20 transition-all rounded-md min-h-[80px]">
          <ChipInput
            value={safeData.targetAudience}
            onChange={(audiences) => updateData({ targetAudience: audiences })}
            placeholder={t('targetAudience.placeholder')}
            className="border-0 shadow-none"
            size="sm"
          />
        </div>
      </div>

      {/* Additional Brand Guidance Section */}
      <div className="space-y-2">
        <Label className="text-palette-navy dark:text-palette-cream flex items-center gap-2 text-sm font-semibold">
          <BookOpen className="h-3.5 w-3.5 text-gray-600 dark:text-palette-cream/70" />
          {t('guidelines.additionalGuidance.label')}
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Info className="h-3.5 w-3.5 text-gray-400 dark:text-palette-cream/50 cursor-help" />
              </TooltipTrigger>
              <TooltipContent side="top" className="max-w-xs bg-white dark:bg-palette-dark-lighter border border-gray-300 dark:border-palette-cream/10">
                <p className="text-sm text-gray-700 dark:text-palette-cream">
                  {t('guidelines.additionalGuidance.tooltip')}
                </p>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
          <span className="text-xs text-gray-400 dark:text-palette-cream/50 font-normal ml-1">
            ({t('guidelines.additionalGuidance.optional')})
          </span>
        </Label>
        <Textarea
          id="additionalGuidance"
          value={data.additionalGuidance}
          onChange={(e) => updateData({ additionalGuidance: e.target.value })}
          placeholder={t('guidelines.additionalGuidance.placeholder')}
          className="bg-gray-100 dark:bg-palette-dark-lighter border-2 border-gray-200 dark:border-palette-cream/10 hover:border-gray-300 dark:hover:border-palette-cream/20 focus:border-blue-500 dark:focus:border-palette-orange focus:ring-2 focus:ring-blue-500/20 dark:focus:ring-palette-orange/20 transition-all placeholder:text-gray-400 dark:placeholder:text-palette-cream/50 text-palette-navy dark:text-palette-cream min-h-[100px] resize-y"
        />
      </div>

    </div>
  )
}
