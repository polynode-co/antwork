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
  'Pinterest', 'Reddit', 'Discord', 'Threads'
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
      {/* Text-based first question: Target Audience */}
      <div className="space-y-2.5">
        <Label htmlFor="targetAudience" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
          <Target className="h-4 w-4 text-black" />
          Target Audience
        </Label>
        <Textarea
          id="targetAudience"
          value={data.targetAudience}
          onChange={(e) => updateData({ targetAudience: e.target.value })}
          placeholder="Describe your target audience - who you're speaking to"
          className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-gray-400 focus:ring-2 focus:ring-gray-400/20 min-h-[100px] placeholder:text-gray-400 transition-all resize-y shadow-sm"
        />
      </div>
      
      {/* Demographics Section */}
      <div className="space-y-4">
        <h4 className="text-sm font-semibold text-gray-700 flex items-center gap-2">
          <UserCircle className="h-4 w-4 text-black" />
          Demographics
        </h4>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <div className="space-y-2">
            <Label htmlFor="gender" className="text-xs text-gray-600 font-medium">
              Gender (if relevant)
            </Label>
            <Select
              value={data.gender}
              onValueChange={(value) => updateData({ gender: value })}
            >
              <SelectTrigger className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-gray-400 focus:ring-2 focus:ring-gray-400/20 shadow-sm transition-all">
                <SelectValue placeholder="Select gender" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="male">Male</SelectItem>
                <SelectItem value="female">Female</SelectItem>
                <SelectItem value="both">Both</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="incomeLevel" className="text-xs text-gray-600 font-medium">
              Income Level
            </Label>
            <Select
              value={data.incomeLevel}
              onValueChange={(value) => updateData({ incomeLevel: value })}
            >
              <SelectTrigger className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-gray-400 focus:ring-2 focus:ring-gray-400/20 shadow-sm transition-all">
                <SelectValue placeholder="Select income level" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="under-25k">Under $25,000</SelectItem>
                <SelectItem value="25k-50k">$25,000 - $50,000</SelectItem>
                <SelectItem value="50k-75k">$50,000 - $75,000</SelectItem>
                <SelectItem value="75k-100k">$75,000 - $100,000</SelectItem>
                <SelectItem value="100k-150k">$100,000 - $150,000</SelectItem>
                <SelectItem value="150k-200k">$150,000 - $200,000</SelectItem>
                <SelectItem value="200k-plus">$200,000+</SelectItem>
                <SelectItem value="varies">Varies</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="businessType" className="text-xs text-gray-600 font-medium">
              Business Type
            </Label>
            <Select
              value={data.businessType}
              onValueChange={(value) => updateData({ businessType: value })}
            >
              <SelectTrigger className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-gray-400 focus:ring-2 focus:ring-gray-400/20 shadow-sm transition-all">
                <SelectValue placeholder="Select business type" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="b2c">B2C (Business to Consumer)</SelectItem>
                <SelectItem value="b2b">B2B (Business to Business)</SelectItem>
                <SelectItem value="b2b2c">B2B2C (Business to Business to Consumer)</SelectItem>
                <SelectItem value="both">Both B2C & B2B</SelectItem>
                <SelectItem value="neither">Neither / N/A</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2.5 md:col-span-2 lg:col-span-3">
            <div className="space-y-4">
              <div className="space-y-2.5">
                <Label className="text-xs text-gray-600 font-medium">
                  Age Range <span className="text-gray-500 font-normal">{data.ageRange.length} / {MAX_CHIP_SELECTIONS}</span>
                </Label>
                <MultiSelectChips
                  options={AGE_RANGE_OPTIONS}
                  selected={data.ageRange}
                  onChange={handleAgeRangeChange}
                  colorClass="bg-palette-navy"
                  bypassLimitOptions={['All ages']}
                />
              </div>
              <div className="space-y-2.5">
                <Label className="text-xs text-gray-600 font-medium">
                  Location <span className="text-gray-500 font-normal">{data.location.length} / {MAX_CHIP_SELECTIONS}</span>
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
                  className="bg-transparent border-0 hover:border-0 focus:border-0 focus:ring-0 placeholder:text-gray-400 text-sm transition-all shadow-none"
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {showFullForm && (
        <>
          {/* Favorite Social/Media Platforms */}
          <div className="space-y-2.5">
            <Label className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
              <Megaphone className="h-4 w-4 text-black" />
              Where Do They Usually Hang Out?
            </Label>
            <PlatformLogoSelector
              options={PLATFORM_OPTIONS}
              selected={data.platforms}
              onChange={handlePlatformsChange}
            />
          </div>

          {/* Pain Points & Goals */}
          <div className="space-y-4">
            <h4 className="text-sm font-semibold text-gray-700 flex items-center gap-2">
              <AlertCircle className="h-4 w-4 text-black" />
              Pain Points & Goals
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="painPoints" className="text-xs text-gray-600 font-medium">
                  Main Problems They Want Solved
                </Label>
                <Textarea
                  id="painPoints"
                  value={data.painPoints}
                  onChange={(e) => updateData({ painPoints: e.target.value })}
                  placeholder="What problems do they face? What challenges do they have?"
                  className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-gray-400 focus:ring-2 focus:ring-gray-400/20 min-h-[80px] placeholder:text-gray-400 text-sm transition-all resize-y shadow-sm"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="goals" className="text-xs text-gray-600 font-medium">
                  Key Desires, Needs, or Aspirations
                </Label>
                <Textarea
                  id="goals"
                  value={data.goals}
                  onChange={(e) => updateData({ goals: e.target.value })}
                  placeholder="What are their goals, aspirations, and what do they want to achieve?"
                  className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-gray-400 focus:ring-2 focus:ring-gray-400/20 min-h-[80px] placeholder:text-gray-400 text-sm transition-all resize-y shadow-sm"
                />
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="influencers" className="text-xs text-gray-600 font-medium flex items-center gap-2">
              Influencers or Communities They Follow
              <Badge variant="outline" className="text-xs bg-white/50 text-gray-500 border-gray-200/50 font-normal">
                Optional
              </Badge>
            </Label>
            <Textarea
              id="influencers"
              value={data.influencers}
              onChange={(e) => updateData({ influencers: e.target.value })}
              placeholder="e.g., industry leaders, niche communities, specific influencers"
              className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-green-500 focus:ring-2 focus:ring-green-500/20 min-h-[80px] placeholder:text-gray-400 text-sm transition-all resize-y shadow-sm"
            />
          </div>

          {/* Psychographics */}
          <div className="space-y-4">
            <h4 className="text-sm font-semibold text-gray-700 flex items-center gap-2">
              <Brain className="h-4 w-4 text-black" />
              Psychographics
            </h4>
            <div className="grid grid-cols-5 gap-2">
              {/* Interests & Hobbies */}
              <div className="space-y-1.5 bg-white/60 rounded-lg p-2.5 border border-gray-200 shadow-sm">
                <Label className="text-xs text-gray-600 font-medium block">
                  Interests & Hobbies <span className="text-gray-500 font-normal">{data.interests.length} / {MAX_CHIP_SELECTIONS}</span>
                </Label>
                <div className="flex flex-wrap gap-1.5">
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
                        } px-2 py-0.5 text-xs font-medium`}
                        onClick={() => handleInterestsChange(isSelected ? data.interests.filter(i => i !== item) : [...data.interests, item])}
                      >
                        {item}
                        {isSelected && <X className="ml-1 h-3 w-3 inline-flex items-center" />}
                      </Badge>
                    )
                  })}
                  {data.interests.filter(i => !INTERESTS_OPTIONS.slice(0, 10).includes(i)).map((item) => (
                    <Badge
                      key={item}
                      variant="outline"
                      className="bg-palette-navy text-white hover:brightness-110 border-transparent shadow-sm cursor-pointer transition-all duration-200 hover:scale-105 active:scale-95 px-2 py-0.5 text-xs font-medium"
                      onClick={() => handleInterestsChange(data.interests.filter(i => i !== item))}
                    >
                      {item}
                      <X className="ml-1 h-3 w-3 inline-flex items-center" />
                    </Badge>
                  ))}
                </div>
                <Input
                  value={interestsInput}
                  onChange={(e) => setInterestsInput(e.target.value)}
                  onKeyDown={handleAddInterestsChip}
                  placeholder="Type and press Enter..."
                  className="bg-transparent border-0 hover:border-0 focus:border-0 focus:ring-0 placeholder:text-gray-400 text-xs transition-all shadow-none h-6"
                />
              </div>

              {/* Lifestyle */}
              <div className="space-y-1.5 bg-white/60 rounded-lg p-2.5 border border-gray-200 shadow-sm">
                <Label className="text-xs text-gray-600 font-medium block">
                  Lifestyle <span className="text-gray-500 font-normal">{data.lifestyle.length} / {MAX_CHIP_SELECTIONS}</span>
                </Label>
                <div className="flex flex-wrap gap-1.5">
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
                        } px-2 py-0.5 text-xs font-medium`}
                        onClick={() => handleLifestylesChange(isSelected ? data.lifestyle.filter(i => i !== item) : [...data.lifestyle, item])}
                      >
                        {item}
                        {isSelected && <X className="ml-1 h-3 w-3 inline-flex items-center" />}
                      </Badge>
                    )
                  })}
                  {data.lifestyle.filter(i => !LIFESTYLE_OPTIONS.includes(i)).map((item) => (
                    <Badge
                      key={item}
                      variant="outline"
                      className="bg-palette-navy text-white hover:brightness-110 border-transparent shadow-sm cursor-pointer transition-all duration-200 hover:scale-105 active:scale-95 px-2 py-0.5 text-xs font-medium"
                      onClick={() => handleLifestylesChange(data.lifestyle.filter(i => i !== item))}
                    >
                      {item}
                      <X className="ml-1 h-3 w-3 inline-flex items-center" />
                    </Badge>
                  ))}
                </div>
                <Input
                  value={lifestyleInput}
                  onChange={(e) => setLifestyleInput(e.target.value)}
                  onKeyDown={handleAddLifestyleChip}
                  placeholder="Type and press Enter..."
                  className="bg-transparent border-0 hover:border-0 focus:border-0 focus:ring-0 placeholder:text-gray-400 text-xs transition-all shadow-none h-6"
                />
              </div>

              {/* Buying Motivations */}
              <div className="space-y-1.5 bg-white/60 rounded-lg p-2.5 border border-gray-200 shadow-sm">
                <Label className="text-xs text-gray-600 font-medium block">
                  Buying Motivations <span className="text-gray-500 font-normal">{data.buyingMotivations.length} / {MAX_CHIP_SELECTIONS}</span>
                </Label>
                <div className="flex flex-wrap gap-1.5">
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
                        } px-2 py-0.5 text-xs font-medium`}
                        onClick={() => handleBuyingMotivationsChange(isSelected ? data.buyingMotivations.filter(i => i !== item) : [...data.buyingMotivations, item])}
                      >
                        {item}
                        {isSelected && <X className="ml-1 h-3 w-3 inline-flex items-center" />}
                      </Badge>
                    )
                  })}
                  {data.buyingMotivations.filter(i => !BUYING_MOTIVATION_OPTIONS.includes(i)).map((item) => (
                    <Badge
                      key={item}
                      variant="outline"
                      className="bg-palette-navy text-white hover:brightness-110 border-transparent shadow-sm cursor-pointer transition-all duration-200 hover:scale-105 active:scale-95 px-2 py-0.5 text-xs font-medium"
                      onClick={() => handleBuyingMotivationsChange(data.buyingMotivations.filter(i => i !== item))}
                    >
                      {item}
                      <X className="ml-1 h-3 w-3 inline-flex items-center" />
                    </Badge>
                  ))}
                </div>
                <Input
                  value={buyingMotivationsInput}
                  onChange={(e) => setBuyingMotivationsInput(e.target.value)}
                  onKeyDown={handleAddBuyingMotivationsChip}
                  placeholder="Type and press Enter..."
                  className="bg-transparent border-0 hover:border-0 focus:border-0 focus:ring-0 placeholder:text-gray-400 text-xs transition-all shadow-none h-6"
                />
              </div>

              {/* Decision Style */}
              <div className="space-y-1.5 bg-white/60 rounded-lg p-2.5 border border-gray-200 shadow-sm">
                <Label className="text-xs text-gray-600 font-medium block">
                  Decision Style <span className="text-gray-500 font-normal">{data.decisionStyles.length} / {MAX_CHIP_SELECTIONS}</span>
                </Label>
                <div className="flex flex-wrap gap-1.5">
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
                        } px-2 py-0.5 text-xs font-medium`}
                        onClick={() => handleDecisionStylesChange(isSelected ? data.decisionStyles.filter(i => i !== item) : [...data.decisionStyles, item])}
                      >
                        {item}
                        {isSelected && <X className="ml-1 h-3 w-3 inline-flex items-center" />}
                      </Badge>
                    )
                  })}
                  {data.decisionStyles.filter(i => !DECISION_STYLE_OPTIONS.includes(i)).map((item) => (
                    <Badge
                      key={item}
                      variant="outline"
                      className="bg-palette-navy text-white hover:brightness-110 border-transparent shadow-sm cursor-pointer transition-all duration-200 hover:scale-105 active:scale-95 px-2 py-0.5 text-xs font-medium"
                      onClick={() => handleDecisionStylesChange(data.decisionStyles.filter(i => i !== item))}
                    >
                      {item}
                      <X className="ml-1 h-3 w-3 inline-flex items-center" />
                    </Badge>
                  ))}
                </div>
                <Input
                  value={decisionStyleInput}
                  onChange={(e) => setDecisionStyleInput(e.target.value)}
                  onKeyDown={handleAddDecisionStyleChip}
                  placeholder="Type and press Enter..."
                  className="bg-transparent border-0 hover:border-0 focus:border-0 focus:ring-0 placeholder:text-gray-400 text-xs transition-all shadow-none h-6"
                />
              </div>

              {/* Brand Perception */}
              <div className="space-y-1.5 bg-white/60 rounded-lg p-2.5 border border-gray-200 shadow-sm">
                <Label className="text-xs text-gray-600 font-medium block">
                  Brand Perception <span className="text-gray-500 font-normal">{data.brandPerceptions.length} / {MAX_CHIP_SELECTIONS}</span>
                </Label>
                <div className="flex flex-wrap gap-1.5">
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
                        } px-2 py-0.5 text-xs font-medium`}
                        onClick={() => handleBrandPerceptionsChange(isSelected ? data.brandPerceptions.filter(i => i !== item) : [...data.brandPerceptions, item])}
                      >
                        {item}
                        {isSelected && <X className="ml-1 h-3 w-3 inline-flex items-center" />}
                      </Badge>
                    )
                  })}
                  {data.brandPerceptions.filter(i => !BRAND_PERCEPTION_OPTIONS.slice(0, 10).includes(i)).map((item) => (
                    <Badge
                      key={item}
                      variant="outline"
                      className="bg-palette-navy text-white hover:brightness-110 border-transparent shadow-sm cursor-pointer transition-all duration-200 hover:scale-105 active:scale-95 px-2 py-0.5 text-xs font-medium"
                      onClick={() => handleBrandPerceptionsChange(data.brandPerceptions.filter(i => i !== item))}
                    >
                      {item}
                      <X className="ml-1 h-3 w-3 inline-flex items-center" />
                    </Badge>
                  ))}
                </div>
                <Input
                  value={brandPerceptionInput}
                  onChange={(e) => setBrandPerceptionInput(e.target.value)}
                  onKeyDown={handleAddBrandPerceptionChip}
                  placeholder="Type and press Enter..."
                  className="bg-transparent border-0 hover:border-0 focus:border-0 focus:ring-0 placeholder:text-gray-400 text-xs transition-all shadow-none h-6"
                />
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  )
}

