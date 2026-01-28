"use client"

import React from 'react'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { useRouter, useParams } from 'next/navigation'
import Link from 'next/link'
import { toast } from 'sonner'
import { DatabaseService } from '@/services/database-service'
import { Campaign } from '@/types/database'
import { FORM_CONSTANTS } from '@/components/forms/shared/form-constants'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { PlatformSelector, useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { ArrowLeft, CalendarDays, Target, FileText, Megaphone, Layout, Type, Repeat } from 'lucide-react'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { MultiSelect } from '@/components/ui/multi-select'

// Reuse constants from create page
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

const CONTENT_LENGTH_OPTIONS = [
  'Very Short (1-2 sentences)',
  'Short (2-3 sentences)',
  'Medium (1-2 paragraphs)',
  'Long (3+ paragraphs)',
  'Mix'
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

export default function EditCampaignPage() {
  const params = useParams()
  const workspaceId = params.workspaceId as string
  const campaignId = params.campaignId as string
  const { user } = useAuth()
  const { refreshData, campaigns } = useWorkspace()
  const router = useRouter()

  const [loading, setLoading] = React.useState(true)
  const [isSubmitting, setIsSubmitting] = React.useState(false)
  const [campaign, setCampaign] = React.useState<Campaign | null>(null)

  // Form state
  const [formData, setFormData] = React.useState({
    name: '',
    startDate: '',
    endDate: '',
    targetAudience: '',
    ageRange: [] as string[],
    gender: '',
    location: [] as string[],
    incomeLevel: '',
    businessType: '',
    contentTheme: [] as string[],
    keyMessages: '',
    additionalGuidance: '',
    toneOfVoice: [] as string[],
    contentPurpose: [] as string[],
    postStructure: [] as string[],
    contentFormats: [] as string[],
    contentLength: '',
    postingFrequency: '',
    selectedPlatforms: [] as string[] // Account IDs
  })

  // Load campaign data
  React.useEffect(() => {
    const loadCampaign = async () => {
      if (!campaignId) return

      try {
        setLoading(true)
        const foundCampaign = campaigns.find(c => c.id === campaignId)
        
        if (!foundCampaign) {
          toast.error('Campaign not found')
          router.push(`/workspace/${workspaceId}/campaigns`)
          return
        }

        setCampaign(foundCampaign)

        // Populate form with campaign data
        const settings = foundCampaign.settings || {}

        // Helper to convert Firestore Timestamp/string/Date to YYYY-MM-DD string
        const toDateString = (date: unknown): string => {
          if (!date) return '';
          if (date instanceof Date) return date.toISOString().split('T')[0];
          if (typeof date === 'string') return new Date(date).toISOString().split('T')[0];
          // Firestore Timestamp has toDate() method
          if (typeof date === 'object' && 'toDate' in date && typeof (date as { toDate: () => Date }).toDate === 'function') {
            return (date as { toDate: () => Date }).toDate().toISOString().split('T')[0];
          }
          return '';
        };

        const startDate = toDateString(foundCampaign.startDate);
        const endDate = toDateString(foundCampaign.endDate);

        setFormData({
          name: foundCampaign.name || '',
          startDate,
          endDate,
          targetAudience: settings.targetAudience || '',
          ageRange: Array.isArray(settings.ageRange) ? settings.ageRange : [],
          gender: settings.gender || '',
          location: Array.isArray(settings.location) ? settings.location : [],
          incomeLevel: settings.incomeLevel || '',
          businessType: settings.businessType || '',
          contentTheme: Array.isArray(settings.contentTheme) 
            ? settings.contentTheme 
            : settings.contentTheme 
            ? settings.contentTheme.split(',').map(t => t.trim()).filter(t => t)
            : [],
          keyMessages: settings.keyMessages || '',
          additionalGuidance: settings.additionalGuidance || settings.doNotMention || '', // Fallback to doNotMention for backward compatibility
          toneOfVoice: Array.isArray(settings.toneOfVoice) ? settings.toneOfVoice : [],
          contentPurpose: Array.isArray(settings.contentPurpose) ? settings.contentPurpose : [],
          postStructure: Array.isArray(settings.postStructure) ? settings.postStructure : [],
          contentFormats: Array.isArray(settings.contentFormats) ? settings.contentFormats : [],
          contentLength: settings.contentLength || '',
          postingFrequency: settings.postingFrequency || '',
          selectedPlatforms: [] as string[], // Will be populated from platform accounts
        })
      } catch (error) {
        console.error('Error loading campaign:', error)
        toast.error('Failed to load campaign')
        router.push(`/workspace/${workspaceId}/campaigns`)
      } finally {
        setLoading(false)
      }
    }

    loadCampaign()
  }, [campaignId, campaigns, workspaceId, router])

  // Get available social accounts
  const { socialAccounts } = useSocialAccounts()

  // Populate selected platforms from campaign settings
  React.useEffect(() => {
    if (!campaign || !socialAccounts.length) return

    const campaignPlatforms = campaign.settings?.platforms || []
    const matchingAccounts = socialAccounts.filter(account => 
      campaignPlatforms.includes(account.platform)
    )
    setFormData(prev => ({
      ...prev,
      selectedPlatforms: matchingAccounts.map(acc => acc.id)
    }))
  }, [campaign, socialAccounts])

  const handleUpdateCampaign = async (e?: React.FormEvent) => {
    if (e) {
      e.preventDefault()
    }
    
    if (!user?.uid || !campaign) {
      toast.error('You must be logged in to update a campaign')
      return
    }

    if (!formData.name?.trim() || !formData.startDate || !formData.endDate || !formData.targetAudience?.trim()) {
      toast.error('Please fill in all required fields')
      return
    }

    setIsSubmitting(true)

    try {
      const startDate = new Date(formData.startDate)
      const endDate = new Date(formData.endDate)
      
      if (startDate >= endDate) {
        toast.error('End date must be after start date')
        setIsSubmitting(false)
        return
      }

      // Validate that dates are within 30 days from today (same as compose page schedule functionality)
      const today = new Date()
      today.setHours(0, 0, 0, 0)
      const maxDate = new Date()
      maxDate.setHours(0, 0, 0, 0)
      maxDate.setDate(maxDate.getDate() + 30)
      
      const startDateOnly = new Date(startDate)
      startDateOnly.setHours(0, 0, 0, 0)
      const endDateOnly = new Date(endDate)
      endDateOnly.setHours(0, 0, 0, 0)
      
      if (startDateOnly > maxDate || endDateOnly > maxDate) {
        toast.error('Campaign dates cannot be more than 30 days from today')
        setIsSubmitting(false)
        return
      }

      const settings: Record<string, unknown> = {}
      
      if (formData.targetAudience && formData.targetAudience.trim()) {
        settings.targetAudience = formData.targetAudience.trim()
      }
      
      if (formData.ageRange && formData.ageRange.length > 0) {
        settings.ageRange = formData.ageRange
      }
      if (formData.gender) {
        settings.gender = formData.gender
      }
      if (formData.location && formData.location.length > 0) {
        settings.location = formData.location
      }
      if (formData.incomeLevel) {
        settings.incomeLevel = formData.incomeLevel
      }
      if (formData.businessType) {
        settings.businessType = formData.businessType
      }
      
      if (formData.contentTheme && formData.contentTheme.length > 0) {
        settings.contentTheme = formData.contentTheme.join(', ')
      }
      
      if (formData.keyMessages && formData.keyMessages.trim()) {
        settings.keyMessages = formData.keyMessages.trim()
      }
      
      if (formData.additionalGuidance && formData.additionalGuidance.trim()) {
        settings.additionalGuidance = formData.additionalGuidance.trim()
      }
      
      if (formData.toneOfVoice && formData.toneOfVoice.length > 0) {
        settings.toneOfVoice = formData.toneOfVoice
      }
      
      if (formData.contentPurpose && formData.contentPurpose.length > 0) {
        settings.contentPurpose = formData.contentPurpose
      }
      
      if (formData.postStructure && formData.postStructure.length > 0) {
        settings.postStructure = formData.postStructure
      }
      
      if (formData.contentFormats && formData.contentFormats.length > 0) {
        settings.contentFormats = formData.contentFormats
      }
      
      if (formData.contentLength && formData.contentLength.trim()) {
        settings.contentLength = formData.contentLength.trim()
      }
      
      if (formData.postingFrequency && formData.postingFrequency.trim()) {
        settings.postingFrequency = formData.postingFrequency.trim()
      }

      const postFrequency = formData.postingFrequency 
        ? (formData.postingFrequency.toLowerCase().includes('daily') ? 'daily' :
           formData.postingFrequency.toLowerCase().includes('weekly') ? 'weekly' :
           formData.postingFrequency.toLowerCase().includes('bi-weekly') ? 'bi-weekly' :
           formData.postingFrequency.toLowerCase().includes('monthly') ? 'monthly' :
           'weekly') as Campaign['postFrequency']
        : campaign.postFrequency

      // Update campaign
      await DatabaseService.updateCampaign(campaignId, {
        name: formData.name,
        startDate,
        endDate,
        postFrequency,
        settings: settings as Campaign['settings']
      })
      
      // Convert selected account IDs to platform names
      const selectedAccounts = socialAccounts.filter(account => 
        formData.selectedPlatforms.includes(account.id)
      )
      const platforms = Array.from(new Set(selectedAccounts.map(account => account.platform))) as Array<'x' | 'linkedin' | 'facebook' | 'threads'>
      
      if (platforms.length > 0) {
        const updatedCampaign = await DatabaseService.getCampaign(campaignId)
        if (updatedCampaign) {
          await DatabaseService.updateCampaign(campaignId, {
            settings: {
              ...updatedCampaign.settings,
              platforms: platforms,
            },
          })
        }
      }

      toast.success('Campaign updated successfully!')
      
      await refreshData()
      
      router.push(`/workspace/${workspaceId}/campaigns/${campaignId}`)
      
    } catch (error) {
      console.error('Error updating campaign:', error)
      const errorMessage = error instanceof Error ? error.message : 'Failed to update campaign. Please try again.'
      toast.error(errorMessage)
    } finally {
      setIsSubmitting(false)
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center">
        <BrandedLoading message="Loading campaign..." />
      </div>
    )
  }

  if (!campaign) {
    return null
  }

  return (
    <div className="flex-1 overflow-auto p-6 bg-white dark:bg-background">
      <div className="max-w-7xl mx-auto space-y-8 pr-24">
        {/* Header */}
        <div className="mb-6">
          <Button
            variant="ghost"
            onClick={() => router.push(`/workspace/${workspaceId}/campaigns/${campaignId}`)}
            className="mb-4 text-palette-navy hover:bg-black/5"
          >
            <ArrowLeft className="w-4 h-4 mr-2" />
            Back to Campaign
          </Button>
          <h1 className="text-3xl font-bold text-palette-navy dark:text-palette-cream">Edit Campaign</h1>
          <p className="text-palette-navy/70 mt-2">
            Update your campaign details and settings.
          </p>
        </div>

        {/* Form - Reuse structure from create page */}
        <form className="space-y-8" onSubmit={handleUpdateCampaign}>
          {/* Campaign Details Section */}
          <div className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              <div className="space-y-2.5">
                <Label htmlFor="name" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                  <FileText className="h-4 w-4 text-blue-500" />
                  Campaign Name <span className="text-red-500">*</span>
                </Label>
                <Input
                  id="name"
                  placeholder="Enter campaign name"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  maxLength={FORM_CONSTANTS.MAX_LENGTHS.CAMPAIGN_NAME}
                  required
                  className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 placeholder:text-gray-400 transition-all shadow-sm"
                />
                <p className="text-xs text-gray-500">
                  {formData.name.length}/{FORM_CONSTANTS.MAX_LENGTHS.CAMPAIGN_NAME} characters
                </p>
              </div>

              <div className="space-y-2.5">
                <Label htmlFor="startDate" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                  <CalendarDays className="h-4 w-4 text-green-500" />
                  Start Date <span className="text-red-500">*</span>
                </Label>
                <Input
                  id="startDate"
                  type="date"
                  value={formData.startDate}
                  onChange={(e) => setFormData({ ...formData, startDate: e.target.value })}
                  className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-green-500 focus:ring-2 focus:ring-green-500/20 shadow-sm transition-all"
                  min={new Date().toISOString().split('T')[0]}
                  max={(() => {
                    const maxDate = new Date()
                    maxDate.setDate(maxDate.getDate() + 30)
                    return maxDate.toISOString().split('T')[0]
                  })()}
                  required
                />
              </div>

              <div className="space-y-2.5">
                <Label htmlFor="endDate" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                  <CalendarDays className="h-4 w-4 text-green-500" />
                  End Date <span className="text-red-500">*</span>
                </Label>
                <Input
                  id="endDate"
                  type="date"
                  value={formData.endDate}
                  onChange={(e) => setFormData({ ...formData, endDate: e.target.value })}
                  className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-green-500 focus:ring-2 focus:ring-green-500/20 shadow-sm transition-all"
                  min={formData.startDate || new Date().toISOString().split('T')[0]}
                  max={(() => {
                    const maxDate = new Date()
                    maxDate.setDate(maxDate.getDate() + 30)
                    return maxDate.toISOString().split('T')[0]
                  })()}
                  required
                />
              </div>

              <div className="space-y-2">
                <Label className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                  <Layout className="h-4 w-4 text-purple-500" />
                  Post Structure <span className="text-red-500">*</span>
                </Label>
                <MultiSelect
                  options={POST_STRUCTURE_OPTIONS}
                  value={formData.postStructure}
                  onChange={(selected) => {
                    setFormData({ ...formData, postStructure: selected })
                  }}
                  placeholder="Select post structures..."
                  className="w-full"
                />
              </div>

              <div className="space-y-2">
                <Label className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                  <Type className="h-4 w-4 text-blue-500" />
                  Content Length <span className="text-red-500">*</span>
                </Label>
                <Select
                  value={formData.contentLength}
                  onValueChange={(value) => setFormData({ ...formData, contentLength: value })}
                >
                  <SelectTrigger className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-green-500 focus:ring-2 focus:ring-green-500/20 shadow-sm transition-all hover:bg-white/60 hover:text-inherit">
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

              <div className="space-y-2">
                <Label className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                  <Repeat className="h-4 w-4 text-purple-500" />
                  Posting Frequency <span className="text-red-500">*</span>
                </Label>
                <Select
                  value={formData.postingFrequency}
                  onValueChange={(value) => setFormData({ ...formData, postingFrequency: value })}
                >
                  <SelectTrigger className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-green-500 focus:ring-2 focus:ring-green-500/20 shadow-sm transition-all hover:bg-white/60 hover:text-inherit">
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

              <div className="md:col-span-2 lg:col-span-3 space-y-2.5">
                <Label htmlFor="targetAudience" className="text-palette-navy flex items-center gap-2 text-sm font-semibold">
                  <Target className="h-4 w-4 text-green-500" />
                  Target Audience <span className="text-red-500">*</span>
                </Label>
                <Textarea
                  id="targetAudience"
                  placeholder="Describe your target audience - who you're speaking to"
                  value={formData.targetAudience}
                  onChange={(e) => setFormData({ ...formData, targetAudience: e.target.value })}
                  className="bg-white/60 border-gray-200/60 hover:border-gray-300/80 focus:border-green-500 focus:ring-2 focus:ring-green-500/20 min-h-[100px] placeholder:text-gray-400 transition-all resize-y shadow-sm"
                />
              </div>
            </div>
          </div>

          {/* Platform Selection Section */}
          <div className="space-y-5">
            <div>
              <Label className="text-palette-navy flex items-center gap-2 text-sm font-semibold mb-3">
                <Megaphone className="h-4 w-4 text-green-500" />
                Target Platforms <span className="text-red-500">*</span>
              </Label>
              {socialAccounts.length === 0 ? (
                <div className="p-4 bg-yellow-50 dark:bg-blue-900/30 border-2 border-yellow-200 dark:border-blue-700 rounded-lg shadow-sm">
                  <p className="text-sm text-yellow-800 dark:text-blue-300 font-medium">
                    No social media accounts connected.{' '}
                    <Link 
                      href={`/workspace/${workspaceId}/socials`}
                      className="text-palette-gold hover:underline font-semibold"
                    >
                      Please connect accounts in your workspace settings first.
                    </Link>
                  </p>
                </div>
              ) : (
                <PlatformSelector
                  selectedPlatforms={formData.selectedPlatforms}
                  onSelectedPlatformsChange={(accountIds) => setFormData({ ...formData, selectedPlatforms: accountIds })}
                  mode="detailed"
                  size="md"
                />
              )}
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex justify-end gap-4 pt-6 border-t border-gray-200">
            <Button
              type="button"
              variant="outline"
              onClick={() => router.push(`/workspace/${workspaceId}/campaigns/${campaignId}`)}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isSubmitting}
            >
              {isSubmitting ? 'Updating...' : 'Update Campaign'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}

