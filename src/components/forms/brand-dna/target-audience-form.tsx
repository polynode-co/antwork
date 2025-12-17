"use client"

import React from 'react'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import { Target, UserCircle, Megaphone, AlertCircle, Brain, X } from 'lucide-react'
import { MultiSelectChips } from './multi-select-chips'
import { PlatformLogoSelector } from './platform-logo-selector'
import { useTranslations } from 'next-intl'

// Constants
const AGE_RANGE_OPTIONS = [
  'All ages', '18-24', '25-34', '35-44', '45-54', '55-64', '65+'
]

const LOCATION_OPTIONS = [
  'Global', 'Urban', 'Suburban', 'Rural', 'North America', 'Europe', 'Asia', 'Latin America', 'Africa', 'Oceania'
]

const LIFESTYLE_OPTIONS = [
  'Career-driven', 'Family-focused', 'Eco-conscious', 'Health & Wellness', 'Tech-savvy', 
  'Creative', 'Entrepreneurial', 'Minimalist', 'Luxury-oriented', 'Budget-conscious'
]

const INTERESTS_OPTIONS = [
  'Fitness & Exercise', 'Reading', 'Travel', 'Cooking', 'Photography', 'Music', 
  'Gaming', 'Sports', 'Art & Design', 'Technology', 'Fashion', 'Food & Dining',
  'Movies & TV', 'Outdoor Activities', 'Yoga & Meditation', 'Writing', 
]

const BUYING_MOTIVATION_OPTIONS = [
  'Price', 'Quality', 'Status', 'Convenience', 'Innovation', 'Sustainability', 
  'Brand reputation', 'Customer service', 'Customization', 'Speed'
]

const DECISION_STYLE_OPTIONS = [
  'Research-oriented', 'Emotional', 'Spontaneous', 'Analytical', 'Intuitive', 
  'Risk-averse', 'Early adopter', 'Follower', 'Independent'
]

const PLATFORM_OPTIONS = [
  'Instagram', 'LinkedIn', 'TikTok', 'YouTube Shorts', 'Twitter/X', 'Facebook', 
  'Pinterest', 'Reddit', 'Threads'
]

const BRAND_PERCEPTION_OPTIONS = [
  'Innovative', 'Trustworthy', 'Premium', 'Accessible', 'Expert', 'Trendy', 
  'Reliable', 'Cutting-edge', 'Traditional', 'Modern', 'Eco-friendly', 'Luxury'
]

const MAX_CHIP_SELECTIONS = 5

export interface TargetAudienceFormData {
  targetAudience: string
  ageRange: string[]
  gender: string
  location: string[]
  incomeLevel: string
  businessType: string
  platforms: string[]
  painPoints: string
  goals: string
  influencers: string
  interests: string[]
  lifestyle: string[]
  buyingMotivations: string[]
  decisionStyles: string[]
  brandPerceptions: string[]
}

export interface TargetAudienceFormProps {
  data: TargetAudienceFormData
  onChange: (data: TargetAudienceFormData) => void
  showFullForm?: boolean // If false, show only basic fields (for campaign creation)
}

