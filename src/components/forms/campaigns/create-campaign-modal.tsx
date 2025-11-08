"use client"

import React from 'react'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { DatabaseService } from '@/services/database-service'
import { Campaign, BrandDNA } from '@/types/database'
import { FORM_CONSTANTS } from '@/components/forms/shared/form-constants'
import { collection, query, where, getDocs } from 'firebase/firestore'
import { db } from '@/lib/firebase'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog"
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { PlatformSelector, useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { AlertCircle, Sparkles, Repeat } from 'lucide-react'
import Link from 'next/link'
import { CorporateButton } from '@/components/ui/corporate-button'
import { CampaignGenerationOverlay } from '@/components/ui/campaign-generation-overlay'

interface CreateCampaignModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  workspaceId: string
  campaign?: Campaign
  onSuccess?: () => void
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function CreateCampaignModal({ open, onOpenChange, workspaceId, campaign: _campaign, onSuccess: _onSuccess }: CreateCampaignModalProps) {
  const { user } = useAuth()
  const { refreshData, setCurrentCampaign } = useWorkspace()
  const router = useRouter()

  // Brand profile state
  const [hasBrandProfile, setHasBrandProfile] = React.useState<boolean | null>(null)
  const [isProfileComplete, setIsProfileComplete] = React.useState<boolean>(false)
  const [profileCompletion, setProfileCompletion] = React.useState<number>(0)

  // Form state
  const [formData, setFormData] = React.useState({
    name: '',
    description: '',
    startDate: '',
    endDate: '',
    postFrequency: '',
    targetAudience: '',
    contentTheme: '',
    generateWithAI: true,
    selectedPlatforms: [] as string[] // Account IDs
  })
  const [isSubmitting, setIsSubmitting] = React.useState(false)
  const [genOpen, setGenOpen] = React.useState(false)
  const [genTotal, setGenTotal] = React.useState(0)
  const [genCount, setGenCount] = React.useState(0)
  const genIntervalRef = React.useRef<number | null>(null)

  // Calculate profile completion
  const calculateCompletion = (brandDna: BrandDNA): number => {
    // Helper to check if targetAudience has meaningful data
    const hasTargetAudienceData = (): boolean => {
      if (!brandDna.targetAudience) return false
      const fields = brandDna.targetAudience
      return !!(
        (fields.ageRange && fields.ageRange.length > 0) ||
        fields.gender ||
        (fields.location && fields.location.length > 0) ||
        fields.incomeLevel ||
        fields.businessType ||
        (fields.interests && fields.interests.length > 0) ||
        (fields.lifestyle && fields.lifestyle.length > 0) ||
        fields.painPoints ||
        fields.goals ||
        fields.influencers ||
        (fields.buyingMotivations && fields.buyingMotivations.length > 0) ||
        (fields.decisionStyle && fields.decisionStyle.length > 0) ||
        (fields.favoritePlatforms && fields.favoritePlatforms.length > 0) ||
        (fields.brandPerception && fields.brandPerception.length > 0)
      )
    }

    const brandIdentity = brandDna.brandIdentity || {}
    const contentGuidelines = brandDna.contentGuidelines || {}
    
    const valuesField = Array.isArray(brandIdentity.values) 
      ? brandIdentity.values.join(', ') 
      : (brandIdentity.values || '')

    const requiredFields = [
      { field: brandIdentity.brandName, weight: 2 },
      { field: brandIdentity.industry, weight: 1 },
      { field: brandIdentity.mission, weight: 2 },
      { field: valuesField, weight: 1 },
      { field: hasTargetAudienceData() ? 'filled' : '', weight: 2 },
      { field: Array.isArray(contentGuidelines.toneOfVoice) ? (contentGuidelines.toneOfVoice.length > 0 ? contentGuidelines.toneOfVoice.join(', ') : '') : '', weight: 1 },
      { field: contentGuidelines.keyMessages, weight: 1 },
      { field: contentGuidelines.contentThemes, weight: 1 },
    ]

    const totalWeight = requiredFields.reduce((sum, item) => sum + item.weight, 0)
    const filledWeight = requiredFields.reduce((sum, item) => {
      return sum + (item.field && String(item.field).trim() ? item.weight : 0)
    }, 0)

    return Math.round((filledWeight / totalWeight) * 100)
  }

  // Check for brand DNA
  React.useEffect(() => {
    const checkBrandDna = async () => {
      if (!workspaceId) return
      
      try {
        const q = query(
          collection(db, 'brand_dna'),
          where('workspaceId', '==', workspaceId)
        )
        const snapshot = await getDocs(q)
        
        if (!snapshot.empty) {
          const brandDna = snapshot.docs[0].data() as BrandDNA
          const completion = calculateCompletion(brandDna)
          const complete = completion === 100
          
          setHasBrandProfile(true)
          setIsProfileComplete(complete)
          setProfileCompletion(completion)
          
          if (!complete) {
            setFormData(prev => ({ ...prev, generateWithAI: false }))
          }
        } else {
          setHasBrandProfile(false)
          setIsProfileComplete(false)
          setProfileCompletion(0)
          setFormData(prev => ({ ...prev, generateWithAI: false }))
        }
      } catch (error) {
        console.error('Error checking brand DNA:', error)
        setHasBrandProfile(false)
        setIsProfileComplete(false)
        setProfileCompletion(0)
      }
    }
    
    if (open) {
      checkBrandDna()
    }
  }, [workspaceId, open])

  // Get available social accounts
  const { socialAccounts } = useSocialAccounts()

  // Calculate estimated post count
  const calculateEstimatedPosts = React.useCallback(() => {
    if (!formData.startDate || !formData.endDate || !formData.postFrequency) {
      return 0
    }

    try {
      const start = new Date(formData.startDate)
      const end = new Date(formData.endDate)
      if (start >= end) return 0

      const totalDays = Math.floor((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24))
      
      const frequencyDays: Record<string, number> = {
        'every-2-days': 2,
        'every-3-days': 3,
        'every-4-days': 4,
        'twice-weekly': 3.5,
        'daily': 1,
        'weekly': 7,
        'bi-weekly': 14,
        'monthly': 30,
        'custom': 7
      }

      const interval = frequencyDays[formData.postFrequency] || 7
      return Math.floor(totalDays / interval) + 1
    } catch {
      return 0
    }
  }, [formData.startDate, formData.endDate, formData.postFrequency])

  const estimatedPosts = calculateEstimatedPosts()

  // Reset form when modal closes
  React.useEffect(() => {
    if (!open) {
      setFormData({
        name: '',
        description: '',
        startDate: '',
        endDate: '',
        postFrequency: '',
        targetAudience: '',
        contentTheme: '',
        generateWithAI: true,
        selectedPlatforms: []
      })
      setIsSubmitting(false)
      if (genIntervalRef.current) {
        window.clearInterval(genIntervalRef.current)
        genIntervalRef.current = null
      }
      setGenOpen(false)
    }
  }, [open])

  // Cleanup interval on unmount
  React.useEffect(() => {
    return () => {
      if (genIntervalRef.current) {
        window.clearInterval(genIntervalRef.current)
      }
    }
  }, [])

  const handleCreateCampaign = async (e: React.FormEvent) => {
    e.preventDefault()
    
    if (!user?.uid) {
      toast.error('You must be logged in to create a campaign')
      return
    }

    if (!formData.name || !formData.startDate || !formData.endDate || !formData.postFrequency) {
      toast.error('Please fill in all required fields')
      return
    }

    if (formData.generateWithAI) {
      if (!isProfileComplete) {
        toast.error(`Brand DNA must be 100% complete to use AI generation. Current completion: ${profileCompletion}%`)
        return
      }
      
      if (formData.selectedPlatforms.length === 0) {
        toast.error('Please select at least one social media account')
        return
      }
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

      const settings: Record<string, unknown> = {}
      
      if (formData.targetAudience && formData.targetAudience.trim()) {
        settings.targetAudience = formData.targetAudience.trim()
      }
      
      if (formData.contentTheme && formData.contentTheme.trim()) {
        settings.contentTheme = formData.contentTheme.trim()
      }

      const campaignId = await DatabaseService.createCampaign(user.uid, {
        name: formData.name,
        description: formData.description || undefined,
        workspaceId,
        startDate,
        endDate,
        postFrequency: formData.postFrequency as Campaign['postFrequency'],
        settings: settings as Campaign['settings']
      })
      
      if (formData.generateWithAI) {
        try {
          // Convert selected account IDs to platform names
          const selectedAccounts = socialAccounts.filter(account => 
            formData.selectedPlatforms.includes(account.id)
          )
          const platforms = Array.from(new Set(selectedAccounts.map(account => account.platform))) as Array<'x' | 'linkedin' | 'facebook' | 'threads'>
          
          if (platforms.length === 0) {
            toast.error('No valid platforms selected')
            setIsSubmitting(false)
            return
          }

          setGenOpen(true)
          setGenTotal(estimatedPosts)
          setGenCount(0)
          
          if (genIntervalRef.current) window.clearInterval(genIntervalRef.current)
          
          const pollInterval = 1500
          genIntervalRef.current = window.setInterval(async () => {
            try {
              const postsQuery = query(
                collection(db, 'posts'),
                where('campaignId', '==', campaignId),
                where('workspaceId', '==', workspaceId)
              )
              const snapshot = await getDocs(postsQuery)
              const currentCount = snapshot.size
              setGenCount(currentCount)
              
              if (currentCount >= estimatedPosts) {
                if (genIntervalRef.current) window.clearInterval(genIntervalRef.current)
              }
            } catch (pollError) {
              console.error('Error polling post count:', pollError)
            }
          }, pollInterval)

          const response = await fetch(`/api/campaigns/${campaignId}/generate-posts`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              userId: user.uid,
              workspaceId,
              platforms: platforms,
            }),
          })

          if (!response.ok) {
            const errorData = await response.json()
            throw new Error(errorData.error || 'Failed to generate posts')
          }

          const data = await response.json()
          
          if (genIntervalRef.current) window.clearInterval(genIntervalRef.current)
          
          try {
            const postsQuery = query(
              collection(db, 'posts'),
              where('campaignId', '==', campaignId),
              where('workspaceId', '==', workspaceId)
            )
            const snapshot = await getDocs(postsQuery)
            setGenTotal(data.totalScheduled || estimatedPosts)
            setGenCount(snapshot.size)
          } catch {
            setGenTotal(data.totalScheduled || estimatedPosts)
            setGenCount(data.totalGenerated || estimatedPosts)
          }
          
          setTimeout(() => setGenOpen(false), 800)
          toast.success(`Campaign successfully created!`)
          
          await refreshData()
          onOpenChange(false)
          
          router.push(`/workspace/${workspaceId}/campaigns/${campaignId}/review`)
          return
        } catch (aiError) {
          console.error('Error generating AI posts:', aiError)
          if (genIntervalRef.current) window.clearInterval(genIntervalRef.current)
          setGenOpen(false)
          toast.warning(`Campaign created, but AI generation failed: ${aiError instanceof Error ? aiError.message : 'Unknown error'}`)
        }
      } else {
        toast.success('Campaign created successfully!')
      }
      
      await refreshData()
      
      const newCampaign = await DatabaseService.getCampaign(campaignId)
      if (newCampaign) {
        setCurrentCampaign(newCampaign)
      }
      
      onOpenChange(false)
      
    } catch (error) {
      console.error('Error creating campaign:', error)
      toast.error('Failed to create campaign. Please try again.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto bg-white">
          <DialogHeader>
            <DialogTitle className="text-2xl font-bold text-palette-navy">Create New Campaign</DialogTitle>
            <DialogDescription>
              Create a new campaign to organize your social media posts.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateCampaign} className="mt-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <Label htmlFor="name" className="text-palette-navy">
                  Campaign Name <span className="text-red-500">*</span>
                </Label>
                <Input
                  id="name"
                  placeholder="Enter campaign name"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  maxLength={FORM_CONSTANTS.MAX_LENGTHS.CAMPAIGN_NAME}
                  required
                  className="mt-1.5 bg-gray-50 border-gray-300 placeholder:text-gray-400"
                />
                <p className="text-xs text-gray-500 mt-1">
                  {formData.name.length}/{FORM_CONSTANTS.MAX_LENGTHS.CAMPAIGN_NAME} characters
                </p>
              </div>

              <div>
                <Label htmlFor="postFrequency" className="text-palette-navy">
                  Post Frequency <span className="text-red-500">*</span>
                </Label>
                <Select
                  value={formData.postFrequency}
                  onValueChange={(value) => setFormData({ ...formData, postFrequency: value })}
                  required
                >
                  <SelectTrigger className="mt-1.5 bg-gradient-to-br from-white to-gray-50 border-2 border-gray-300 hover:border-palette-navy/40 transition-all h-11 shadow-sm">
                    <SelectValue placeholder="Select frequency" className="text-gray-700 font-medium" />
                  </SelectTrigger>
                  <SelectContent className="border-gray-300 shadow-lg">
                    {FORM_CONSTANTS.POSTING_FREQUENCIES.map((freq) => (
                      <SelectItem key={freq.value} value={freq.value} className="cursor-pointer py-2.5">
                        <div className="flex items-center gap-2">
                          <Repeat className="h-3.5 w-3.5 text-palette-navy/60" />
                          <span className="font-medium">{freq.label}</span>
                        </div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label htmlFor="startDate" className="text-palette-navy">
                  Start Date <span className="text-red-500">*</span>
                </Label>
                <Input
                  id="startDate"
                  type="date"
                  value={formData.startDate}
                  onChange={(e) => setFormData({ ...formData, startDate: e.target.value })}
                  required
                  className="mt-1.5 bg-gray-50 border-gray-300 placeholder:text-gray-400 text-gray-400"
                />
              </div>

              <div>
                <Label htmlFor="endDate" className="text-palette-navy">
                  End Date <span className="text-red-500">*</span>
                </Label>
                <Input
                  id="endDate"
                  type="date"
                  value={formData.endDate}
                  onChange={(e) => setFormData({ ...formData, endDate: e.target.value })}
                  required
                  className="mt-1.5 bg-gray-50 border-gray-300 placeholder:text-gray-400 text-gray-400"
                />
              </div>

              <div>
                <Label htmlFor="targetAudience" className="text-palette-navy">Target Audience</Label>
                <Input
                  id="targetAudience"
                  placeholder="e.g., Tech professionals"
                  value={formData.targetAudience}
                  onChange={(e) => setFormData({ ...formData, targetAudience: e.target.value })}
                  maxLength={100}
                  className="mt-1.5 bg-gray-50 border-gray-300 placeholder:text-gray-400"
                />
                <p className="text-xs text-gray-500 mt-1">
                  {formData.targetAudience.length}/100 characters
                </p>
              </div>

              <div>
                <Label htmlFor="contentTheme" className="text-palette-navy">Content Theme</Label>
                <Input
                  id="contentTheme"
                  placeholder="e.g., Industry insights"
                  value={formData.contentTheme}
                  onChange={(e) => setFormData({ ...formData, contentTheme: e.target.value })}
                  maxLength={100}
                  className="mt-1.5 bg-gray-50 border-gray-300 placeholder:text-gray-400"
                />
                <p className="text-xs text-gray-500 mt-1">
                  {formData.contentTheme.length}/100 characters
                </p>
              </div>

              <div className="md:col-span-2">
                <Label htmlFor="description" className="text-palette-navy">Description</Label>
                <Textarea
                  id="description"
                  placeholder="Describe your campaign goals"
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  maxLength={FORM_CONSTANTS.MAX_LENGTHS.DESCRIPTION}
                  rows={2}
                  className="mt-1.5 bg-gray-50 border-gray-300 placeholder:text-gray-400"
                />
              </div>

              {/* Platform Selection */}
              <div className="md:col-span-2 border-t border-gray-200 pt-4">
                <div>
                  <Label className="text-palette-navy mb-3 block font-semibold">
                    Select Platforms <span className="text-red-500">*</span>
                  </Label>
                  {socialAccounts.length === 0 ? (
                    <div className="p-4 bg-yellow-50 border-2 border-yellow-200 rounded-lg">
                      <p className="text-sm text-yellow-800 font-medium">
                        No social media accounts connected. Please connect accounts in your workspace settings first.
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

              {/* AI Generation Options */}
              {formData.generateWithAI && (
                <>
                  {estimatedPosts > 0 && (
                    <div className="md:col-span-2 mt-4">
                      <div className="p-4 bg-gradient-to-r from-palette-gold/15 to-palette-blue/10 border-2 border-palette-gold/30 rounded-xl shadow-sm">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-3">
                            <div className="p-3 bg-gradient-to-br from-palette-gold/30 to-palette-blue/20 rounded-lg">
                              <Sparkles className="h-6 w-6 text-palette-navy" />
                            </div>
                            <div>
                              <p className="text-sm font-semibold text-gray-700">AI-Generated Posts</p>
                              <p className="text-3xl font-bold text-palette-navy">{estimatedPosts}</p>
                            </div>
                          </div>
                          <div className="text-right">
                            <p className="text-xs text-gray-600 font-medium">
                              {formData.startDate && formData.endDate && 
                                `${Math.ceil((new Date(formData.endDate).getTime() - new Date(formData.startDate).getTime()) / (1000 * 60 * 60 * 24))} days`
                              }
                            </p>
                            <p className="text-xs text-gray-600">
                              {FORM_CONSTANTS.POSTING_FREQUENCIES.find(f => f.value === formData.postFrequency)?.label || 'Custom'} frequency
                            </p>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="mt-6 flex flex-col gap-4">
              {/* AI Generation Toggle */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center space-x-2">
                  <Switch
                    id="generateWithAI"
                    checked={formData.generateWithAI}
                    onCheckedChange={(checked) => setFormData({ ...formData, generateWithAI: checked })}
                    disabled={!isProfileComplete}
                    className="data-[state=checked]:!bg-palette-navy data-[state=unchecked]:!bg-gray-300 [&_[data-slot=switch-thumb]]:!bg-white disabled:opacity-50 disabled:cursor-not-allowed"
                  />
                  <Label 
                    htmlFor="generateWithAI" 
                    className={`text-base font-semibold ${isProfileComplete ? 'text-palette-navy cursor-pointer' : 'text-gray-400 cursor-not-allowed'}`}
                  >
                    Generate Posts with AI
                  </Label>
                </div>
                
                {!isProfileComplete && (
                  <div className="flex items-start gap-2 p-3 bg-amber-50 border border-amber-200 rounded-lg">
                    <AlertCircle className="w-4 h-4 text-amber-600 mt-0.5 flex-shrink-0" />
                    <div className="text-sm">
                      <p className="text-amber-800 font-medium">
                        {hasBrandProfile === false 
                          ? 'Brand DNA required' 
                          : `Brand DNA incomplete (${profileCompletion}%)`}
                      </p>
                      <p className="text-amber-700 mt-0.5">
                        {hasBrandProfile === false ? (
                          <>
                            Create a Brand DNA to use AI generation.{' '}
                            <Link 
                              href={`/workspace/${workspaceId}/brand-dna`}
                              className="underline font-semibold hover:text-amber-900"
                              onClick={() => onOpenChange(false)}
                            >
                              Set up now →
                            </Link>
                          </>
                        ) : (
                          <>
                            Complete your Brand DNA to 100% to enable AI generation.{' '}
                            <Link 
                              href={`/workspace/${workspaceId}/brand-dna`}
                              className="underline font-semibold hover:text-amber-900"
                              onClick={() => onOpenChange(false)}
                            >
                              Complete profile →
                            </Link>
                          </>
                        )}
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* Submit Button */}
              <div className="flex justify-end gap-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => onOpenChange(false)}
                  disabled={isSubmitting}
                >
                  Cancel
                </Button>
                <CorporateButton
                  type="submit"
                  disabled={isSubmitting}
                  loading={isSubmitting}
                >
                  {isSubmitting ? 'Creating...' : 'Create Campaign'}
                </CorporateButton>
              </div>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <CampaignGenerationOverlay
        open={genOpen}
        totalPosts={genTotal}
        currentCount={genCount}
      />
    </>
  )
}

