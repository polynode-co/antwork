'use client'

import React, { useState, useEffect } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { 
  ArrowLeft, 
  Calendar,
  CheckCheck,
  Loader2,
  Sparkles,
  CheckCircle2,
  XCircle,
  FileText,
  Layout,
  Palette,
  MessageSquare,
  Users,
  Hash,
  Target,
  Clock,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { CampaignPostsSidebar } from '@/components/workspace/campaign-posts-sidebar'
import { CampaignGenerationOverlay } from '@/components/ui/campaign-generation-overlay'
import { ScheduledPost, Campaign } from '@/types/database'

interface PlannedPost {
  scheduledFor: string
  suggestedTime: string
  postStructure: string
  format: string[]
  theme: string
  platforms: string[]
  length: string
  targetAudience: string[]
  primaryPurpose: string
  toneOfVoice: string
  includeHashtags?: boolean
}

interface CampaignPlan {
  description: string
  posts: PlannedPost[]
  estimatedPosts: number
}

export default function PlanReviewPage() {
  const params = useParams()
  const router = useRouter()
  const workspaceId = params.workspaceId as string
  const campaignId = params.campaignId as string
  
  const { campaigns, scheduledPosts, loading: workspaceLoading } = useWorkspace()
  const { user } = useAuth()
  
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [plan, setPlan] = useState<CampaignPlan | null>(null)
  const [campaign, setCampaign] = useState<Campaign | null>(null)
  const [planApproved, setPlanApproved] = useState(false)
  const [postDecisions, setPostDecisions] = useState<Map<number, 'accept' | 'discard'>>(new Map())
  const [generatingPosts, setGeneratingPosts] = useState(false)
  const [generationProgress, setGenerationProgress] = useState({ current: 0, total: 0 })
  const [selectedPostIndex, setSelectedPostIndex] = React.useState<number | null>(null)
  const [currentView, setCurrentView] = React.useState<'summary' | 'calendar' | 'post'>('summary')

  // Find campaign
  useEffect(() => {
    if (workspaceLoading) {
      setLoading(true)
      return
    }

    const foundCampaign = campaigns.find(c => c.id === campaignId)
    if (foundCampaign) {
      setCampaign(foundCampaign)
    } else if (campaigns.length > 0) {
      router.push(`/workspace/${workspaceId}/campaigns`)
    }
  }, [campaignId, workspaceId, campaigns, workspaceLoading, router])

  // Load plan
  useEffect(() => {
    if (workspaceLoading || !campaign || !user) {
      setLoading(true)
      return
    }

    const loadPlan = async () => {
      try {
        setLoading(true)
        
        const response = await fetch(`/api/campaigns/${campaignId}/plan`)
        if (response.status === 403) {
          setPlanApproved(true)
          setLoading(false)
          return
        }
        if (response.ok) {
          const data = await response.json()
          if (data.plan) {
            const normalizedPlan = {
              ...data.plan,
              description: data.plan.description || data.plan.strategy || '',
              posts: data.plan.posts.map((post: any) => ({
                ...post,
                postStructure: Array.isArray(post.postStructure) ? post.postStructure[0] || '' : post.postStructure || '',
                theme: Array.isArray(post.theme) ? post.theme[0] || '' : post.theme || '',
                primaryPurpose: Array.isArray(post.primaryPurpose) ? post.primaryPurpose[0] || '' : post.primaryPurpose || '',
                toneOfVoice: Array.isArray(post.toneOfVoice) ? post.toneOfVoice[0] || '' : post.toneOfVoice || '',
                includeHashtags: typeof post.includeHashtags === 'boolean' ? post.includeHashtags : undefined,
              }))
            }
            setPlan(normalizedPlan)
            
            // Load saved postDecisions
            const decisionsMap = new Map<number, 'accept' | 'discard'>()
            if (data.postDecisions && normalizedPlan.posts && normalizedPlan.posts.length > 0) {
              const postDecisionsObj = typeof data.postDecisions === 'object' && data.postDecisions !== null
                ? data.postDecisions
                : {}
              
              Object.entries(postDecisionsObj).forEach(([indexStr, decision]) => {
                if (!decision || typeof decision !== 'string') return
                const index = parseInt(indexStr, 10)
                if (Number.isInteger(index) && index >= 0 && index < normalizedPlan.posts.length && (decision === 'accept' || decision === 'discard')) {
                  decisionsMap.set(index, decision as 'accept' | 'discard')
                }
              })
            }
            setPostDecisions(decisionsMap)
          }
        } else {
          toast.error('Failed to load plan')
        }
      } catch (error) {
        console.error('Error loading plan:', error)
        toast.error('Failed to load plan')
      } finally {
        setLoading(false)
      }
    }

    loadPlan()
  }, [campaignId, campaign, user, workspaceLoading])

  const areAllPostsResolved = (): boolean => {
    if (!plan || plan.posts.length === 0) return false
    return plan.posts.every((_, index) => {
      const decision = postDecisions.get(index)
      return decision === 'accept' || decision === 'discard'
    })
  }

  const isPlanValid = (): boolean => {
    if (!plan || plan.posts.length === 0) return false
    
    return plan.posts.every(post => {
      const getStringValue = (value: string | string[] | undefined): string => {
        if (!value) return ''
        if (Array.isArray(value)) return value[0] || ''
        return value
      }
      
      const structureValue = getStringValue(post.postStructure)
      const hasStructure = structureValue.trim() !== ''
      
      const hasFormat = Array.isArray(post.format) && post.format.length > 0 && post.format.some(f => f && f.trim() !== '')
      
      const themeValue = getStringValue(post.theme)
      const hasTheme = themeValue.trim() !== ''
      
      const hasPlatforms = Array.isArray(post.platforms) && post.platforms.length > 0 && post.platforms.some(p => p && p.trim() !== '')
      
      const hasLength = post.length && typeof post.length === 'string' && post.length.trim() !== ''
      
      const hasAudience = Array.isArray(post.targetAudience) && post.targetAudience.length > 0 && post.targetAudience.some(a => a && a.trim() !== '')
      
      const purposeValue = getStringValue(post.primaryPurpose)
      const hasPurpose = purposeValue.trim() !== ''
      
      const toneValue = getStringValue(post.toneOfVoice)
      const hasTone = toneValue.trim() !== ''
      
      const hasScheduledFor = post.scheduledFor && typeof post.scheduledFor === 'string' && post.scheduledFor.trim() !== ''
      
      const hasSuggestedTime = post.suggestedTime && typeof post.suggestedTime === 'string' && post.suggestedTime.trim() !== ''
      
      return hasStructure && hasFormat && hasTheme && hasPlatforms && hasLength && hasAudience && hasPurpose && hasTone && hasScheduledFor && hasSuggestedTime
    })
  }

  const approveAndGenerate = async () => {
    if (!plan || !user || !campaign) return

    try {
      setSaving(true)
      setGeneratingPosts(true)
      
      const acceptedPosts = plan.posts
        .map((planPost, index) => ({ planPost, index }))
        .filter(({ index }) => postDecisions.get(index) === 'accept')
      
      if (acceptedPosts.length === 0) {
        toast.error('No posts to generate. Please accept at least one post.')
        setSaving(false)
        setGeneratingPosts(false)
        return
      }
      
      setGenerationProgress({ current: 0, total: acceptedPosts.length })
      
      // Save plan with decisions first
      await fetch(`/api/campaigns/${campaignId}/plan`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          plan: {
            description: plan.description,
            posts: plan.posts,
            estimatedPosts: plan.posts.length,
          },
          postDecisions: Object.fromEntries(postDecisions),
        }),
      })
      
      // Mark plan as approved
      await fetch(`/api/campaigns/${campaignId}/plan/approve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
      })
      
      const progressRef = { completed: 0, success: 0, errors: 0 }
      const errors: string[] = []

      const generationPromises = acceptedPosts.map(async ({ planPost, index }) => {
        try {
          const scheduledDate = new Date(planPost.scheduledFor)
          const [hours, minutes] = planPost.suggestedTime.split(':').map(Number)
          scheduledDate.setHours(hours || 9, minutes || 0, 0, 0)

          const response = await fetch(`/api/campaigns/${campaignId}/generate-post`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              planDetails: {
                scheduledFor: scheduledDate.toISOString(),
                postStructure: planPost.postStructure,
                format: planPost.format,
                theme: planPost.theme,
                platforms: planPost.platforms,
                length: planPost.length,
                targetAudience: planPost.targetAudience,
                primaryPurpose: planPost.primaryPurpose,
                toneOfVoice: planPost.toneOfVoice,
                includeHashtags: planPost.includeHashtags,
              },
            }),
          })

          if (!response.ok) {
            const errorData = await response.json()
            throw new Error(errorData.error || 'Failed to generate post')
          }

          progressRef.completed++
          progressRef.success++
          setGenerationProgress({ current: progressRef.completed, total: acceptedPosts.length })
        } catch (error) {
          progressRef.completed++
          progressRef.errors++
          const errorMsg = error instanceof Error ? error.message : 'Unknown error'
          errors.push(`Post ${index + 1}: ${errorMsg}`)
          setGenerationProgress({ current: progressRef.completed, total: acceptedPosts.length })
        }
      })

      await Promise.all(generationPromises)

      if (progressRef.errors > 0) {
        toast.error(`Generated ${progressRef.success} posts, but ${progressRef.errors} failed. Check console for details.`)
        console.error('Generation errors:', errors)
      } else {
        toast.success(`Successfully generated ${progressRef.success} posts!`)
      }

      // Redirect to review page to review the generated posts
      router.push(`/workspace/${workspaceId}/campaigns/${campaignId}/review`)
    } catch (error) {
      console.error('Error approving plan:', error)
      toast.error('Failed to approve plan')
      setSaving(false)
      setGeneratingPosts(false)
    }
  }

  const handleAcceptPost = (index: number) => {
    const newDecisions = new Map(postDecisions)
    newDecisions.set(index, 'accept')
    setPostDecisions(newDecisions)
  }

  const handleDiscardPost = (index: number) => {
    const newDecisions = new Map(postDecisions)
    newDecisions.set(index, 'discard')
    setPostDecisions(newDecisions)
  }

  const handleClearDecision = (index: number) => {
    const newDecisions = new Map(postDecisions)
    newDecisions.delete(index)
    setPostDecisions(newDecisions)
  }

  const handlePostSelect = (postId: string | null) => {
    if (postId && postId.startsWith('planned-')) {
      const index = parseInt(postId.split('-')[1] || '0', 10)
      setSelectedPostIndex(index)
      setCurrentView('post')
    } else {
      setSelectedPostIndex(null)
    }
  }

  const handleCalendarSelect = () => {
    setSelectedPostIndex(null)
    setCurrentView('calendar')
  }

  const handleViewChange = (view: 'summary' | 'calendar' | 'post') => {
    setCurrentView(view)
    if (view !== 'post') {
      setSelectedPostIndex(null)
    }
  }

  // Convert plan posts to sidebar format
  const plannedPostsForSidebar = plan?.posts.map((post, index) => ({
    id: `planned-${index}`,
    campaignId,
    content: { text: `Post ${index + 1}: ${post.theme || 'Untitled'}` },
    scheduledFor: new Date(post.scheduledFor),
    platforms: post.platforms || [],
    status: 'draft' as const,
  })) || []

  // Create sidebar decisions map
  const sidebarDecisions = new Map<string, 'approve' | 'draft' | 'discard'>()
  postDecisions.forEach((decision, index) => {
    if (decision === 'accept') {
      sidebarDecisions.set(`planned-${index}`, 'approve')
    } else if (decision === 'discard') {
      sidebarDecisions.set(`planned-${index}`, 'discard')
    }
  })

  if (planApproved) {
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
            <div className="text-center space-y-4">
              <h2 className="text-2xl font-bold text-palette-navy">Plan Already Approved</h2>
              <p className="text-gray-600">
                This campaign plan has already been approved and posts have been generated.
              </p>
              <Button
                onClick={() => router.push(`/workspace/${workspaceId}/campaigns/${campaignId}/review`)}
                className="bg-palette-gold text-palette-navy hover:bg-palette-gold/90"
              >
                Review Generated Posts
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    )
  }

  if (loading || workspaceLoading || !campaign) {
    return <BrandedLoading message="Loading plan review..." />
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
            <div className="text-center space-y-4">
              <h2 className="text-2xl font-bold text-palette-navy">Plan Not Found</h2>
              <p className="text-gray-600">
                No plan found for this campaign. Please create a plan first.
              </p>
              <Button
                onClick={() => router.push(`/workspace/${workspaceId}/campaigns/${campaignId}/plan`)}
                className="bg-palette-gold text-palette-navy hover:bg-palette-gold/90"
              >
                Create Plan
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="flex h-screen bg-palette-cream overflow-hidden">
      {/* Sidebar */}
      <CampaignPostsSidebar
        posts={plannedPostsForSidebar as Partial<ScheduledPost>[] as ScheduledPost[]}
        selectedPostId={selectedPostIndex !== null ? `planned-${selectedPostIndex}` : null}
        onPostSelect={handlePostSelect}
        onCalendarSelect={handleCalendarSelect}
        showCalendar={true}
        title="Plan Review"
        subtitle={`${campaign?.name || 'Campaign'} • ${plan?.posts?.length || 0} planned posts`}
        showNavigation={true}
        currentView={currentView}
        onViewChange={handleViewChange}
        onBack={() => router.push(`/workspace/${workspaceId}/campaigns/${campaignId}/plan`)}
        backLabel="Back to Plan"
        reviewDecisions={sidebarDecisions}
      />

      {/* Main Content */}
      <div className="flex-1 overflow-auto">
        <div className="container mx-auto px-4 py-8 pb-32 max-w-7xl">
          {/* Header */}
          <div className="mb-6">
            <div className="flex items-center justify-between">
              <div>
                <h1 className="text-3xl font-bold text-palette-navy mb-2">Review Campaign Plan</h1>
                <p className="text-gray-600">{campaign.name}</p>
              </div>
            </div>
          </div>

          {/* Plan Description */}
          {plan.description && (
            <Card className="mb-6 border border-gray-300">
              <CardHeader>
                <CardTitle className="text-lg flex items-center gap-2">
                  <FileText className="h-5 w-5" />
                  Campaign Strategy
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-gray-700 whitespace-pre-wrap">{plan.description}</p>
              </CardContent>
            </Card>
          )}

          {/* Posts List */}
          {currentView === 'summary' && (
            <div className="space-y-4">
              <h2 className="text-xl font-semibold text-palette-navy mb-4">
                Planned Posts ({plan.posts.length})
              </h2>
              {plan.posts.map((post, index) => {
                const decision = postDecisions.get(index)
                const scheduledDate = new Date(post.scheduledFor)
                const [hours, minutes] = post.suggestedTime.split(':').map(Number)
                scheduledDate.setHours(hours || 9, minutes || 0, 0, 0)

                return (
                  <Card key={index} className={`border-2 ${decision === 'accept' ? 'border-green-500' : decision === 'discard' ? 'border-red-500' : 'border-gray-300'}`}>
                    <CardContent className="pt-6">
                      <div className="flex items-start justify-between mb-4">
                        <div className="flex-1">
                          <div className="flex items-center gap-2 mb-2">
                            <span className="text-sm font-semibold text-palette-navy">Post {index + 1}</span>
                            {decision === 'accept' && (
                              <span className="text-xs bg-green-100 text-green-700 px-2 py-1 rounded">Accepted</span>
                            )}
                            {decision === 'discard' && (
                              <span className="text-xs bg-red-100 text-red-700 px-2 py-1 rounded">Discarded</span>
                            )}
                          </div>
                          <div className="text-sm text-gray-600">
                            {scheduledDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })} at {post.suggestedTime}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          {decision === 'accept' ? (
                            <>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => handleDiscardPost(index)}
                                className="text-red-600 hover:text-red-700"
                              >
                                <XCircle className="h-4 w-4 mr-1" />
                                Discard
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => handleClearDecision(index)}
                                className="text-gray-600 hover:text-gray-700"
                              >
                                Clear
                              </Button>
                            </>
                          ) : decision === 'discard' ? (
                            <>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => handleAcceptPost(index)}
                                className="text-green-600 hover:text-green-700"
                              >
                                <CheckCircle2 className="h-4 w-4 mr-1" />
                                Accept
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => handleClearDecision(index)}
                                className="text-gray-600 hover:text-gray-700"
                              >
                                Clear
                              </Button>
                            </>
                          ) : (
                            <>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => handleDiscardPost(index)}
                                className="text-red-600 hover:text-red-700"
                              >
                                <XCircle className="h-4 w-4 mr-1" />
                                Discard
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => handleAcceptPost(index)}
                                className="text-green-600 hover:text-green-700"
                              >
                                <CheckCircle2 className="h-4 w-4 mr-1" />
                                Accept
                              </Button>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 md:grid-cols-3 gap-4 text-sm">
                        <div>
                          <span className="font-semibold text-gray-700 flex items-center gap-1 mb-1">
                            <Layout className="h-3.5 w-3.5" />
                            Structure:
                          </span>
                          <span className="text-gray-600">{post.postStructure || 'N/A'}</span>
                        </div>
                        <div>
                          <span className="font-semibold text-gray-700 flex items-center gap-1 mb-1">
                            <FileText className="h-3.5 w-3.5" />
                            Format:
                          </span>
                          <span className="text-gray-600">{Array.isArray(post.format) ? post.format.join(', ') : post.format || 'N/A'}</span>
                        </div>
                        <div>
                          <span className="font-semibold text-gray-700 flex items-center gap-1 mb-1">
                            <Palette className="h-3.5 w-3.5" />
                            Theme:
                          </span>
                          <span className="text-gray-600">{post.theme || 'N/A'}</span>
                        </div>
                        <div>
                          <span className="font-semibold text-gray-700 flex items-center gap-1 mb-1">
                            <Target className="h-3.5 w-3.5" />
                            Purpose:
                          </span>
                          <span className="text-gray-600">{post.primaryPurpose || 'N/A'}</span>
                        </div>
                        <div>
                          <span className="font-semibold text-gray-700 flex items-center gap-1 mb-1">
                            <MessageSquare className="h-3.5 w-3.5" />
                            Tone:
                          </span>
                          <span className="text-gray-600">{post.toneOfVoice || 'N/A'}</span>
                        </div>
                        <div>
                          <span className="font-semibold text-gray-700 flex items-center gap-1 mb-1">
                            <FileText className="h-3.5 w-3.5" />
                            Length:
                          </span>
                          <span className="text-gray-600">{post.length || 'N/A'}</span>
                        </div>
                        <div>
                          <span className="font-semibold text-gray-700 flex items-center gap-1 mb-1">
                            <Users className="h-3.5 w-3.5" />
                            Audience:
                          </span>
                          <span className="text-gray-600">{Array.isArray(post.targetAudience) ? post.targetAudience.join(', ') : 'N/A'}</span>
                        </div>
                        <div>
                          <span className="font-semibold text-gray-700 flex items-center gap-1 mb-1">
                            <Hash className="h-3.5 w-3.5" />
                            Hashtags:
                          </span>
                          <span className="text-gray-600">{post.includeHashtags === true ? 'Yes' : post.includeHashtags === false ? 'No' : 'N/A'}</span>
                        </div>
                        <div>
                          <span className="font-semibold text-gray-700 flex items-center gap-1 mb-1">
                            <Clock className="h-3.5 w-3.5" />
                            Platforms:
                          </span>
                          <span className="text-gray-600">{Array.isArray(post.platforms) ? post.platforms.join(', ') : 'N/A'}</span>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                )
              })}
            </div>
          )}

          {/* Calendar View */}
          {currentView === 'calendar' && (
            <Card className="border border-gray-300">
              <CardHeader>
                <CardTitle className="text-lg flex items-center gap-2">
                  <Calendar className="h-5 w-5" />
                  Calendar View
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-gray-600">Calendar view coming soon...</p>
              </CardContent>
            </Card>
          )}

          {/* Post Detail View */}
          {currentView === 'post' && selectedPostIndex !== null && plan.posts[selectedPostIndex] && (
            <Card className="border border-gray-300">
              <CardHeader>
                <CardTitle className="text-lg">Post {selectedPostIndex + 1} Details</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-gray-600">Post detail view coming soon...</p>
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      {/* Fixed Action Button */}
      {areAllPostsResolved() && (
        <div className="fixed bottom-6 right-6 z-50">
          <Button
            onClick={approveAndGenerate}
            disabled={saving || plan.posts.length === 0 || !isPlanValid()}
            className="bg-palette-gold text-palette-navy hover:bg-palette-gold/90 font-semibold shadow-lg hover:shadow-xl transition-all h-12 px-6"
          >
            {saving ? (
              <>
                <Loader2 className="h-5 w-5 mr-2 animate-spin" />
                Processing...
              </>
            ) : (
              <>
                <CheckCheck className="h-5 w-5 mr-2" />
                Approve Plan & Generate Posts ({plan.posts.filter((_, index) => postDecisions.get(index) === 'accept').length})
              </>
            )}
          </Button>
        </div>
      )}

      {/* Generating Posts Modal */}
      <CampaignGenerationOverlay
        open={generatingPosts}
        totalPosts={plan.posts.filter((_, index) => postDecisions.get(index) === 'accept').length}
        currentCount={generationProgress.current}
        message={`Generating post ${generationProgress.current + 1} of ${generationProgress.total}...`}
      />
    </div>
  )
}