export function TargetAudienceForm({ data, onChange, showFullForm = true }: TargetAudienceFormProps) {
  const t = useTranslations('dashboard.brandDna.forms.targetAudience')
  
  // Input states for custom chip creation
  const [locationInput, setLocationInput] = React.useState('')
  const [interestsInput, setInterestsInput] = React.useState('')
  const [lifestyleInput, setLifestyleInput] = React.useState('')
  const [buyingMotivationsInput, setBuyingMotivationsInput] = React.useState('')
  const [decisionStyleInput, setDecisionStyleInput] = React.useState('')
  const [brandPerceptionInput, setBrandPerceptionInput] = React.useState('')

  const updateData = (updates: Partial<TargetAudienceFormData>) => {
    onChange({ ...data, ...updates })
  }

  // Chip handlers
  const handleAgeRangeChange = (selected: string[]) => {
    const wasAllSelected = data.ageRange.includes('All ages')
    const isAllSelected = selected.includes('All ages')
    
    if (isAllSelected && !wasAllSelected) {
      updateData({ ageRange: ['All ages'] })
    } else if (isAllSelected && wasAllSelected && selected.length > 1) {
      const withoutAll = selected.filter(v => v !== 'All ages')
      updateData({ ageRange: withoutAll.slice(0, MAX_CHIP_SELECTIONS) })
    } else if (isAllSelected && selected.length === 1) {
      updateData({ ageRange: ['All ages'] })
    } else {
      updateData({ ageRange: selected.slice(0, MAX_CHIP_SELECTIONS) })
    }
  }

  const handleLocationChange = (selected: string[]) => {
    const wasGlobalSelected = data.location.includes('Global')
    const isGlobalSelected = selected.includes('Global')
    
    if (isGlobalSelected && !wasGlobalSelected) {
      updateData({ location: ['Global'] })
    } else if (isGlobalSelected && wasGlobalSelected && selected.length > 1) {
      const withoutGlobal = selected.filter(v => v !== 'Global')
      updateData({ location: withoutGlobal.slice(0, MAX_CHIP_SELECTIONS) })
    } else if (isGlobalSelected && selected.length === 1) {
      updateData({ location: ['Global'] })
    } else {
      updateData({ location: selected.slice(0, MAX_CHIP_SELECTIONS) })
    }
  }

  const handleAddLocationChip = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && locationInput.trim()) {
      e.preventDefault()
      if (!data.location.includes(locationInput.trim()) && data.location.length < MAX_CHIP_SELECTIONS) {
        const newLocation = data.location.includes('Global')
          ? [locationInput.trim()]
          : [...data.location, locationInput.trim()]
        updateData({ location: newLocation })
        setLocationInput('')
      }
    }
  }


  const handleInterestsChange = (selected: string[]) => {
    updateData({ interests: selected.slice(0, MAX_CHIP_SELECTIONS) })
  }

  const handleLifestylesChange = (selected: string[]) => {
    updateData({ lifestyle: selected.slice(0, MAX_CHIP_SELECTIONS) })
  }

  const handleBuyingMotivationsChange = (selected: string[]) => {
    updateData({ buyingMotivations: selected.slice(0, MAX_CHIP_SELECTIONS) })
  }

  const handleDecisionStylesChange = (selected: string[]) => {
    updateData({ decisionStyles: selected.slice(0, MAX_CHIP_SELECTIONS) })
  }

  const handleBrandPerceptionsChange = (selected: string[]) => {
    updateData({ brandPerceptions: selected.slice(0, MAX_CHIP_SELECTIONS) })
  }

  const handlePlatformsChange = (selected: string[]) => {
    updateData({ platforms: selected })
  }

  const handleAddInterestsChip = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && interestsInput.trim()) {
      e.preventDefault()
      if (!data.interests.includes(interestsInput.trim()) && data.interests.length < MAX_CHIP_SELECTIONS) {
        updateData({ interests: [...data.interests, interestsInput.trim()] })
        setInterestsInput('')
      }
    }
  }

  const handleAddLifestyleChip = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && lifestyleInput.trim()) {
      e.preventDefault()
      if (!data.lifestyle.includes(lifestyleInput.trim()) && data.lifestyle.length < MAX_CHIP_SELECTIONS) {
        updateData({ lifestyle: [...data.lifestyle, lifestyleInput.trim()] })
        setLifestyleInput('')
      }
    }
  }

  const handleAddBuyingMotivationsChip = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && buyingMotivationsInput.trim()) {
      e.preventDefault()
      if (!data.buyingMotivations.includes(buyingMotivationsInput.trim()) && data.buyingMotivations.length < MAX_CHIP_SELECTIONS) {
        updateData({ buyingMotivations: [...data.buyingMotivations, buyingMotivationsInput.trim()] })
        setBuyingMotivationsInput('')
      }
    }
  }

  const handleAddDecisionStyleChip = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && decisionStyleInput.trim()) {
      e.preventDefault()
      if (!data.decisionStyles.includes(decisionStyleInput.trim()) && data.decisionStyles.length < MAX_CHIP_SELECTIONS) {
        updateData({ decisionStyles: [...data.decisionStyles, decisionStyleInput.trim()] })
        setDecisionStyleInput('')
      }
    }
  }

  const handleAddBrandPerceptionChip = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && brandPerceptionInput.trim()) {
      e.preventDefault()
      if (!data.brandPerceptions.includes(brandPerceptionInput.trim()) && data.brandPerceptions.length < MAX_CHIP_SELECTIONS) {
        updateData({ brandPerceptions: [...data.brandPerceptions, brandPerceptionInput.trim()] })
        setBrandPerceptionInput('')
      }
    }
  }

  return (
    <div className="space-y-6">
      {/* Target Audience Overview Section */}
      <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm">
        <div className="flex items-center gap-2 mb-4">
          <div className="p-2 bg-gradient-to-br from-blue-50 to-blue-100 rounded-lg">
            <Target className="h-5 w-5 text-blue-600" />
          </div>
          <h3 className="text-lg font-semibold text-palette-navy">{t('overview.title')}</h3>
        </div>
        <div className="space-y-3">
          <Label htmlFor="targetAudience" className="text-palette-navy text-sm font-semibold flex items-center gap-2">
            {t('overview.label')}
            <span className="text-red-500 font-semibold">*</span>
          </Label>
          <Textarea
            id="targetAudience"
            value={data.targetAudience}
            onChange={(e) => updateData({ targetAudience: e.target.value })}
            placeholder={t('overview.placeholder')}
            className="bg-white border-2 border-gray-200 hover:border-gray-300 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 min-h-[120px] placeholder:text-gray-400 transition-all resize-y"
          />
        </div>
      </div>
      
      {/* Demographics Section */}
      <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm">
        <div className="flex items-center gap-2 mb-6">
          <div className="p-2 bg-gradient-to-br from-purple-50 to-purple-100 rounded-lg">
            <UserCircle className="h-5 w-5 text-purple-600" />
          </div>
          <h3 className="text-lg font-semibold text-palette-navy">{t('demographics.title')}</h3>
        </div>
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            <div className="space-y-2.5">
              <Label htmlFor="gender" className="text-sm font-semibold text-gray-700">
                {t('demographics.gender.label')}
              </Label>
              <Select
                value={data.gender}
                onValueChange={(value) => updateData({ gender: value })}
              >
                <SelectTrigger className="bg-white border-2 border-gray-200 hover:border-gray-300 focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20 h-11 transition-all">
                  <SelectValue placeholder={t('demographics.gender.placeholder')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="male">{t('demographics.gender.male')}</SelectItem>
                  <SelectItem value="female">{t('demographics.gender.female')}</SelectItem>
                  <SelectItem value="both">{t('demographics.gender.both')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2.5">
              <Label htmlFor="incomeLevel" className="text-sm font-semibold text-gray-700">
                {t('demographics.incomeLevel.label')}
              </Label>
              <Select
                value={data.incomeLevel}
                onValueChange={(value) => updateData({ incomeLevel: value })}
              >
                <SelectTrigger className="bg-white border-2 border-gray-200 hover:border-gray-300 focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20 h-11 transition-all">
                  <SelectValue placeholder={t('demographics.incomeLevel.placeholder')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="under-25k">{t('demographics.incomeLevel.under25k')}</SelectItem>
                  <SelectItem value="25k-50k">{t('demographics.incomeLevel.25k50k')}</SelectItem>
                  <SelectItem value="50k-75k">{t('demographics.incomeLevel.50k75k')}</SelectItem>
                  <SelectItem value="75k-100k">{t('demographics.incomeLevel.75k100k')}</SelectItem>
                  <SelectItem value="100k-150k">{t('demographics.incomeLevel.100k150k')}</SelectItem>
                  <SelectItem value="150k-200k">{t('demographics.incomeLevel.150k200k')}</SelectItem>
                  <SelectItem value="200k-plus">{t('demographics.incomeLevel.200kPlus')}</SelectItem>
                  <SelectItem value="varies">{t('demographics.incomeLevel.varies')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2.5">
              <Label htmlFor="businessType" className="text-sm font-semibold text-gray-700">
                {t('demographics.businessType.label')}
              </Label>
              <Select
                value={data.businessType}
                onValueChange={(value) => updateData({ businessType: value })}
              >
                <SelectTrigger className="bg-white border-2 border-gray-200 hover:border-gray-300 focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20 h-11 transition-all">
                  <SelectValue placeholder={t('demographics.businessType.placeholder')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="b2c">{t('demographics.businessType.b2c')}</SelectItem>
                  <SelectItem value="b2b">{t('demographics.businessType.b2b')}</SelectItem>
                  <SelectItem value="b2b2c">{t('demographics.businessType.b2b2c')}</SelectItem>
                  <SelectItem value="both">{t('demographics.businessType.both')}</SelectItem>
                  <SelectItem value="neither">{t('demographics.businessType.neither')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          
          <div className="space-y-4 pt-4 border-t border-gray-100">
            <div className="space-y-3">
              <Label className="text-sm font-semibold text-gray-700 flex items-center justify-between">
                <span className="flex items-center gap-2">
                  {t('demographics.ageRange.label')}
                  <span className="text-red-500 font-semibold">*</span>
                </span>
                <Badge variant="outline" className="text-xs font-medium border-gray-300 bg-gray-50">
                  {data.ageRange.length} / {MAX_CHIP_SELECTIONS}
                </Badge>
              </Label>
              <MultiSelectChips
                options={AGE_RANGE_OPTIONS}
                selected={data.ageRange}
                onChange={handleAgeRangeChange}
                colorClass="bg-palette-navy"
                bypassLimitOptions={['All ages']}
              />
            </div>
            <div className="space-y-3">
              <Label className="text-sm font-semibold text-gray-700 flex items-center justify-between">
                <span className="flex items-center gap-2">
                  Location
                  <span className="text-red-500 font-semibold">*</span>
                </span>
                <Badge variant="outline" className="text-xs font-medium border-gray-300 bg-gray-50">
                  {data.location.length} / {MAX_CHIP_SELECTIONS}
                </Badge>
              </Label>
              <MultiSelectChips
                options={LOCATION_OPTIONS}
                selected={data.location}
                onChange={handleLocationChange}
                colorClass="bg-palette-navy"
                bypassLimitOptions={['Global']}
              />
              <Input
                value={locationInput}
                onChange={(e) => setLocationInput(e.target.value)}
                onKeyDown={handleAddLocationChip}
                placeholder="Type and press Enter to add custom location..."
                className="bg-white border-2 border-gray-200 hover:border-gray-300 focus:border-purple-500 focus:ring-2 focus:ring-purple-500/20 mt-2 h-10"
              />
            </div>
          </div>
        </div>
      </div>

      {showFullForm && (
        <>
          {/* Favorite Social/Media Platforms */}
          <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm">
            <div className="flex items-center gap-2 mb-4">
              <div className="p-2 bg-gradient-to-br from-pink-50 to-pink-100 rounded-lg">
                <Megaphone className="h-5 w-5 text-pink-600" />
              </div>
              <h3 className="text-lg font-semibold text-palette-navy">{t('digitalPresence.title')}</h3>
            </div>
            <div className="space-y-3">
              <Label className="text-sm font-semibold text-gray-700 flex items-center gap-2">
                {t('digitalPresence.label')}
                <span className="text-red-500 font-semibold">*</span>
              </Label>
              <PlatformLogoSelector
                options={PLATFORM_OPTIONS}
                selected={data.platforms}
                onChange={handlePlatformsChange}
              />
            </div>
          </div>

          {/* Pain Points & Goals */}
          <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm">
            <div className="flex items-center gap-2 mb-6">
              <div className="p-2 bg-gradient-to-br from-red-50 to-red-100 rounded-lg">
                <AlertCircle className="h-5 w-5 text-red-600" />
              </div>
              <h3 className="text-lg font-semibold text-palette-navy">{t('painPoints.title')}</h3>
            </div>
            <div className="space-y-6">
              <div className="space-y-3">
                <Label htmlFor="painPoints" className="text-sm font-semibold text-gray-700 flex items-center gap-2">
                  {t('painPoints.painPoints.label')}
                  <span className="text-red-500 font-semibold">*</span>
                </Label>
                <Textarea
                  id="painPoints"
                  value={data.painPoints}
                  onChange={(e) => updateData({ painPoints: e.target.value })}
                  placeholder={t('painPoints.painPoints.placeholder')}
                  className="bg-white border-2 border-gray-200 hover:border-gray-300 focus:border-red-500 focus:ring-2 focus:ring-red-500/20 min-h-[120px] placeholder:text-gray-400 transition-all resize-y"
                />
              </div>
              <div className="space-y-3">
                <Label htmlFor="goals" className="text-sm font-semibold text-gray-700 flex items-center gap-2">
                  {t('painPoints.goals.label')}
                  <span className="text-red-500 font-semibold">*</span>
                </Label>
                <Textarea
                  id="goals"
                  value={data.goals}
                  onChange={(e) => updateData({ goals: e.target.value })}
                  placeholder={t('painPoints.goals.placeholder')}
                  className="bg-white border-2 border-gray-200 hover:border-gray-300 focus:border-red-500 focus:ring-2 focus:ring-red-500/20 min-h-[120px] placeholder:text-gray-400 transition-all resize-y"
                />
              </div>
            </div>
            <div className="mt-6 pt-6 border-t border-gray-100">
              <Label htmlFor="influencers" className="text-sm font-semibold text-gray-700 flex items-center gap-2 mb-3">
                {t('painPoints.influencers.label')}
                <Badge variant="outline" className="text-xs bg-gray-50 text-gray-500 border-gray-200 font-normal">
                  {t('painPoints.influencers.optional')}
                </Badge>
              </Label>
              <Textarea
                id="influencers"
                value={data.influencers}
                onChange={(e) => updateData({ influencers: e.target.value })}
                placeholder={t('painPoints.influencers.placeholder')}
                className="bg-white border-2 border-gray-200 hover:border-gray-300 focus:border-red-500 focus:ring-2 focus:ring-red-500/20 min-h-[100px] placeholder:text-gray-400 transition-all resize-y"
              />
            </div>
          </div>

          {/* Psychographics */}
          <div className="bg-white border border-gray-200 rounded-xl p-6 shadow-sm">
            <div className="flex items-center gap-2 mb-6">
              <div className="p-2 bg-gradient-to-br from-indigo-50 to-indigo-100 rounded-lg">
                <Brain className="h-5 w-5 text-indigo-600" />
              </div>
              <h3 className="text-lg font-semibold text-palette-navy">{t('psychographics.title')}</h3>
            </div>
            <div className="grid grid-cols-1 gap-5">
              {/* Interests & Hobbies */}
              <div className="space-y-3 p-4 bg-gradient-to-br from-gray-50/50 to-white rounded-lg border-2 border-gray-100 hover:border-gray-200 transition-all">
                <Label className="text-sm font-semibold text-gray-700 flex items-center justify-between">
                  <span className="flex items-center gap-2">
                    {t('psychographics.interests.label')}
                    <span className="text-red-500 font-semibold">*</span>
                  </span>
                  <Badge variant="outline" className="text-xs font-medium border-gray-300 bg-gray-50">
                    {data.interests.length} / {MAX_CHIP_SELECTIONS}
                  </Badge>
                </Label>
                <div className="flex flex-wrap gap-2">
                  {INTERESTS_OPTIONS.slice(0, 10).map((item) => {
                    const isSelected = data.interests.includes(item)
                    return (
                      <Badge
                        key={item}
                        variant="outline"
                        className={`cursor-pointer transition-all duration-200 hover:scale-105 active:scale-95 border ${
                          isSelected 
                            ? 'bg-palette-navy text-white hover:brightness-110 border-transparent shadow-sm' 
                            : 'bg-white border-gray-300 text-palette-navy hover:border-gray-400 hover:bg-gray-50/80 hover:shadow-sm'
                        } px-2.5 py-1 text-xs font-medium`}
                        onClick={() => handleInterestsChange(isSelected ? data.interests.filter(i => i !== item) : [...data.interests, item])}
                      >
                        {item}
                        {isSelected && <X className="ml-1.5 h-3 w-3 inline-flex items-center" />}
                      </Badge>
                    )
                  })}
                  {data.interests.filter(i => !INTERESTS_OPTIONS.slice(0, 10).includes(i)).map((item) => (
                    <Badge
                      key={item}
                      variant="outline"
                      className="bg-palette-navy text-white hover:brightness-110 border-transparent shadow-sm cursor-pointer transition-all duration-200 hover:scale-105 active:scale-95 px-2.5 py-1 text-xs font-medium"
                      onClick={() => handleInterestsChange(data.interests.filter(i => i !== item))}
                    >
                      {item}
                      <X className="ml-1.5 h-3 w-3 inline-flex items-center" />
                    </Badge>
                  ))}
                </div>
                <Input
                  value={interestsInput}
                  onChange={(e) => setInterestsInput(e.target.value)}
                  onKeyDown={handleAddInterestsChip}
                  placeholder={t('psychographics.interests.placeholder')}
                  className="bg-white border-2 border-gray-200 hover:border-gray-300 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 placeholder:text-gray-400 text-xs transition-all h-8 mt-2"
                />
              </div>

              {/* Lifestyle */}
              <div className="space-y-3 p-4 bg-gradient-to-br from-gray-50/50 to-white rounded-lg border-2 border-gray-100 hover:border-gray-200 transition-all">
                <Label className="text-sm font-semibold text-gray-700 flex items-center justify-between">
                  <span className="flex items-center gap-2">
                    {t('psychographics.lifestyle.label')}
                    <span className="text-red-500 font-semibold">*</span>
                  </span>
                  <Badge variant="outline" className="text-xs font-medium border-gray-300 bg-gray-50">
                    {data.lifestyle.length} / {MAX_CHIP_SELECTIONS}
                  </Badge>
                </Label>
                <div className="flex flex-wrap gap-2">
                  {LIFESTYLE_OPTIONS.map((item) => {
                    const isSelected = data.lifestyle.includes(item)
                    return (
                      <Badge
                        key={item}
                        variant="outline"
                        className={`cursor-pointer transition-all duration-200 hover:scale-105 active:scale-95 border ${
                          isSelected 
                            ? 'bg-palette-navy text-white hover:brightness-110 border-transparent shadow-sm' 
                            : 'bg-white border-gray-300 text-palette-navy hover:border-gray-400 hover:bg-gray-50/80 hover:shadow-sm'
                        } px-2.5 py-1 text-xs font-medium`}
                        onClick={() => handleLifestylesChange(isSelected ? data.lifestyle.filter(i => i !== item) : [...data.lifestyle, item])}
                      >
                        {item}
                        {isSelected && <X className="ml-1.5 h-3 w-3 inline-flex items-center" />}
                      </Badge>
                    )
                  })}
                  {data.lifestyle.filter(i => !LIFESTYLE_OPTIONS.includes(i)).map((item) => (
                    <Badge
                      key={item}
                      variant="outline"
                      className="bg-palette-navy text-white hover:brightness-110 border-transparent shadow-sm cursor-pointer transition-all duration-200 hover:scale-105 active:scale-95 px-2.5 py-1 text-xs font-medium"
                      onClick={() => handleLifestylesChange(data.lifestyle.filter(i => i !== item))}
                    >
                      {item}
                      <X className="ml-1.5 h-3 w-3 inline-flex items-center" />
                    </Badge>
                  ))}
                </div>
                <Input
                  value={lifestyleInput}
                  onChange={(e) => setLifestyleInput(e.target.value)}
                  onKeyDown={handleAddLifestyleChip}
                  placeholder={t('psychographics.lifestyle.placeholder')}
                  className="bg-white border-2 border-gray-200 hover:border-gray-300 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 placeholder:text-gray-400 text-xs transition-all h-8 mt-2"
                />
              </div>

              {/* Buying Motivations */}
              <div className="space-y-3 p-4 bg-gradient-to-br from-gray-50/50 to-white rounded-lg border-2 border-gray-100 hover:border-gray-200 transition-all">
                <Label className="text-sm font-semibold text-gray-700 flex items-center justify-between">
                  <span className="flex items-center gap-2">
                    {t('psychographics.buyingMotivations.label')}
                    <span className="text-red-500 font-semibold">*</span>
                  </span>
                  <Badge variant="outline" className="text-xs font-medium border-gray-300 bg-gray-50">
                    {data.buyingMotivations.length} / {MAX_CHIP_SELECTIONS}
                  </Badge>
                </Label>
                <div className="flex flex-wrap gap-2">
                  {BUYING_MOTIVATION_OPTIONS.map((item) => {
                    const isSelected = data.buyingMotivations.includes(item)
                    return (
                      <Badge
                        key={item}
                        variant="outline"
                        className={`cursor-pointer transition-all duration-200 hover:scale-105 active:scale-95 border ${
                          isSelected 
                            ? 'bg-palette-navy text-white hover:brightness-110 border-transparent shadow-sm' 
                            : 'bg-white border-gray-300 text-palette-navy hover:border-gray-400 hover:bg-gray-50/80 hover:shadow-sm'
                        } px-2.5 py-1 text-xs font-medium`}
                        onClick={() => handleBuyingMotivationsChange(isSelected ? data.buyingMotivations.filter(i => i !== item) : [...data.buyingMotivations, item])}
                      >
                        {item}
                        {isSelected && <X className="ml-1.5 h-3 w-3 inline-flex items-center" />}
                      </Badge>
                    )
                  })}
                  {data.buyingMotivations.filter(i => !BUYING_MOTIVATION_OPTIONS.includes(i)).map((item) => (
                    <Badge
                      key={item}
                      variant="outline"
                      className="bg-palette-navy text-white hover:brightness-110 border-transparent shadow-sm cursor-pointer transition-all duration-200 hover:scale-105 active:scale-95 px-2.5 py-1 text-xs font-medium"
                      onClick={() => handleBuyingMotivationsChange(data.buyingMotivations.filter(i => i !== item))}
                    >
                      {item}
                      <X className="ml-1.5 h-3 w-3 inline-flex items-center" />
                    </Badge>
                  ))}
                </div>
                <Input
                  value={buyingMotivationsInput}
                  onChange={(e) => setBuyingMotivationsInput(e.target.value)}
                  onKeyDown={handleAddBuyingMotivationsChip}
                  placeholder={t('psychographics.buyingMotivations.placeholder')}
                  className="bg-white border-2 border-gray-200 hover:border-gray-300 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 placeholder:text-gray-400 text-xs transition-all h-8 mt-2"
                />
              </div>

              {/* Decision Style */}
              <div className="space-y-3 p-4 bg-gradient-to-br from-gray-50/50 to-white rounded-lg border-2 border-gray-100 hover:border-gray-200 transition-all">
                <Label className="text-sm font-semibold text-gray-700 flex items-center justify-between">
                  {t('psychographics.decisionStyle.label')}
                  <Badge variant="outline" className="text-xs font-medium border-gray-300 bg-gray-50">
                    {data.decisionStyles.length} / {MAX_CHIP_SELECTIONS}
                  </Badge>
                </Label>
                <div className="flex flex-wrap gap-2">
                  {DECISION_STYLE_OPTIONS.map((item) => {
                    const isSelected = data.decisionStyles.includes(item)
                    return (
                      <Badge
                        key={item}
                        variant="outline"
                        className={`cursor-pointer transition-all duration-200 hover:scale-105 active:scale-95 border ${
                          isSelected 
                            ? 'bg-palette-navy text-white hover:brightness-110 border-transparent shadow-sm' 
                            : 'bg-white border-gray-300 text-palette-navy hover:border-gray-400 hover:bg-gray-50/80 hover:shadow-sm'
                        } px-2.5 py-1 text-xs font-medium`}
                        onClick={() => handleDecisionStylesChange(isSelected ? data.decisionStyles.filter(i => i !== item) : [...data.decisionStyles, item])}
                      >
                        {item}
                        {isSelected && <X className="ml-1.5 h-3 w-3 inline-flex items-center" />}
                      </Badge>
                    )
                  })}
                  {data.decisionStyles.filter(i => !DECISION_STYLE_OPTIONS.includes(i)).map((item) => (
                    <Badge
                      key={item}
                      variant="outline"
                      className="bg-palette-navy text-white hover:brightness-110 border-transparent shadow-sm cursor-pointer transition-all duration-200 hover:scale-105 active:scale-95 px-2.5 py-1 text-xs font-medium"
                      onClick={() => handleDecisionStylesChange(data.decisionStyles.filter(i => i !== item))}
                    >
                      {item}
                      <X className="ml-1.5 h-3 w-3 inline-flex items-center" />
                    </Badge>
                  ))}
                </div>
                <Input
                  value={decisionStyleInput}
                  onChange={(e) => setDecisionStyleInput(e.target.value)}
                  onKeyDown={handleAddDecisionStyleChip}
                  placeholder={t('psychographics.decisionStyle.placeholder')}
                  className="bg-white border-2 border-gray-200 hover:border-gray-300 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 placeholder:text-gray-400 text-xs transition-all h-8 mt-2"
                />
              </div>

              {/* Brand Perception */}
              <div className="space-y-3 p-4 bg-gradient-to-br from-gray-50/50 to-white rounded-lg border-2 border-gray-100 hover:border-gray-200 transition-all">
                <Label className="text-sm font-semibold text-gray-700 flex items-center justify-between">
                  {t('psychographics.brandPerception.label')}
                  <Badge variant="outline" className="text-xs font-medium border-gray-300 bg-gray-50">
                    {data.brandPerceptions.length} / {MAX_CHIP_SELECTIONS}
                  </Badge>
                </Label>
                <div className="flex flex-wrap gap-2">
                  {BRAND_PERCEPTION_OPTIONS.slice(0, 10).map((item) => {
                    const isSelected = data.brandPerceptions.includes(item)
                    return (
                      <Badge
                        key={item}
                        variant="outline"
                        className={`cursor-pointer transition-all duration-200 hover:scale-105 active:scale-95 border ${
                          isSelected 
                            ? 'bg-palette-navy text-white hover:brightness-110 border-transparent shadow-sm' 
                            : 'bg-white border-gray-300 text-palette-navy hover:border-gray-400 hover:bg-gray-50/80 hover:shadow-sm'
                        } px-2.5 py-1 text-xs font-medium`}
                        onClick={() => handleBrandPerceptionsChange(isSelected ? data.brandPerceptions.filter(i => i !== item) : [...data.brandPerceptions, item])}
                      >
                        {item}
                        {isSelected && <X className="ml-1.5 h-3 w-3 inline-flex items-center" />}
                      </Badge>
                    )
                  })}
                  {data.brandPerceptions.filter(i => !BRAND_PERCEPTION_OPTIONS.slice(0, 10).includes(i)).map((item) => (
                    <Badge
                      key={item}
                      variant="outline"
                      className="bg-palette-navy text-white hover:brightness-110 border-transparent shadow-sm cursor-pointer transition-all duration-200 hover:scale-105 active:scale-95 px-2.5 py-1 text-xs font-medium"
                      onClick={() => handleBrandPerceptionsChange(data.brandPerceptions.filter(i => i !== item))}
                    >
                      {item}
                      <X className="ml-1.5 h-3 w-3 inline-flex items-center" />
                    </Badge>
                  ))}
                </div>
                <Input
                  value={brandPerceptionInput}
                  onChange={(e) => setBrandPerceptionInput(e.target.value)}
                  onKeyDown={handleAddBrandPerceptionChip}
                  placeholder={t('psychographics.brandPerception.placeholder')}
                  className="bg-white border-2 border-gray-200 hover:border-gray-300 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 placeholder:text-gray-400 text-xs transition-all h-8 mt-2"
                />
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  )
}

