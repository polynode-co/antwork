"use client"

import React from 'react'
import { useWorkspace } from '@/contexts/workspace-context'
import { useParams, useRouter } from 'next/navigation'
import { Plus, Megaphone, Edit, Trash2, Calendar, CalendarDays, Repeat, FileText, ArrowRight, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { PlatformSelector } from '@/components/ui/platform-selector'
import { UpdateCampaignDialog } from '@/components/forms/campaigns/update-campaign-form'
import { DatabaseService } from '@/services/database-service'
import { toast } from 'sonner'
import { useAuth } from '@/components/auth/auth-context'
import { collection, query, where, getDocs } from 'firebase/firestore'
import { db } from '@/lib/firebase'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Campaign, BrandProfile } from '@/types/database'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { CorporateButton } from '@/components/ui/corporate-button'
import { FORM_CONSTANTS } from '@/components/forms/shared/form-constants'
import Link from 'next/link'
import { AlertCircle } from 'lucide-react'
import { CampaignGenerationOverlay } from '@/components/ui/campaign-generation-overlay'


export default function CampaignsPage() {
  const { currentWorkspace, campaigns, campaignsLoading, scheduledPosts, refreshData, setCurrentCampaign } = useWorkspace()
  const { user } = useAuth()
  const router = useRouter()
  const params = useParams()
  const workspaceId = params.workspaceId as string
  const [updateDialogOpen, setUpdateDialogOpen] = React.useState(false)
  const [selectedCampaign, setSelectedCampaign] = React.useState<Campaign | null>(null)
  const [deletingCampaign, setDeletingCampaign] = React.useState<{ id: string; name: string } | null>(null)
  
  // Brand profile state
  const [hasBrandProfile, setHasBrandProfile] = React.useState<boolean | null>(null) // null = loading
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
    selectedPlatforms: [] as Array<'x' | 'linkedin' | 'facebook' | 'threads'>
  })
  const [isSubmitting, setIsSubmitting] = React.useState(false)
  const [genOpen, setGenOpen] = React.useState(false)
  const [genTotal, setGenTotal] = React.useState(0)
  const [genCount, setGenCount] = React.useState(0)
  const genIntervalRef = React.useRef<number | null>(null)

  // Calculate profile completion (same logic as brand profile page)
  const calculateCompletion = (profile: BrandProfile): number => {
    const requiredFields = [
      { field: profile.brandName, weight: 2 },
      { field: profile.industry, weight: 1 },
      { field: profile.mission, weight: 2 },
      { field: profile.values, weight: 1 },
      { field: profile.targetAudience, weight: 2 },
      { field: profile.toneOfVoice, weight: 1 },
      { field: profile.brandPersonality, weight: 1 },
      { field: profile.keyMessages, weight: 1 },
      { field: profile.contentThemes, weight: 1 },
    ]

    const totalWeight = requiredFields.reduce((sum, item) => sum + item.weight, 0)
    const filledWeight = requiredFields.reduce((sum, item) => {
      return sum + (item.field && item.field.trim() ? item.weight : 0)
    }, 0)

    return Math.round((filledWeight / totalWeight) * 100)
  }

  // Check for brand profile on mount
  React.useEffect(() => {
    const checkBrandProfile = async () => {
      if (!workspaceId) return
      
      try {
        const q = query(
          collection(db, 'brand_profiles'),
          where('workspaceId', '==', workspaceId)
        )
        const snapshot = await getDocs(q)
        
        if (!snapshot.empty) {
          const profile = snapshot.docs[0].data() as BrandProfile
          const completion = calculateCompletion(profile)
          const complete = completion === 100
          
          setHasBrandProfile(true)
          setIsProfileComplete(complete)
          setProfileCompletion(completion)
          
          // Auto-disable AI generation if profile is not complete
          if (!complete) {
            setFormData(prev => ({ ...prev, generateWithAI: false }))
          }
        } else {
          setHasBrandProfile(false)
          setIsProfileComplete(false)
          setProfileCompletion(0)
          // Auto-disable AI generation if no brand profile
          setFormData(prev => ({ ...prev, generateWithAI: false }))
        }
      } catch (error) {
        console.error('Error checking brand profile:', error)
        setHasBrandProfile(false)
        setIsProfileComplete(false)
        setProfileCompletion(0)
      }
    }
    
    checkBrandProfile()
  }, [workspaceId])

  // Get available platforms from workspace
  const availablePlatforms = React.useMemo(() => {
    if (!currentWorkspace?.settings?.socialMediaConnections) return []
    const connections = currentWorkspace.settings.socialMediaConnections
    const platforms: Array<{ id: 'x' | 'linkedin' | 'facebook' | 'threads', label: string, icon: string }> = []
    if (connections.x) platforms.push({ id: 'x', label: 'X (Twitter)', icon: '𝕏' })
    if (connections.linkedin) platforms.push({ id: 'linkedin', label: 'LinkedIn', icon: 'in' })
    if (connections.facebook) platforms.push({ id: 'facebook', label: 'Facebook', icon: 'f' })
    if (connections.threads) platforms.push({ id: 'threads', label: 'Threads', icon: '@' })
    return platforms
  }, [currentWorkspace])

  // Calculate estimated post count based on dates and frequency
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

  // Get posts count for each campaign
  const getCampaignPostsCount = (campaignId: string) => {
    return scheduledPosts.filter(post => post.campaignId === campaignId).length
  }

  // Get draft posts count for a campaign
  const getDraftPostsCount = (campaignId: string) => {
    return scheduledPosts.filter(post => post.campaignId === campaignId && post.status === 'draft').length
  }

  // Get upcoming posts for a campaign (next 3)
  const getUpcomingPosts = (campaignId: string) => {
    const now = new Date()
    return scheduledPosts
      .filter(post => post.campaignId === campaignId && post.scheduledFor > now)
      .sort((a, b) => a.scheduledFor.getTime() - b.scheduledFor.getTime())
      .slice(0, 3)
  }

  const handleCreateCampaign = async (e: React.FormEvent) => {
    e.preventDefault()
    
    if (!user?.uid) {
      toast.error('You must be logged in to create a campaign')
      return
    }

    // Validate required fields
    if (!formData.name || !formData.startDate || !formData.endDate || !formData.postFrequency) {
      toast.error('Please fill in all required fields')
      return
    }

    // Validate AI generation fields
    if (formData.generateWithAI) {
      // Check if profile is complete
      if (!isProfileComplete) {
        toast.error(`Brand profile must be 100% complete to use AI generation. Current completion: ${profileCompletion}%`)
        return
      }
      
      if (formData.selectedPlatforms.length === 0) {
        toast.error('Please select at least one social media platform')
        return
      }
    }

    setIsSubmitting(true)

    try {
      // Validate dates
      const startDate = new Date(formData.startDate)
      const endDate = new Date(formData.endDate)
      
      if (startDate >= endDate) {
        toast.error('End date must be after start date')
        setIsSubmitting(false)
        return
      }

      // Build settings object with only defined values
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
      
      // Generate AI posts if enabled
      if (formData.generateWithAI) {
        try {
          // Open generation overlay and start polling for real progress
          setGenOpen(true)
          setGenTotal(estimatedPosts)
          setGenCount(0)
          
          // Clear any existing polling interval
          if (genIntervalRef.current) window.clearInterval(genIntervalRef.current)
          
          // Start polling Firestore for actual post count in real-time
          const pollInterval = 1500 // Poll every 1.5 seconds
          genIntervalRef.current = window.setInterval(async () => {
            try {
              // Query Firestore for posts created for this campaign
              const postsQuery = query(
                collection(db, 'posts'),
                where('campaignId', '==', campaignId),
                where('workspaceId', '==', workspaceId)
              )
              const snapshot = await getDocs(postsQuery)
              const currentCount = snapshot.size
              setGenCount(currentCount)
              
              // If we've reached the total, stop polling (the API will handle final cleanup)
              if (currentCount >= estimatedPosts) {
                if (genIntervalRef.current) window.clearInterval(genIntervalRef.current)
              }
            } catch (pollError) {
              console.error('Error polling post count:', pollError)
              // Don't throw - continue polling even if one poll fails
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
              platforms: formData.selectedPlatforms,
            }),
          })

          if (!response.ok) {
            const errorData = await response.json()
            throw new Error(errorData.error || 'Failed to generate posts')
          }

          const data = await response.json()
          
          // Stop polling and get final accurate count
          if (genIntervalRef.current) window.clearInterval(genIntervalRef.current)
          
          // Final poll to get accurate count from Firestore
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
            // Fallback to API response if polling fails
            setGenTotal(data.totalScheduled || estimatedPosts)
            setGenCount(data.totalGenerated || estimatedPosts)
          }
          
          // Close overlay after showing final count briefly
          setTimeout(() => setGenOpen(false), 800)
          toast.success(`Campaign successfully created!`)
          
          // Refresh campaigns to include the new campaign
          await refreshData()
          
          // Redirect to review page
          router.push(`/workspace/${workspaceId}/campaigns/${campaignId}/review`)
          return // Exit early to prevent form reset and other navigation
        } catch (aiError) {
          console.error('Error generating AI posts:', aiError)
          if (genIntervalRef.current) window.clearInterval(genIntervalRef.current)
          setGenOpen(false)
          toast.warning(`Campaign created, but AI generation failed: ${aiError instanceof Error ? aiError.message : 'Unknown error'}`)
        }
      } else {
        toast.success('Campaign created successfully!')
      }
      
      // Refresh campaigns to include the new campaign
      await refreshData()
      
      // Find and set the newly created campaign as current
      const newCampaign = await DatabaseService.getCampaign(campaignId)
      if (newCampaign) {
        setCurrentCampaign(newCampaign)
      }
      
      // Reset form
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
      
    } catch (error) {
      console.error('Error creating campaign:', error)
      toast.error('Failed to create campaign. Please try again.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleCampaignUpdated = async () => {
    await refreshData()
    setUpdateDialogOpen(false)
    setSelectedCampaign(null)
  }

  const handleDeleteCampaign = async () => {
    if (!deletingCampaign || !user?.uid) return

    try {
      // Use API endpoint to delete campaign (handles Cloud Tasks cancellation and uses Admin SDK)
      const response = await fetch(`/api/campaigns/${deletingCampaign.id}/delete`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          userId: user.uid,
        }),
      })

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({ error: 'Unknown error' }))
        throw new Error(errorData.error || 'Failed to delete campaign')
      }

      const result = await response.json()
      
      await refreshData()
      setDeletingCampaign(null)
      
      const successMessage = result.postsDeleted > 0 
        ? `Campaign and ${result.postsDeleted} associated posts deleted successfully!`
        : 'Campaign deleted successfully!'
      toast.success(successMessage)
    } catch (error) {
      console.error('Error deleting campaign:', error)
      toast.error(error instanceof Error ? error.message : "Failed to delete campaign")
    }
  }

  const handleEditClick = (campaign: Campaign) => {
    setSelectedCampaign(campaign)
    setUpdateDialogOpen(true)
  }

  if (!currentWorkspace) {
    return (
      <div className="flex items-center justify-center h-full">
        <BrandedLoading />
      </div>
    )
  }

  return (
    <div className="flex-1 overflow-auto bg-palette-cream">
      <div className="max-w-7xl mx-auto p-6 md:p-8">
        {/* Header */}
        <div className="mb-8">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-palette-navy/5">
              <Megaphone className="w-8 h-8 text-palette-navy" />
            </div>
            <div>
              <h1 className="text-4xl font-bold text-palette-navy tracking-tight">Campaigns</h1>
              <p className="text-palette-navy/60 text-lg">
                Organize and manage your social media campaigns
              </p>
            </div>
          </div>
        </div>

        {/* Create Campaign Form */}
        <Card className="border-gray-300 bg-white mb-6">
          <CardHeader>
            <CardTitle className="text-lg text-palette-navy flex items-center gap-2">
              <Plus className="h-5 w-5" />
              Create New Campaign
            </CardTitle>
            <p className="text-sm text-gray-600">
              Create a new campaign to organize your social media posts.
            </p>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateCampaign}>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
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

                <div className="md:col-span-2 lg:col-span-3">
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
                <div className="md:col-span-2 lg:col-span-3 border-t border-gray-200 pt-4">
                  <div>
                    {/* Platform Selection First */}
                    <div>
                      <Label className="text-palette-navy mb-3 block font-semibold">
                        Select Platforms <span className="text-red-500">*</span>
                      </Label>
                      {availablePlatforms.length === 0 ? (
                        <div className="p-4 bg-yellow-50 border-2 border-yellow-200 rounded-lg">
                          <p className="text-sm text-yellow-800 font-medium">
                            No social media platforms connected. Please connect platforms in your workspace settings first.
                          </p>
                        </div>
                      ) : (
                        <PlatformSelector
                          value={formData.selectedPlatforms}
                          onChange={(platforms) => setFormData({ ...formData, selectedPlatforms: platforms as Array<'x' | 'linkedin' | 'facebook' | 'threads'> })}
                          availablePlatforms={availablePlatforms.map(p => p.id)}
                          className="flex flex-wrap gap-3"
                        />
                      )}
                    </div>
                    
                  </div>
                </div>

                {/* AI Generation Options */}
                {formData.generateWithAI && (
                  <>
                    {estimatedPosts > 0 && (
                      <div className="md:col-span-2 lg:col-span-3 mt-4">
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

              <div className="mt-4 flex justify-between items-center">
                {/* AI Generation Toggle - Aligned with button */}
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
                            ? 'Brand profile required' 
                            : `Brand profile incomplete (${profileCompletion}%)`}
                        </p>
                        <p className="text-amber-700 mt-0.5">
                          {hasBrandProfile === false ? (
                            <>
                              Create a brand profile to use AI generation.{' '}
                              <Link 
                                href={`/workspace/${workspaceId}/brand-profile`}
                                className="underline font-semibold hover:text-amber-900"
                              >
                                Set up now →
                              </Link>
                            </>
                          ) : (
                            <>
                              Complete your brand profile to 100% to enable AI generation.{' '}
                              <Link 
                                href={`/workspace/${workspaceId}/brand-profile`}
                                className="underline font-semibold hover:text-amber-900"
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

                <CorporateButton
                  type="submit"
                  disabled={isSubmitting}
                  loading={isSubmitting}
                >
                  {isSubmitting ? 'Creating...' : 'Create Campaign'}
                </CorporateButton>
              </div>
            </form>
          </CardContent>
        </Card>

        {/* Campaigns List */}
        {campaignsLoading ? (
          <div className="flex items-center justify-center py-12">
            <BrandedLoading />
          </div>
        ) : campaigns.length === 0 ? (
          <Card className="border-gray-300 bg-white">
            <CardContent className="flex flex-col items-center justify-center py-12">
              <div className="w-16 h-16 bg-palette-gold/10 rounded-full flex items-center justify-center mb-4">
                <Megaphone className="h-8 w-8 text-palette-gold" />
              </div>
              <h3 className="text-lg font-semibold text-palette-navy mb-2">No campaigns yet</h3>
              <p className="text-palette-navy/60 text-sm text-center max-w-sm">
                Create your first campaign using the form above
              </p>
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {campaigns.map((campaign) => {
              const postsCount = getCampaignPostsCount(campaign.id)
              const draftCount = getDraftPostsCount(campaign.id)
              const upcomingPosts = getUpcomingPosts(campaign.id)
              const platformIcons: Record<string, string> = { x: 'X', linkedin: 'in', facebook: 'f', threads: '@' }
              
              return (
                <Card 
                  key={campaign.id} 
                  className="border-gray-300 bg-white hover:shadow-lg transition-all duration-200 cursor-pointer group"
                  onClick={(e) => {
                    // Don't navigate if clicking on action buttons
                    if ((e.target as HTMLElement).closest('button')) return
                    router.push(`/workspace/${workspaceId}/campaigns/${campaign.id}`)
                  }}
                >
                  <CardHeader className="pb-3">
                    <div className="flex items-start justify-between">
                      <div className="flex items-center gap-3 flex-1 min-w-0">
                        <div className="w-12 h-12 bg-gradient-to-br from-palette-gold/20 to-palette-blue/20 rounded-xl flex items-center justify-center flex-shrink-0 group-hover:scale-110 transition-transform">
                          <Megaphone className="h-6 w-6 text-palette-navy" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <CardTitle className="text-lg truncate text-palette-navy group-hover:text-palette-blue transition-colors">
                            {campaign.name}
                          </CardTitle>
                          <div className="flex items-center gap-2 mt-1 flex-wrap">
                            <Badge 
                              variant="secondary" 
                              className="text-xs bg-palette-gold/10 text-palette-navy border-palette-gold/20"
                            >
                              {campaign.status.charAt(0).toUpperCase() + campaign.status.slice(1)}
                            </Badge>
                            <span className="text-xs text-gray-500 flex items-center gap-1">
                              <Calendar className="h-3 w-3" />
                              {postsCount} {postsCount === 1 ? 'post' : 'posts'}
                            </span>
                            {draftCount > 0 && (
                              <Badge 
                                variant="secondary" 
                                className="text-xs bg-orange-50 text-orange-700 border-orange-200 flex items-center gap-1"
                              >
                                <Sparkles className="h-3 w-3" />
                                {draftCount} to review
                              </Badge>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {campaign.description && (
                      <p className="text-sm text-palette-navy/70 line-clamp-2 leading-relaxed">
                        {campaign.description}
                      </p>
                    )}

                    {/* Campaign Details */}
                    <div className="space-y-2">
                      <div className="flex items-center gap-2 text-xs text-gray-600">
                        <CalendarDays className="h-3.5 w-3.5 text-blue-500" />
                        <span>
                          {campaign.startDate ? new Date(campaign.startDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'No start date'} - 
                          {campaign.endDate ? new Date(campaign.endDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'No end date'}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-xs text-gray-600">
                        <Repeat className="h-3.5 w-3.5 text-green-500" />
                        <span>Posts {campaign.postFrequency?.replace('-', ' ')}</span>
                      </div>
                    </div>

                    {/* Upcoming Posts Preview */}
                    {upcomingPosts.length > 0 ? (
                      <div className="space-y-2">
                        <div className="flex items-center gap-2">
                          <FileText className="h-3.5 w-3.5 text-palette-blue" />
                          <span className="text-xs font-medium text-palette-navy">Upcoming Posts</span>
                        </div>
                        <div className="space-y-1.5">
                          {upcomingPosts.map((post) => (
                            <div 
                              key={post.id}
                              className="bg-palette-cream/50 rounded-lg p-2 text-xs border border-gray-200"
                            >
                              <div className="flex items-center justify-between mb-1">
                                <span className="font-medium text-palette-navy">
                                  {post.scheduledFor.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                                  {' '}
                                  {post.scheduledFor.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}
                                </span>
                                <div className="flex gap-0.5">
                                  {post.platforms.map((platform) => (
                                    <span 
                                      key={platform} 
                                      className="text-[10px] bg-white px-1 py-0.5 rounded border border-gray-200"
                                    >
                                      {platformIcons[platform]}
                                    </span>
                                  ))}
                                </div>
                              </div>
                              <p className="text-gray-600 line-clamp-1">{post.content.text}</p>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <div className="bg-gray-50 rounded-lg p-3 text-center">
                        <Calendar className="h-5 w-5 text-gray-400 mx-auto mb-1" />
                        <p className="text-xs text-gray-500">No upcoming posts</p>
                      </div>
                    )}

                    {/* Action Buttons */}
                    <div className="flex flex-col gap-2 pt-2 border-t border-gray-100">
                      {draftCount > 0 && (
                        <Button
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation()
                            router.push(`/workspace/${workspaceId}/campaigns/${campaign.id}/review`)
                          }}
                          className="w-full bg-orange-500 hover:bg-orange-600 text-white font-medium"
                        >
                          <Sparkles className="h-3.5 w-3.5 mr-1.5" />
                          Review {draftCount} Draft {draftCount === 1 ? 'Post' : 'Posts'}
                        </Button>
                      )}
                      <div className="flex items-center gap-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation()
                            router.push(`/workspace/${workspaceId}/campaigns/${campaign.id}`)
                          }}
                          className="flex-1 text-palette-navy hover:bg-palette-gold/10 hover:text-palette-navy font-medium"
                        >
                          View Details
                          <ArrowRight className="h-3.5 w-3.5 ml-1.5" />
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation()
                            handleEditClick(campaign)
                          }}
                          className="border-gray-300 hover:bg-black/5"
                        >
                          <Edit className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={(e) => {
                            e.stopPropagation()
                            setDeletingCampaign({ id: campaign.id, name: campaign.name })
                          }}
                          className="border-red-300 text-red-600 hover:bg-red-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )
            })}
          </div>
        )}
      </div>

      {/* Update Campaign Dialog */}
      {selectedCampaign && (
        <UpdateCampaignDialog
          campaign={selectedCampaign}
          onSuccess={handleCampaignUpdated}
          open={updateDialogOpen}
          onOpenChange={(open) => {
            setUpdateDialogOpen(open)
            if (!open) {
              setSelectedCampaign(null)
            }
          }}
          trigger={<div />}
        />
      )}

      {/* Delete Campaign Confirmation Dialog */}
      <AlertDialog open={!!deletingCampaign} onOpenChange={(open) => !open && setDeletingCampaign(null)}>
        <AlertDialogContent className="bg-white border-gray-200">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Campaign</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete <span className="font-semibold">{deletingCampaign?.name}</span>? 
              All associated posts will be permanently deleted. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="bg-palette-cream border-palette-navy/20 text-palette-navy hover:bg-palette-cream/80">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction 
              onClick={handleDeleteCampaign}
              className="bg-red-600 text-white hover:bg-red-700"
            >
              Delete Campaign
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <CampaignGenerationOverlay open={genOpen} totalPosts={genTotal} currentCount={genCount} />
    </div>
  )
}

