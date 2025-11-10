'use client'

import React, { useState, useEffect } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { 
  ArrowLeft, 
  Calendar,
  Edit,
  Save,
  Sparkles,
  CheckCheck,
  Loader2,
  Plus,
  Trash2,
  Clock,
  ChevronLeft,
  ChevronRight,
  Twitter,
  Linkedin,
  Facebook,
  AtSign
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { renderBoldText } from '@/lib/utils'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { PostHoverPreviewWrapper } from '@/components/posts/post-hover-preview'
import { ScheduledPost, Campaign } from '@/types/database'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { FixedActionButton } from '@/components/ui/fixed-action-button'
import { Badge } from '@/components/ui/badge'

interface PlannedPost {
  scheduledFor: string
  contentFormat: string
  platforms: string[]
  suggestedTime?: string
  description?: string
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
    <Card className={`border-0 bg-palette-cream ${className}`}>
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

const CONTENT_FORMAT_OPTIONS = [
  'Educational',
  'Promotional',
  'Behind the Scenes',
  'User Testimonial',
  'Product Feature',
  'Industry Insight',
  'Question/Engagement',
  'Storytelling',
  'Announcement',
  'Tips & Tricks',
  'Case Study',
  'General',
]

export default function CampaignPlanPage() {
  const params = useParams()
  const router = useRouter()
  const workspaceId = params.workspaceId as string
  const campaignId = params.campaignId as string
  
  const { campaigns, scheduledPosts } = useWorkspace()
  const { user } = useAuth()
  
  const [loading, setLoading] = useState(true)
  const [generating, setGenerating] = useState(false)
  const [saving, setSaving] = useState(false)
  const [plan, setPlan] = useState<CampaignPlan | null>(null)
  const [editingIndex, setEditingIndex] = useState<number | null>(null)
  const [campaign, setCampaign] = useState<Campaign | null>(null)

  // Find campaign
  useEffect(() => {
    const foundCampaign = campaigns.find(c => c.id === campaignId)
    if (foundCampaign) {
      setCampaign(foundCampaign)
    } else {
      router.push(`/workspace/${workspaceId}/campaigns`)
    }
  }, [campaigns, campaignId, workspaceId, router])

  const generatePlan = React.useCallback(async () => {
    if (!campaign || !user) return

    try {
      setGenerating(true)
      
      // Get platforms from plan if it exists, otherwise default
      const platforms = plan?.posts?.[0]?.platforms || ['x', 'linkedin']
      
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
      setPlan(data.plan)
      toast.success('Campaign plan generated successfully')
    } catch (error) {
      console.error('Error generating plan:', error)
      toast.error(error instanceof Error ? error.message : 'Failed to generate campaign plan')
    } finally {
      setGenerating(false)
      setLoading(false)
    }
  }, [campaign, campaignId, user, workspaceId, plan])

  // Load or generate plan
  useEffect(() => {
    if (!campaign || !user) return

    const loadPlan = async () => {
      try {
        setLoading(true)
        
        // Try to load existing plan
        const response = await fetch(`/api/campaigns/${campaignId}/plan`)
        if (response.ok) {
          const data = await response.json()
          if (data.plan) {
            setPlan(data.plan)
            setLoading(false)
            return
          }
        }

        // If no plan exists, generate one
        if (campaign.postFrequency) {
          await generatePlan()
        } else {
          setLoading(false)
        }
      } catch (error) {
        console.error('Error loading plan:', error)
        toast.error('Failed to load campaign plan')
        setLoading(false)
      }
    }

    loadPlan()
  }, [campaign, campaignId, user, generatePlan])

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
    updatedPosts[index] = { ...updatedPosts[index], ...updates }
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
      contentFormat: 'General',
      platforms: ['x'],
      suggestedTime: '09:00',
      description: '',
    }
    
    setPlan({ ...plan, posts: [...plan.posts, newPost], estimatedPosts: plan.posts.length + 1 })
  }

  const approveAndGenerate = async () => {
    if (!plan || !user || !campaign) return

    try {
      setSaving(true)
      
      // Save plan first
      await savePlan()
      
      // Generate posts based on the plan
      const platforms = plan.posts[0]?.platforms || ['x']
      
      const response = await fetch(`/api/campaigns/${campaignId}/generate-posts`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          userId: user.uid,
          workspaceId,
          platforms: platforms,
          planPosts: plan.posts, // Pass the plan to use for scheduling
        }),
      })

      if (!response.ok) {
        const error = await response.json()
        throw new Error(error.error || 'Failed to generate posts')
      }

      toast.success('Posts generated successfully!')
      
      // Redirect to review page
      router.push(`/workspace/${workspaceId}/campaigns/${campaignId}/review`)
    } catch (error) {
      console.error('Error approving plan:', error)
      toast.error(error instanceof Error ? error.message : 'Failed to approve plan')
    } finally {
      setSaving(false)
    }
  }

  if (loading || generating) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-palette-cream">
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

  const platformConfig: Record<string, { icon: React.ElementType; color: string; bgColor: string; name: string }> = {
    x: { icon: Twitter, color: 'text-white', bgColor: 'bg-black', name: 'X' },
    linkedin: { icon: Linkedin, color: 'text-white', bgColor: 'bg-[#0A66C2]', name: 'LinkedIn' },
    facebook: { icon: Facebook, color: 'text-white', bgColor: 'bg-[#1877F2]', name: 'Facebook' },
    threads: { icon: AtSign, color: 'text-white', bgColor: 'bg-black', name: 'Threads' }
  }

  return (
    <div className="container mx-auto px-4 py-8 max-w-7xl">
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
              variant="outline"
              onClick={generatePlan}
              disabled={generating}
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

      <div className="space-y-6">
        {/* Campaign Strategy - First Row */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-yellow-500" />
              Campaign Strategy
            </CardTitle>
          </CardHeader>
          <CardContent>
            <Textarea
              value={plan.strategy}
              onChange={(e) => setPlan({ ...plan, strategy: e.target.value })}
              className="min-h-[100px]"
              placeholder="Campaign strategy description..."
            />
          </CardContent>
        </Card>

        {/* Calendar View - Second Row */}
        <ScheduleOverviewCalendar
          posts={scheduledPosts.filter(p => p.workspaceId === workspaceId)}
          plannedPosts={plan.posts}
          campaigns={campaigns.filter(c => c.workspaceId === workspaceId)}
          campaignId={campaignId}
        />

        {/* Planned Posts - Third Row */}
        <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="flex items-center gap-2">
                  <Calendar className="h-5 w-5 text-blue-500" />
                  Planned Posts ({plan.posts.length})
                </CardTitle>
                <Button onClick={addPost} size="sm" variant="outline">
                  <Plus className="h-4 w-4 mr-2" />
                  Add Post
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {plan.posts.map((post, index) => (
                <Card key={index} className="border-gray-300 bg-white">
                  <CardContent className="py-4">
                    {editingIndex === index ? (
                      <div className="space-y-4">
                        <div className="grid grid-cols-2 gap-4">
                          <div>
                            <Label>Date & Time</Label>
                            <div className="flex gap-2">
                              <Input
                                type="date"
                                value={new Date(post.scheduledFor).toISOString().split('T')[0]}
                                onChange={(e) => {
                                  const date = new Date(e.target.value)
                                  const time = post.suggestedTime ? post.suggestedTime.split(':') : ['09', '00']
                                  date.setHours(parseInt(time[0]), parseInt(time[1]))
                                  updatePost(index, { scheduledFor: date.toISOString() })
                                }}
                              />
                              <Input
                                type="time"
                                value={post.suggestedTime || '09:00'}
                                onChange={(e) => {
                                  const date = new Date(post.scheduledFor)
                                  const [hours, minutes] = e.target.value.split(':')
                                  date.setHours(parseInt(hours), parseInt(minutes))
                                  updatePost(index, { 
                                    scheduledFor: date.toISOString(),
                                    suggestedTime: e.target.value 
                                  })
                                }}
                              />
                            </div>
                          </div>
                          <div>
                            <Label>Content Format</Label>
                            <Select
                              value={post.contentFormat}
                              onValueChange={(value) => updatePost(index, { contentFormat: value })}
                            >
                              <SelectTrigger>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {CONTENT_FORMAT_OPTIONS.map(format => (
                                  <SelectItem key={format} value={format}>{format}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        </div>
                        <div>
                          <Label>Platforms</Label>
                          <div className="flex flex-wrap gap-2 mt-2">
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
                                  className={`flex items-center gap-2 px-3 py-2 rounded-lg border transition ${
                                    isSelected
                                      ? 'bg-blue-50 border-blue-500 text-blue-700'
                                      : 'bg-white border-gray-200 text-gray-700 hover:border-gray-300'
                                  }`}
                                >
                                  <Icon className="h-4 w-4" />
                                  <span className="text-sm">{platform.label}</span>
                                </button>
                              )
                            })}
                          </div>
                        </div>
                        <div>
                          <Label>Description</Label>
                          <Textarea
                            value={post.description || ''}
                            onChange={(e) => updatePost(index, { description: e.target.value })}
                            placeholder="What should this post be about?"
                            className="min-h-[80px]"
                          />
                        </div>
                        <div className="flex justify-end gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setEditingIndex(null)}
                          >
                            Cancel
                          </Button>
                          <Button
                            size="sm"
                            onClick={() => setEditingIndex(null)}
                          >
                            Save
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-start gap-4">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between mb-3">
                            <div className="flex items-center gap-2">
                              <button
                                className="flex items-center gap-2 text-sm rounded-full px-3 py-1 transition-colors border bg-gray-100 text-gray-700 border-gray-200 hover:bg-gray-200 hover:border-gray-300"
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
                              <button
                                className="flex items-center gap-2 text-sm rounded-full px-3 py-1 transition-colors border bg-gray-100 text-gray-700 border-gray-200 hover:bg-gray-200 hover:border-gray-300"
                              >
                                <Clock className="h-4 w-4" />
                                <span>
                                  {post.suggestedTime || new Date(post.scheduledFor).toLocaleTimeString('en-US', { 
                                    hour: '2-digit', 
                                    minute: '2-digit' 
                                  })}
                                </span>
                              </button>
                              <Badge variant="outline" className="ml-2">{post.contentFormat}</Badge>
                            </div>
                            
                            <div className="flex gap-2">
                              <TooltipProvider delayDuration={300}>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <Button
                                      size="icon"
                                      variant="outline"
                                      onClick={() => setEditingIndex(index)}
                                      className="border-gray-300 bg-white hover:bg-gray-50 h-9 w-9"
                                    >
                                      <Edit className="h-5 w-5" />
                                    </Button>
                                  </TooltipTrigger>
                                  <TooltipContent className="bg-gray-800 text-white">
                                    <p>Edit</p>
                                  </TooltipContent>
                                </Tooltip>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <Button
                                      size="icon"
                                      variant="outline"
                                      onClick={() => deletePost(index)}
                                      className="border-gray-300 bg-white hover:bg-gray-50 h-9 w-9"
                                    >
                                      <Trash2 className="h-5 w-5 text-red-500" />
                                    </Button>
                                  </TooltipTrigger>
                                  <TooltipContent className="bg-gray-800 text-white">
                                    <p>Delete</p>
                                  </TooltipContent>
                                </Tooltip>
                              </TooltipProvider>
                            </div>
                          </div>
                          
                          {post.description && (
                            <p className="mb-3 text-palette-navy whitespace-pre-wrap">
                              {renderBoldText(post.description)}
                            </p>
                          )}
                          <div className="flex items-center gap-2">
                            {post.platforms.map((platform) => {
                              const config = platformConfig[platform]
                              if (!config) return null
                              const Icon = config.icon
                              return (
                                <div
                                  key={platform}
                                  className={`w-7 h-7 rounded-md flex items-center justify-center ${config.bgColor} ${config.color}`}
                                  title={config.name}
                                >
                                  <Icon className="h-4 w-4" />
                                </div>
                              )
                            })}
                          </div>
                        </div>
                      </div>
                    )}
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
    </div>
  )
}

