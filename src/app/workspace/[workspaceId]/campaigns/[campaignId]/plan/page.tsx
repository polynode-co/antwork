'use client'

import React, { useState, useEffect } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { 
  ArrowLeft, 
  Calendar,
  Sparkles,
  CheckCheck,
  Loader2,
  Plus,
  Trash2,
  Save,
  ChevronLeft,
  ChevronRight,
  Twitter,
  Linkedin,
  Facebook,
  AtSign,
  Clock,
  Target
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { PostHoverPreviewWrapper } from '@/components/posts/post-hover-preview'
import { CampaignGenerationOverlay } from '@/components/ui/campaign-generation-overlay'
import { ScheduledPost, Campaign } from '@/types/database'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { FixedActionButton } from '@/components/ui/fixed-action-button'
import { MultiSelect } from '@/components/ui/multi-select'

interface PlannedPost {
  scheduledFor: string
  suggestedTime: string
  postStructure: string // Single selection
  format: string[]
  theme: string // Single selection
  platforms: string[]
  length: string
  targetAudience: string[]
  primaryPurpose: string // Single selection
  toneOfVoice: string // Single selection
}

interface CampaignPlan {
  strategy: string
  posts: PlannedPost[]
  estimatedPosts: number
}

// Calendar component (reused from review page)
function ScheduleOverviewCalendar({ 
  posts, 
  plannedPosts, 
  campaigns, 
  campaignId, 
  className = '' 
}: { 
  posts: ScheduledPost[]
  plannedPosts: PlannedPost[]
  campaigns: Campaign[]
  campaignId: string
  className?: string
}) {
  const allPosts = React.useMemo(() => [
    ...posts.map(p => ({ ...p, isPlanned: false })),
    ...plannedPosts.map(pp => ({
      id: `planned-${pp.scheduledFor}`,
      scheduledFor: new Date(pp.scheduledFor),
      platforms: pp.platforms,
      campaignId,
      isPlanned: true,
    }))
  ] as Array<ScheduledPost & { isPlanned?: boolean }>, [posts, plannedPosts, campaignId])

  const firstDate = allPosts[0]?.scheduledFor ?? new Date()
  const [monthDate, setMonthDate] = useState(new Date(firstDate.getFullYear(), firstDate.getMonth(), 1))

  const goPrev = () => setMonthDate(new Date(monthDate.getFullYear(), monthDate.getMonth() - 1, 1))
  const goNext = () => setMonthDate(new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 1))

  const campaignColors = React.useMemo(() => {
    const colors = ['bg-palette-gold', 'bg-blue-400', 'bg-green-400', 'bg-purple-400', 'bg-pink-400', 'bg-orange-400', 'bg-indigo-400', 'bg-teal-400']
    const map = new Map<string, string>()
    map.set(campaignId, colors[0])
    const otherCampaigns = campaigns.filter(c => c.id !== campaignId)
    otherCampaigns.forEach((campaign, index) => {
      map.set(campaign.id, colors[(index + 1) % colors.length])
    })
    return map
  }, [campaigns, campaignId])

  const daysInMonth = new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 0).getDate()
  const firstWeekday = new Date(monthDate.getFullYear(), monthDate.getMonth(), 1).getDay()

  const postsByDay = React.useMemo(() => {
    const map = new Map<string, Array<ScheduledPost & { isPlanned?: boolean }>>()
    allPosts.forEach(p => {
      const d = new Date(p.scheduledFor)
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
      const prev = map.get(key) || []
      prev.push(p)
      map.set(key, prev)
    })
    return map
  }, [allPosts])

  const isSameDay = (a: Date, y: number, m: number, d: number) => a.getFullYear() === y && a.getMonth() === m && a.getDate() === d
  const today = new Date()

  const monthLabel = monthDate.toLocaleString('en-US', { month: 'long', year: 'numeric' })
  const weeks: Array<Array<{ day?: number }>> = []
  let currentWeek: Array<{ day?: number }> = []
  for (let i = 0; i < firstWeekday; i++) currentWeek.push({})
  for (let d = 1; d <= daysInMonth; d++) {
    currentWeek.push({ day: d })
    if (currentWeek.length === 7) { weeks.push(currentWeek); currentWeek = [] }
  }
  if (currentWeek.length) { while (currentWeek.length < 7) currentWeek.push({}); weeks.push(currentWeek) }

  const campaignsWithPosts = React.useMemo(() => {
    const campaignIds = new Set(allPosts.map(p => p.campaignId).filter(Boolean))
    const result = campaigns.filter(c => campaignIds.has(c.id))
    if (!result.find(c => c.id === campaignId) && campaigns.find(c => c.id === campaignId)) {
      result.unshift(campaigns.find(c => c.id === campaignId)!)
    }
    const hasNoCampaignPosts = allPosts.some(p => !p.campaignId)
    return { campaigns: result, hasNoCampaignPosts }
  }, [allPosts, campaigns, campaignId])

  return (
    <Card className={`border-0 bg-palette-cream shadow-none ${className}`}>
      <CardHeader className="py-3">
        <CardTitle className="text-base text-palette-navy flex items-center justify-between">
          <button aria-label="Previous month" onClick={goPrev} className="p-1 rounded hover:bg-gray-100 border border-gray-200">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span>{monthLabel}</span>
          <button aria-label="Next month" onClick={goNext} className="p-1 rounded hover:bg-gray-100 border border-gray-200">
            <ChevronRight className="h-4 w-4" />
          </button>
        </CardTitle>
      </CardHeader>
      <CardContent className="pt-0 pb-4">
        <div className="grid grid-cols-7 text-xs text-gray-600 mb-2">
          {['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(d => (
            <div key={d} className="text-center py-1 font-medium">{d}</div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-0 border-t border-gray-300">
          {weeks.map((week, wi) => (
            <React.Fragment key={wi}>
              {week.map((cell, ci) => {
                const y = monthDate.getFullYear(); const m = monthDate.getMonth();
                const key = cell.day ? `${y}-${m}-${cell.day}` : `${y}-${m}-x-${wi}-${ci}`
                const dayPosts = cell.day ? (postsByDay.get(key) || []) : []
                const isToday = cell.day ? isSameDay(today, y, m, cell.day) : false
                const rightBorder = ci === 6 ? '' : 'border-r'
                return (
                  <div
                    key={key}
                    className={`h-16 border-b ${rightBorder} border-gray-300 bg-palette-cream flex flex-col items-center justify-between p-1 ${isToday ? 'ring-1 ring-palette-gold' : ''}`}
                  >
                    <div className="self-start text-[10px] text-gray-500">{cell.day || ''}</div>
                    {dayPosts.length > 0 ? (
                      <div className="flex items-center justify-center gap-1 flex-wrap">
                        {dayPosts.slice(0, 8).map(p => {
                          const postColor = p.isPlanned 
                            ? 'bg-yellow-500' 
                            : (p.campaignId ? (campaignColors.get(p.campaignId) || 'bg-gray-400') : 'bg-gray-400')
                          return (
                            <PostHoverPreviewWrapper
                              key={p.id}
                              post={p}
                              campaignName={campaigns.find(c => c.id === p.campaignId)?.name}
                            >
                              <div
                                title={p.isPlanned ? 'Planned post' : 'Scheduled post'}
                                className={`h-2.5 w-2.5 rounded-full shadow ${postColor} ${p.isPlanned ? 'ring-2 ring-yellow-700' : ''} cursor-pointer`}
                              />
                            </PostHoverPreviewWrapper>
                          )
                        })}
                        {dayPosts.length > 8 && (
                          <span className="text-[10px] text-gray-600 ml-1">+{dayPosts.length - 8}</span>
                        )}
                      </div>
                    ) : <div />}
                  </div>
                )
              })}
            </React.Fragment>
          ))}
        </div>
        
        {/* Legend */}
        <div className="flex items-center gap-4 flex-wrap mt-4 pt-4 border-t border-gray-200">
          <div className="flex items-center gap-1.5">
            <div className="h-2.5 w-2.5 rounded-full shadow bg-yellow-500 ring-2 ring-yellow-700" />
            <span className="text-xs text-gray-700 font-medium">Planned Posts</span>
          </div>
          {campaignsWithPosts.campaigns.map(campaign => (
            <div key={campaign.id} className="flex items-center gap-1.5">
              <div className={`h-2.5 w-2.5 rounded-full shadow ${campaignColors.get(campaign.id) || 'bg-gray-400'}`} />
              <span className="text-xs text-gray-700 font-medium">{campaign.name}</span>
            </div>
          ))}
          {campaignsWithPosts.hasNoCampaignPosts && (
            <div className="flex items-center gap-1.5">
              <div className="h-2.5 w-2.5 rounded-full shadow bg-gray-400" />
              <span className="text-xs text-gray-700 font-medium">No Campaign</span>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

const PLATFORM_OPTIONS = [
  { value: 'x', label: 'X (Twitter)', icon: Twitter },
  { value: 'linkedin', label: 'LinkedIn', icon: Linkedin },
  { value: 'facebook', label: 'Facebook', icon: Facebook },
  { value: 'threads', label: 'Threads', icon: AtSign },
]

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

const CONTENT_FORMAT_OPTIONS = [
  'Text',
  'Image',
  'Video',
  'Carousel'
]

const DISABLED_CONTENT_FORMATS = ['Image', 'Video', 'Carousel']

const CONTENT_THEME_OPTIONS = [
  'Product Education', 'Industry Insights', 'Customer Stories', 'Behind-the-scenes',
  'Tips & How-tos', 'Company News', 'Case Studies', 'Trends & Analysis'
]

const CONTENT_LENGTH_OPTIONS = [
  'Very Short (1-2 sentences)',
  'Short (2-3 sentences)',
  'Medium (1-2 paragraphs)',
  'Long (3+ paragraphs)',
  'Varies by platform'
]

const CONTENT_PURPOSE_OPTIONS = [
  'Educate', 'Inspire', 'Entertain', 'Sell', 'Build community', 'Build brand awareness',
  'Generate leads', 'Showcase products',
]

const TONE_OPTIONS = [
  'Professional', 'Casual', 'Friendly', 'Authoritative', 'Conversational',
  'Playful', 'Inspirational', 'Educational', 'Empathetic', 'Bold'
]

export default function CampaignPlanPage() {
  const params = useParams()
  const router = useRouter()
  const workspaceId = params.workspaceId as string
  const campaignId = params.campaignId as string
  
  const { campaigns, scheduledPosts, loading: workspaceLoading } = useWorkspace()
  const { user } = useAuth()
  
  const [loading, setLoading] = useState(true)
  const [generating, setGenerating] = useState(false)
  const [saving, setSaving] = useState(false)
  const [plan, setPlan] = useState<CampaignPlan | null>(null)
  const [campaign, setCampaign] = useState<Campaign | null>(null)
  const [editingDateTime, setEditingDateTime] = useState<{ postIndex: number; field: 'date' | 'time' } | null>(null)
  const [editDateTimeValue, setEditDateTimeValue] = useState<string>('')
  const [generatingPosts, setGeneratingPosts] = useState(false)
  const [generationProgress, setGenerationProgress] = useState({ current: 0, total: 0 })

  // Find campaign
  useEffect(() => {
    // Keep loading if workspace is still loading
    if (workspaceLoading) {
      setLoading(true)
      return
    }

    const foundCampaign = campaigns.find(c => c.id === campaignId)
    if (foundCampaign) {
      setCampaign(foundCampaign)
    } else if (campaigns.length > 0) {
      // Only redirect if we've loaded campaigns and didn't find it
      router.push(`/workspace/${workspaceId}/campaigns`)
    }
  }, [campaigns, campaignId, workspaceId, router, workspaceLoading])

  const generatePlan = React.useCallback(async () => {
    if (!campaign || !user) return

    try {
      setGenerating(true)
      
      // Get platforms from campaign settings or default
      const platforms = (campaign.settings?.platforms as string[] | undefined) || ['x', 'linkedin']
      
      const response = await fetch(`/api/campaigns/${campaignId}/plan`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          userId: user.uid,
          workspaceId,
          platforms,
        }),
      })

      if (!response.ok) {
        const error = await response.json()
        throw new Error(error.error || 'Failed to generate plan')
      }

      const data = await response.json()
      // Normalize plan data: convert arrays to single values for single-selection fields
      const normalizedPlan = {
        ...data.plan,
        posts: data.plan.posts.map((post: {
          scheduledFor: string;
          suggestedTime?: string;
          postStructure?: string | string[];
          theme?: string | string[];
          primaryPurpose?: string | string[];
          toneOfVoice?: string | string[];
          platforms?: string[];
          format?: string[];
          length?: string;
          targetAudience?: string | string[];
        }) => ({
          ...post,
          postStructure: Array.isArray(post.postStructure) ? post.postStructure[0] || '' : post.postStructure || '',
          theme: Array.isArray(post.theme) ? post.theme[0] || '' : post.theme || '',
          primaryPurpose: Array.isArray(post.primaryPurpose) ? post.primaryPurpose[0] || '' : post.primaryPurpose || '',
          toneOfVoice: Array.isArray(post.toneOfVoice) ? post.toneOfVoice[0] || '' : post.toneOfVoice || '',
        }))
      }
      setPlan(normalizedPlan)
      toast.success('Campaign plan generated successfully')
    } catch (error) {
      console.error('Error generating plan:', error)
      toast.error(error instanceof Error ? error.message : 'Failed to generate campaign plan')
    } finally {
      setGenerating(false)
      setLoading(false)
    }
  }, [campaign, campaignId, user, workspaceId])

  // Load or generate plan
  useEffect(() => {
    // Keep loading if workspace is still loading or we don't have campaign/user yet
    if (workspaceLoading || !campaign || !user) {
      setLoading(true)
      return
    }

    const loadPlan = async () => {
      try {
        setLoading(true)
        
        // Try to load existing plan
        const response = await fetch(`/api/campaigns/${campaignId}/plan`)
        if (response.ok) {
          const data = await response.json()
          if (data.plan) {
            // Normalize plan data: convert arrays to single values for single-selection fields
            const normalizedPlan = {
              ...data.plan,
              posts: data.plan.posts.map((post: {
                scheduledFor: string;
                suggestedTime?: string;
                postStructure?: string | string[];
                theme?: string | string[];
                primaryPurpose?: string | string[];
                toneOfVoice?: string | string[];
                platforms?: string[];
                format?: string[];
                length?: string;
                targetAudience?: string | string[];
              }) => ({
                ...post,
                postStructure: Array.isArray(post.postStructure) ? post.postStructure[0] || '' : post.postStructure || '',
                theme: Array.isArray(post.theme) ? post.theme[0] || '' : post.theme || '',
                primaryPurpose: Array.isArray(post.primaryPurpose) ? post.primaryPurpose[0] || '' : post.primaryPurpose || '',
                toneOfVoice: Array.isArray(post.toneOfVoice) ? post.toneOfVoice[0] || '' : post.toneOfVoice || '',
              }))
            }
            setPlan(normalizedPlan)
            setLoading(false)
            return
          }
        }

        // If no plan exists, generate one
        if (campaign.postFrequency) {
          // Get platforms from campaign settings or default
          const platforms = (campaign.settings?.platforms as string[] | undefined) || ['x', 'linkedin']
          
          setGenerating(true)
          const generateResponse = await fetch(`/api/campaigns/${campaignId}/plan`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              userId: user.uid,
              workspaceId,
              platforms,
            }),
          })

          if (generateResponse.ok) {
            const generateData = await generateResponse.json()
            // Normalize plan data: convert arrays to single values for single-selection fields
            const normalizedPlan = {
              ...generateData.plan,
              posts: generateData.plan.posts.map((post: {
                scheduledFor: string;
                suggestedTime?: string;
                postStructure?: string | string[];
                theme?: string | string[];
                primaryPurpose?: string | string[];
                toneOfVoice?: string | string[];
                platforms?: string[];
                format?: string[];
                length?: string;
                targetAudience?: string | string[];
              }) => ({
                ...post,
                postStructure: Array.isArray(post.postStructure) ? post.postStructure[0] || '' : post.postStructure || '',
                theme: Array.isArray(post.theme) ? post.theme[0] || '' : post.theme || '',
                primaryPurpose: Array.isArray(post.primaryPurpose) ? post.primaryPurpose[0] || '' : post.primaryPurpose || '',
                toneOfVoice: Array.isArray(post.toneOfVoice) ? post.toneOfVoice[0] || '' : post.toneOfVoice || '',
              }))
            }
            setPlan(normalizedPlan)
            toast.success('Campaign plan generated successfully')
          } else {
            const error = await generateResponse.json()
            throw new Error(error.error || 'Failed to generate plan')
          }
        }
        setLoading(false)
        setGenerating(false)
      } catch (error) {
        console.error('Error loading plan:', error)
        toast.error(error instanceof Error ? error.message : 'Failed to load campaign plan')
        setLoading(false)
        setGenerating(false)
      }
    }

    loadPlan()
  }, [campaign, campaignId, user, workspaceId, workspaceLoading])

  // Update loading state when generating changes
  useEffect(() => {
    if (generating) {
      setLoading(true)
    }
  }, [generating])

  const savePlan = async () => {
    if (!plan) return

    try {
      setSaving(true)
      
      const response = await fetch(`/api/campaigns/${campaignId}/plan`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ plan }),
      })

      if (!response.ok) {
        throw new Error('Failed to save plan')
      }

      toast.success('Plan saved successfully')
    } catch (error) {
      console.error('Error saving plan:', error)
      toast.error('Failed to save plan')
    } finally {
      setSaving(false)
    }
  }

  const updatePost = (index: number, updates: Partial<PlannedPost>) => {
    if (!plan) return
    
    const updatedPosts = [...plan.posts]
    // Handle conversion from arrays to single values for backward compatibility
    const normalizedUpdates: Partial<PlannedPost> = { ...updates }
    if ('postStructure' in updates && Array.isArray(updates.postStructure)) {
      normalizedUpdates.postStructure = updates.postStructure[0] || ''
    }
    if ('theme' in updates && Array.isArray(updates.theme)) {
      normalizedUpdates.theme = updates.theme[0] || ''
    }
    if ('primaryPurpose' in updates && Array.isArray(updates.primaryPurpose)) {
      normalizedUpdates.primaryPurpose = updates.primaryPurpose[0] || ''
    }
    if ('toneOfVoice' in updates && Array.isArray(updates.toneOfVoice)) {
      normalizedUpdates.toneOfVoice = updates.toneOfVoice[0] || ''
    }
    updatedPosts[index] = { ...updatedPosts[index], ...normalizedUpdates }
    setPlan({ ...plan, posts: updatedPosts })
  }

  const deletePost = (index: number) => {
    if (!plan) return
    
    const updatedPosts = plan.posts.filter((_, i) => i !== index)
    setPlan({ ...plan, posts: updatedPosts, estimatedPosts: updatedPosts.length })
  }

  const addPost = () => {
    if (!plan || !campaign) return
    
    const newPost: PlannedPost = {
      scheduledFor: new Date(campaign.startDate).toISOString(),
      suggestedTime: '09:00',
      postStructure: 'Hook → Value → CTA', // Single selection
      format: ['Text'],
      theme: 'Product Education', // Single selection
      platforms: ['x'],
      length: 'Medium (1-2 paragraphs)',
      targetAudience: [campaign.settings?.targetAudience || 'General audience'],
      primaryPurpose: 'Educate', // Single selection
      toneOfVoice: 'Professional', // Single selection
    }
    
    setPlan({ ...plan, posts: [...plan.posts, newPost], estimatedPosts: plan.posts.length + 1 })
  }

  const approveAndGenerate = async () => {
    if (!plan || !user || !campaign) return

    try {
      setSaving(true)
      setGeneratingPosts(true)
      setGenerationProgress({ current: 0, total: plan.posts.length })
      
      // Save plan first
      await savePlan()
      
      // Generate posts one at a time to update progress
      let successCount = 0
      let errorCount = 0
      const errors: string[] = []

      for (let i = 0; i < plan.posts.length; i++) {
        const planPost = plan.posts[i]
        
        // Update progress
        setGenerationProgress({ current: i, total: plan.posts.length })
        
        try {
          const response = await fetch(`/api/campaigns/${campaignId}/generate-post`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              userId: user.uid,
              workspaceId,
              planPost, // Pass single planned post with all its details
            }),
          })

          if (!response.ok) {
            const error = await response.json()
            throw new Error(error.error || `Failed to generate post ${i + 1}`)
          }

          successCount++
        } catch (error) {
          console.error(`Error generating post ${i + 1}:`, error)
          errorCount++
          errors.push(`Post ${i + 1}: ${error instanceof Error ? error.message : 'Unknown error'}`)
        }
      }

      // Final progress update
      setGenerationProgress({ current: plan.posts.length, total: plan.posts.length })
      
      setGeneratingPosts(false)
      
      if (successCount > 0) {
        toast.success(`Successfully generated ${successCount} post${successCount !== 1 ? 's' : ''}!${errorCount > 0 ? ` (${errorCount} failed)` : ''}`)
      } else {
        throw new Error('Failed to generate any posts')
      }
      
      // Small delay to show final progress
      await new Promise(resolve => setTimeout(resolve, 500))
      
      // Redirect to review page
      router.push(`/workspace/${workspaceId}/campaigns/${campaignId}/review`)
    } catch (error) {
      console.error('Error approving plan:', error)
      toast.error(error instanceof Error ? error.message : 'Failed to approve plan')
      setGeneratingPosts(false)
    } finally {
      setSaving(false)
    }
  }

  if (loading || generating || workspaceLoading || !campaign) {
    return (
      <div className="flex items-center justify-center min-h-screen w-screen bg-palette-cream">
        <div className="text-center">
          <BrandedLoading message={generating ? 'Generating campaign plan with AI...' : 'Loading campaign plan...'} />
          {generating && (
            <p className="mt-4 text-sm text-gray-600">
              This may take a few moments while we analyze your campaign details and Brand DNA
            </p>
          )}
        </div>
      </div>
    )
  }

  if (!plan || !campaign) {
    return (
      <div className="container mx-auto px-4 py-8">
        <Button
          variant="ghost"
          onClick={() => router.push(`/workspace/${workspaceId}/campaigns/${campaignId}`)}
          className="mb-4"
        >
          <ArrowLeft className="h-4 w-4 mr-2" />
          Back to Campaign
        </Button>
        <Card>
          <CardContent className="pt-6">
            <p className="text-center text-gray-600">No plan available. Please generate a plan first.</p>
          </CardContent>
        </Card>
      </div>
    )
  }


  return (
    <div className="container mx-auto px-4 py-8 pb-32 max-w-7xl">
      <div className="mb-6">
        <Button
          variant="ghost"
          onClick={() => router.push(`/workspace/${workspaceId}/campaigns/${campaignId}`)}
          className="mb-4"
        >
          <ArrowLeft className="h-4 w-4 mr-2" />
          Back to Campaign
        </Button>
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-bold text-palette-navy mb-2">Campaign Plan</h1>
            <p className="text-gray-600">{campaign.name}</p>
          </div>
          <div className="flex gap-2">
            <Button
              onClick={generatePlan}
              disabled={generating}
              className="bg-palette-gold text-palette-navy hover:bg-palette-gold/90 font-semibold shadow-sm hover:shadow-md transition-all"
            >
              {generating ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Regenerating...
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4 mr-2" />
                  Regenerate Plan
                </>
              )}
            </Button>
            <Button
              onClick={savePlan}
              disabled={saving}
              className="bg-palette-gold text-palette-navy hover:bg-palette-gold/90 font-semibold shadow-sm hover:shadow-md transition-all"
            >
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Saving...
                </>
              ) : (
                <>
                  <Save className="h-4 w-4 mr-2" />
                  Save Changes
                </>
              )}
            </Button>
          </div>
        </div>
      </div>

      <div className="space-y-1">
        {/* Campaign Goals - First Row */}
        <Card className="border-0 shadow-none">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-lg">
              <Target className="h-5 w-5 text-blue-500" />
              Campaign Goals
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0">
            <div className="flex flex-wrap gap-2">
              {campaign?.settings?.contentPurpose && Array.isArray(campaign.settings.contentPurpose) && campaign.settings.contentPurpose.length > 0 ? (
                campaign.settings.contentPurpose.map((purpose, index) => (
                  <span
                    key={index}
                    className="px-3 py-1.5 bg-blue-50 text-blue-700 rounded-full text-sm font-medium border border-blue-200"
                  >
                    {purpose}
                  </span>
                ))
              ) : campaign?.settings?.contentPurpose && typeof campaign.settings.contentPurpose === 'string' ? (
                <span className="px-3 py-1.5 bg-blue-50 text-blue-700 rounded-full text-sm font-medium border border-blue-200">
                  {campaign.settings.contentPurpose}
                </span>
              ) : (
                <span className="text-sm text-gray-500 italic">No campaign goals specified</span>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Campaign Strategy - Second Row */}
        <Card className="border-0 shadow-none">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-lg">
              <Sparkles className="h-5 w-5 text-yellow-500" />
              Campaign Strategy
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0">
            <Textarea
              value={plan.strategy}
              onChange={(e) => setPlan({ ...plan, strategy: e.target.value })}
              className="min-h-[120px] text-sm leading-relaxed resize-none border-gray-200 bg-white/60 focus:border-palette-gold focus:ring-palette-gold/20"
              placeholder="Describe your campaign strategy and approach..."
            />
          </CardContent>
        </Card>

        {/* Calendar View - Third Row */}
        <ScheduleOverviewCalendar
          posts={scheduledPosts.filter(p => p.workspaceId === workspaceId)}
          plannedPosts={plan.posts}
          campaigns={campaigns.filter(c => c.workspaceId === workspaceId)}
          campaignId={campaignId}
        />

        {/* Post Typology Summary */}
        {(() => {
          // Calculate typology summaries
          const structureCounts: Record<string, number> = {}
          const themeCounts: Record<string, number> = {}
          const purposeCounts: Record<string, number> = {}
          const toneCounts: Record<string, number> = {}
          const platformCounts: Record<string, number> = {}
          
          plan.posts.forEach(post => {
            // Count structures
            const structure = post.postStructure || 'Unknown'
            structureCounts[structure] = (structureCounts[structure] || 0) + 1
            
            // Count themes
            const theme = post.theme || 'Unknown'
            themeCounts[theme] = (themeCounts[theme] || 0) + 1
            
            // Count purposes
            const purpose = post.primaryPurpose || 'Unknown'
            purposeCounts[purpose] = (purposeCounts[purpose] || 0) + 1
            
            // Count tones
            const tone = post.toneOfVoice || 'Unknown'
            toneCounts[tone] = (toneCounts[tone] || 0) + 1
            
            // Count platforms
            if (Array.isArray(post.platforms)) {
              post.platforms.forEach(platform => {
                platformCounts[platform] = (platformCounts[platform] || 0) + 1
              })
            }
          })
          
          return (
            <div className="rounded-lg p-4">
              <h3 className="text-sm font-semibold text-gray-700 mb-3">Post Typology Summary</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {/* Structure Summary */}
                <div>
                  <h4 className="text-xs font-medium text-gray-600 mb-2">Structure</h4>
                  <div className="flex flex-wrap gap-1.5">
                    {Object.entries(structureCounts).map(([structure, count]) => (
                      <span
                        key={structure}
                        className="px-2 py-1 bg-purple-50 text-purple-700 rounded text-xs font-medium border border-purple-200"
                      >
                        {structure} ({count})
                      </span>
                    ))}
                  </div>
                </div>
                
                {/* Theme Summary */}
                <div>
                  <h4 className="text-xs font-medium text-gray-600 mb-2">Theme</h4>
                  <div className="flex flex-wrap gap-1.5">
                    {Object.entries(themeCounts).map(([theme, count]) => (
                      <span
                        key={theme}
                        className="px-2 py-1 bg-green-50 text-green-700 rounded text-xs font-medium border border-green-200"
                      >
                        {theme} ({count})
                      </span>
                    ))}
                  </div>
                </div>
                
                {/* Purpose Summary */}
                <div>
                  <h4 className="text-xs font-medium text-gray-600 mb-2">Purpose</h4>
                  <div className="flex flex-wrap gap-1.5">
                    {Object.entries(purposeCounts).map(([purpose, count]) => (
                      <span
                        key={purpose}
                        className="px-2 py-1 bg-blue-50 text-blue-700 rounded text-xs font-medium border border-blue-200"
                      >
                        {purpose} ({count})
                      </span>
                    ))}
                  </div>
                </div>
                
                {/* Tone Summary */}
                <div>
                  <h4 className="text-xs font-medium text-gray-600 mb-2">Tone</h4>
                  <div className="flex flex-wrap gap-1.5">
                    {Object.entries(toneCounts).map(([tone, count]) => (
                      <span
                        key={tone}
                        className="px-2 py-1 bg-orange-50 text-orange-700 rounded text-xs font-medium border border-orange-200"
                      >
                        {tone} ({count})
                      </span>
                    ))}
                  </div>
                </div>
                
                {/* Platform Summary */}
                <div>
                  <h4 className="text-xs font-medium text-gray-600 mb-2">Platforms</h4>
                  <div className="flex flex-wrap gap-1.5">
                    {Object.entries(platformCounts).map(([platform, count]) => {
                      const platformLabel = PLATFORM_OPTIONS.find(p => p.value === platform)?.label || platform
                      return (
                        <span
                          key={platform}
                          className="px-2 py-1 bg-indigo-50 text-indigo-700 rounded text-xs font-medium border border-indigo-200"
                        >
                          {platformLabel} ({count})
                        </span>
                      )
                    })}
                  </div>
                </div>
                
                {/* Format Summary */}
                <div>
                  <h4 className="text-xs font-medium text-gray-600 mb-2">Format</h4>
                  <div className="flex flex-wrap gap-1.5">
                    <span className="px-2 py-1 bg-gray-100 text-gray-700 rounded text-xs font-medium border border-gray-300">
                      Text ({plan.posts.length})
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )
        })()}

        {/* Planned Posts - Fourth Row */}
        <Card className="border-0 shadow-none">
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="flex items-center gap-2">
                  <Calendar className="h-5 w-5 text-blue-500" />
                  Planned Posts ({plan.posts.length})
                </CardTitle>
                <Button 
                  onClick={addPost} 
                  size="sm"
                  className="bg-palette-gold text-palette-navy hover:bg-palette-gold/90 font-semibold shadow-sm hover:shadow-md transition-all"
                >
                  <Plus className="h-4 w-4 mr-2" />
                  Add Post
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-2">
              {plan.posts.map((post, index) => (
                <Card key={index} className="border-gray-300 bg-white shadow-none">
                  <CardContent className="py-3 px-4">
                    {/* Header: Date, Time, Delete */}
                    <div className="flex items-center gap-2 mb-3 pb-3 border-b border-gray-200">
                      {/* Date chip or input */}
                      {editingDateTime && editingDateTime.postIndex === index && editingDateTime.field === 'date' ? (
                        <div className="relative">
                          <Calendar className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-600" />
                          <Input
                            type="date"
                            value={editDateTimeValue}
                            onChange={(e) => setEditDateTimeValue(e.target.value)}
                            onBlur={() => {
                              if (editDateTimeValue) {
                                const date = new Date(editDateTimeValue)
                                const time = post.suggestedTime ? post.suggestedTime.split(':') : ['09', '00']
                                date.setHours(parseInt(time[0]), parseInt(time[1]))
                                updatePost(index, { scheduledFor: date.toISOString() })
                              }
                              setEditingDateTime(null)
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && editDateTimeValue) {
                                const date = new Date(editDateTimeValue)
                                const time = post.suggestedTime ? post.suggestedTime.split(':') : ['09', '00']
                                date.setHours(parseInt(time[0]), parseInt(time[1]))
                                updatePost(index, { scheduledFor: date.toISOString() })
                                setEditingDateTime(null)
                              }
                              if (e.key === 'Escape') {
                                setEditingDateTime(null)
                              }
                            }}
                            className="hide-picker border-gray-300 bg-gray-100 h-7 text-xs w-auto rounded-full pl-7 pr-3 focus:ring-0 focus-visible:ring-0"
                            autoFocus
                          />
                        </div>
                      ) : (
                        <button
                          onClick={() => {
                            setEditDateTimeValue(new Date(post.scheduledFor).toISOString().split('T')[0])
                            setEditingDateTime({ postIndex: index, field: 'date' })
                          }}
                          className="flex items-center gap-2 text-sm rounded-full px-3 py-1 transition-colors border bg-gray-100 text-gray-700 border-gray-200 hover:bg-gray-200 hover:border-gray-300"
                          title="Click to edit date"
                        >
                          <Calendar className="h-4 w-4" />
                          <span>
                            {new Date(post.scheduledFor).toLocaleDateString('en-US', { 
                              weekday: 'short',
                              month: 'short', 
                              day: 'numeric',
                              year: 'numeric'
                            })}
                          </span>
                        </button>
                      )}

                      {/* Time chip or input */}
                      {editingDateTime && editingDateTime.postIndex === index && editingDateTime.field === 'time' ? (
                        <div className="relative">
                          <Clock className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-600" />
                          <Input
                            type="time"
                            value={editDateTimeValue}
                            onChange={(e) => setEditDateTimeValue(e.target.value)}
                            onBlur={() => {
                              if (editDateTimeValue) {
                                const date = new Date(post.scheduledFor)
                                const [hours, minutes] = editDateTimeValue.split(':')
                                date.setHours(parseInt(hours), parseInt(minutes))
                                updatePost(index, { 
                                  scheduledFor: date.toISOString(),
                                  suggestedTime: editDateTimeValue 
                                })
                              }
                              setEditingDateTime(null)
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && editDateTimeValue) {
                                const date = new Date(post.scheduledFor)
                                const [hours, minutes] = editDateTimeValue.split(':')
                                date.setHours(parseInt(hours), parseInt(minutes))
                                updatePost(index, { 
                                  scheduledFor: date.toISOString(),
                                  suggestedTime: editDateTimeValue 
                                })
                                setEditingDateTime(null)
                              }
                              if (e.key === 'Escape') {
                                setEditingDateTime(null)
                              }
                            }}
                            className="hide-picker border-gray-300 bg-gray-100 h-7 text-xs w-auto rounded-full pl-7 pr-3 focus:ring-0 focus-visible:ring-0"
                            autoFocus
                          />
                        </div>
                      ) : (
                        <button
                          onClick={() => {
                            setEditDateTimeValue(post.suggestedTime || '09:00')
                            setEditingDateTime({ postIndex: index, field: 'time' })
                          }}
                          className="flex items-center gap-2 text-sm rounded-full px-3 py-1 transition-colors border bg-gray-100 text-gray-700 border-gray-200 hover:bg-gray-200 hover:border-gray-300"
                          title="Click to edit time"
                        >
                          <Clock className="h-4 w-4" />
                          <span>
                            {new Date(post.scheduledFor).toLocaleTimeString('en-US', { 
                              hour: '2-digit', 
                              minute: '2-digit' 
                            })}
                          </span>
                        </button>
                      )}

                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => deletePost(index)}
                        className="bg-white hover:bg-gray-50 h-7 w-7 ml-auto border-0"
                      >
                        <Trash2 className="h-3.5 w-3.5 text-red-500" />
                      </Button>
                    </div>

                    {/* Grid Layout: 2 columns for better space utilization */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {/* Left Column */}
                      <div className="space-y-2.5">
                        {/* Structure */}
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-semibold text-gray-600 whitespace-nowrap min-w-[70px]">Structure:</span>
                          <Select
                            value={Array.isArray(post.postStructure) ? post.postStructure[0] || '' : post.postStructure || ''}
                            onValueChange={(value) => updatePost(index, { postStructure: value })}
                          >
                            <SelectTrigger className="flex-1 h-8 text-xs">
                              <SelectValue placeholder="Select structure..." />
                            </SelectTrigger>
                            <SelectContent>
                              {POST_STRUCTURE_OPTIONS.map(structure => (
                                <SelectItem key={structure} value={structure}>{structure}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>

                        {/* Format */}
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-semibold text-gray-600 whitespace-nowrap min-w-[70px]">Format:</span>
                          <MultiSelect
                            options={CONTENT_FORMAT_OPTIONS}
                            value={post.format}
                            onChange={(selected) => updatePost(index, { format: selected.slice(0, 2) })}
                            placeholder="Select formats..."
                            className="flex-1"
                            disabledOptions={DISABLED_CONTENT_FORMATS}
                          />
                        </div>

                        {/* Theme */}
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-semibold text-gray-600 whitespace-nowrap min-w-[70px]">Theme:</span>
                          <Select
                            value={Array.isArray(post.theme) ? post.theme[0] || '' : post.theme || ''}
                            onValueChange={(value) => updatePost(index, { theme: value })}
                          >
                            <SelectTrigger className="flex-1 h-8 text-xs">
                              <SelectValue placeholder="Select theme..." />
                            </SelectTrigger>
                            <SelectContent>
                              {CONTENT_THEME_OPTIONS.map(theme => (
                                <SelectItem key={theme} value={theme}>{theme}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>

                        {/* Length */}
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-semibold text-gray-600 whitespace-nowrap min-w-[70px]">Length:</span>
                          <Select
                            value={post.length}
                            onValueChange={(value) => updatePost(index, { length: value })}
                          >
                            <SelectTrigger className="flex-1 h-8 text-xs">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {CONTENT_LENGTH_OPTIONS.map(length => (
                                <SelectItem key={length} value={length}>{length}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      </div>

                      {/* Right Column */}
                      <div className="space-y-2.5">
                        {/* Platforms */}
                        <div className="flex items-start gap-2">
                          <span className="text-[10px] font-semibold text-gray-600 whitespace-nowrap min-w-[70px] pt-2">Platforms:</span>
                          <div className="flex flex-wrap gap-1.5 flex-1">
                            {PLATFORM_OPTIONS.map(platform => {
                              const Icon = platform.icon
                              const isSelected = post.platforms.includes(platform.value)
                              return (
                                <button
                                  key={platform.value}
                                  type="button"
                                  onClick={() => {
                                    const platforms = isSelected
                                      ? post.platforms.filter(p => p !== platform.value)
                                      : [...post.platforms, platform.value]
                                    updatePost(index, { platforms })
                                  }}
                                  className={`flex items-center gap-1 px-2 py-1 rounded-md border text-[10px] font-medium transition ${
                                    isSelected
                                      ? 'bg-blue-50 border-blue-500 text-blue-700 shadow-sm'
                                      : 'bg-white border-gray-200 text-gray-700 hover:border-gray-300 hover:bg-gray-50'
                                  }`}
                                >
                                  <Icon className="h-3 w-3" />
                                  <span>{platform.label}</span>
                                </button>
                              )
                            })}
                          </div>
                        </div>

                        {/* Purpose */}
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-semibold text-gray-600 whitespace-nowrap min-w-[70px]">Purpose:</span>
                          <Select
                            value={Array.isArray(post.primaryPurpose) ? post.primaryPurpose[0] || '' : post.primaryPurpose || ''}
                            onValueChange={(value) => updatePost(index, { primaryPurpose: value })}
                          >
                            <SelectTrigger className="flex-1 h-8 text-xs">
                              <SelectValue placeholder="Select purpose..." />
                            </SelectTrigger>
                            <SelectContent>
                              {CONTENT_PURPOSE_OPTIONS.map(purpose => (
                                <SelectItem key={purpose} value={purpose}>{purpose}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>

                        {/* Tone */}
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-semibold text-gray-600 whitespace-nowrap min-w-[70px]">Tone:</span>
                          <Select
                            value={Array.isArray(post.toneOfVoice) ? post.toneOfVoice[0] || '' : post.toneOfVoice || ''}
                            onValueChange={(value) => updatePost(index, { toneOfVoice: value })}
                          >
                            <SelectTrigger className="flex-1 h-8 text-xs">
                              <SelectValue placeholder="Select tone..." />
                            </SelectTrigger>
                            <SelectContent>
                              {TONE_OPTIONS.map(tone => (
                                <SelectItem key={tone} value={tone}>{tone}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>

                        {/* Audience - Full width in right column */}
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-semibold text-gray-600 whitespace-nowrap min-w-[70px]">Audience:</span>
                          <Input
                            value={post.targetAudience.join(', ')}
                            onChange={(e) => {
                              const audiences = e.target.value.split(',').map(a => a.trim()).filter(a => a)
                              updatePost(index, { targetAudience: audiences })
                            }}
                            placeholder="Enter audience segments..."
                            className="flex-1 h-8 text-xs border-gray-300"
                          />
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </CardContent>
          </Card>
      </div>

      {/* Fixed Action Button */}
      <FixedActionButton
        onClick={approveAndGenerate}
        disabled={saving || plan.posts.length === 0}
        loading={saving}
        icon={<CheckCheck className="h-6 w-6" />}
        title="Approve plan and generate posts"
      >
        {saving ? 'Processing...' : `Approve Plan & Generate Posts (${plan.posts.length})`}
      </FixedActionButton>

      {/* Generating Posts Modal */}
      <CampaignGenerationOverlay
        open={generatingPosts}
        totalPosts={plan.posts.length}
        currentCount={generationProgress.current}
        message={`Generating post ${generationProgress.current + 1} of ${generationProgress.total}...`}
      />
    </div>
  )
}

