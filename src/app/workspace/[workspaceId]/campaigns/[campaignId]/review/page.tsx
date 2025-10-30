'use client'

import React from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { 
  ArrowLeft, 
  Calendar,
  CheckCircle2,
  Edit,
  Twitter,
  Linkedin,
  Facebook,
  AtSign,
  Clock,
  Sparkles,
  CheckCheck,
  Eye,
  Loader2,
  XCircle,
  ChevronLeft,
  ChevronRight
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { ScheduledPost, Campaign } from '@/types/database'
import { Checkbox } from '@/components/ui/checkbox'
import { PostPreviewDialog } from '@/components/posts/post-preview-dialog'
import { Textarea } from '@/components/ui/textarea'
import { Input } from '@/components/ui/input'
import { renderBoldText } from '@/lib/utils'

// Small monthly calendar showing expected publish dates
function ScheduleOverviewCalendar({ posts, campaigns, campaignId, className = '', onOpenPost }: { posts: ScheduledPost[]; campaigns: Campaign[]; campaignId: string; className?: string; onOpenPost: (post: ScheduledPost) => void }) {
  const firstDate = posts[0]?.scheduledFor ?? new Date()
  const [monthDate, setMonthDate] = React.useState(new Date(firstDate.getFullYear(), firstDate.getMonth(), 1))

  const goPrev = () => setMonthDate(new Date(monthDate.getFullYear(), monthDate.getMonth() - 1, 1))
  const goNext = () => setMonthDate(new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 1))

  // Color palette for campaigns (gold for current campaign, then other colors)
  const campaignColors = React.useMemo(() => {
    const colors = ['bg-palette-gold', 'bg-blue-400', 'bg-green-400', 'bg-purple-400', 'bg-pink-400', 'bg-orange-400', 'bg-indigo-400', 'bg-teal-400']
    const map = new Map<string, string>()
    
    // Always assign gold to current campaign
    map.set(campaignId, colors[0])
    
    // Assign other colors to remaining campaigns
    const otherCampaigns = campaigns.filter(c => c.id !== campaignId)
    otherCampaigns.forEach((campaign, index) => {
      map.set(campaign.id, colors[(index + 1) % colors.length])
    })
    
    return map
  }, [campaigns, campaignId])

  const daysInMonth = new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 0).getDate()
  const firstWeekday = new Date(monthDate.getFullYear(), monthDate.getMonth(), 1).getDay()

  const postsByDay = React.useMemo(() => {
    const map = new Map<string, ScheduledPost[]>()
    posts.forEach(p => {
      const d = new Date(p.scheduledFor)
      const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
      const prev = map.get(key) || []
      prev.push(p)
      map.set(key, prev)
    })
    return map
  }, [posts])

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

  // Get campaigns that have posts in the date range
  const campaignsWithPosts = React.useMemo(() => {
    const campaignIds = new Set(posts.map(p => p.campaignId).filter(Boolean))
    const result = campaigns.filter(c => campaignIds.has(c.id))
    // Add current campaign if it has posts or if we're viewing it
    if (!result.find(c => c.id === campaignId) && campaigns.find(c => c.id === campaignId)) {
      result.unshift(campaigns.find(c => c.id === campaignId)!)
    }
    // Check if there are posts without campaign
    const hasNoCampaignPosts = posts.some(p => !p.campaignId)
    
    return { campaigns: result, hasNoCampaignPosts }
  }, [posts, campaigns, campaignId])

  return (
    <Card className={`border-none bg-transparent shadow-none ${className}`}>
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
                    className={`h-16 border-b ${rightBorder} border-gray-300 bg-transparent flex flex-col items-center justify-between p-1 ${isToday ? 'ring-1 ring-palette-gold' : ''}`}
                  >
                    <div className="self-start text-[10px] text-gray-500">{cell.day || ''}</div>
                    {dayPosts.length > 0 ? (
                      <div className="flex items-center justify-center gap-1 flex-wrap">
                        {dayPosts.slice(0, 8).map(p => {
                          const postColor = p.campaignId ? (campaignColors.get(p.campaignId) || 'bg-gray-400') : 'bg-gray-400'
                          return (
                            <button
                              key={p.id}
                              onClick={() => onOpenPost(p)}
                              title={p.content?.text?.slice(0, 60) || 'Post'}
                              className={`h-2.5 w-2.5 rounded-full shadow ${postColor} hover:ring-2 hover:ring-palette-gold transition`}
                            />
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
        {campaignsWithPosts.campaigns.length > 0 || campaignsWithPosts.hasNoCampaignPosts ? (
          <div className="flex items-center gap-4 flex-wrap mt-4 pt-4 border-t border-gray-200">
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
        ) : null}
      </CardContent>
    </Card>
  )
}

export default function CampaignReviewPage() {
  const params = useParams()
  const router = useRouter()
  const workspaceId = params.workspaceId as string
  const campaignId = params.campaignId as string
  
  const { campaigns, scheduledPosts, refreshPosts, currentWorkspace } = useWorkspace()
  const { user } = useAuth()
  
  const [selectedPosts, setSelectedPosts] = React.useState<Set<string>>(new Set())
  const [approvedPosts, setApprovedPosts] = React.useState<Set<string>>(new Set())
  const [isApproving, setIsApproving] = React.useState(false)
  const [isDisapproving, setIsDisapproving] = React.useState(false)
  const [editingPost, setEditingPost] = React.useState<ScheduledPost | null>(null)
  const [editContent, setEditContent] = React.useState('')
  const [editDate, setEditDate] = React.useState('')
  const [editTime, setEditTime] = React.useState('')
  const [isSavingEdit, setIsSavingEdit] = React.useState(false)
  const [selectedPostForPreview, setSelectedPostForPreview] = React.useState<ScheduledPost | null>(null)
  const [editingDateTime, setEditingDateTime] = React.useState<{ postId: string; field: 'date' | 'time' } | null>(null)
  const [editDateTimeDate, setEditDateTimeDate] = React.useState('')
  const [editDateTimeTime, setEditDateTimeTime] = React.useState('')
  
  const campaign = campaigns.find(c => c.id === campaignId)
  // Show both draft and scheduled posts (drafts are pending, scheduled are approved)
  const reviewPosts = scheduledPosts
    .filter(post => post.campaignId === campaignId && (post.status === 'draft' || post.status === 'scheduled'))
    .sort((a, b) => a.scheduledFor.getTime() - b.scheduledFor.getTime())
  
  const draftPosts = reviewPosts.filter(post => post.status === 'draft')
  const approvedPostsFromList = reviewPosts.filter(post => post.status === 'scheduled')

  const platformConfig: Record<string, { icon: React.ElementType; color: string; bgColor: string; name: string }> = {
    x: { icon: Twitter, color: 'text-white', bgColor: 'bg-black', name: 'X' },
    linkedin: { icon: Linkedin, color: 'text-white', bgColor: 'bg-[#0A66C2]', name: 'LinkedIn' },
    facebook: { icon: Facebook, color: 'text-white', bgColor: 'bg-[#1877F2]', name: 'Facebook' },
    threads: { icon: AtSign, color: 'text-white', bgColor: 'bg-black', name: 'Threads' }
  }

  // Refresh posts on mount to get latest draft posts
  React.useEffect(() => {
    refreshPosts()
  }, [refreshPosts])

  if (!campaign || !currentWorkspace) {
    return (
      <div className="flex items-center justify-center h-full">
        <BrandedLoading />
      </div>
    )
  }

  const handleSelectAll = () => {
    // Only select draft posts (not already approved)
    if (selectedPosts.size === draftPosts.length) {
      setSelectedPosts(new Set())
    } else {
      setSelectedPosts(new Set(draftPosts.map(post => post.id)))
    }
  }
  
  // Check if a post is approved (either in state or actually scheduled)
  const isPostApproved = (postId: string) => {
    return approvedPosts.has(postId) || approvedPostsFromList.some(p => p.id === postId)
  }

  const handleApprovePost = async (postId: string) => {
    setIsApproving(true)
    try {
      const response = await fetch('/api/posts/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          postIds: [postId],
          userId: user?.uid
        })
      })

      const data = await response.json()

      if (response.ok && data.success) {
        // Add successfully approved post to approvedPosts state for visual feedback
        const successfulPostIds = data.results
          .filter((r: { success: boolean; postId: string }) => r.success)
          .map((r: { postId: string }) => r.postId)
        
        setApprovedPosts(new Set([...Array.from(approvedPosts), ...successfulPostIds]))
        // Remove from selected if it was selected
        const newSelected = new Set(selectedPosts)
        newSelected.delete(postId)
        setSelectedPosts(newSelected)
        
        toast.success('Post approved successfully')
        
        // Refresh posts after a short delay to show the green background
        setTimeout(async () => {
          await refreshPosts()
        }, 800)
      } else {
        toast.error(data.error || 'Failed to approve post')
      }
    } catch (error) {
      console.error('Error approving post:', error)
      toast.error('Failed to approve post')
    } finally {
      setIsApproving(false)
    }
  }

  const handleDisapprovePost = async (postId: string) => {
    setIsDisapproving(true)
    try {
      const response = await fetch('/api/posts/disapprove', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          postIds: [postId],
          userId: user?.uid
        })
      })

      const data = await response.json()

      if (response.ok && data.success) {
        // Remove from approvedPosts state
        const newApproved = new Set(approvedPosts)
        newApproved.delete(postId)
        setApprovedPosts(newApproved)
        
        toast.success('Post disapproved successfully')
        
        // Refresh posts after a short delay
        setTimeout(async () => {
          await refreshPosts()
        }, 800)
      } else {
        toast.error(data.error || 'Failed to disapprove post')
      }
    } catch (error) {
      console.error('Error disapproving post:', error)
      toast.error('Failed to disapprove post')
    } finally {
      setIsDisapproving(false)
    }
  }

  const handleApproveSelected = async () => {
    if (selectedPosts.size === 0) {
      toast.error('Please select at least one post to approve')
      return
    }

    setIsApproving(true)
    try {
      const response = await fetch('/api/posts/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          postIds: Array.from(selectedPosts),
          userId: user?.uid
        })
      })

      const data = await response.json()

      if (response.ok && data.success) {
        // Add successfully approved posts to approvedPosts state for visual feedback
        const successfulPostIds = data.results
          .filter((r: { success: boolean; postId: string }) => r.success)
          .map((r: { postId: string }) => r.postId)
        
        setApprovedPosts(new Set([...Array.from(approvedPosts), ...successfulPostIds]))
        setSelectedPosts(new Set())
        
        toast.success(data.message || `Successfully approved ${data.successCount} post(s)`)
        
        // Refresh posts after a short delay to show the green background
        setTimeout(async () => {
          await refreshPosts()
        }, 800)
      } else {
        toast.error(data.error || 'Failed to approve posts')
      }
    } catch (error) {
      console.error('Error approving posts:', error)
      toast.error('Failed to approve posts')
    } finally {
      setIsApproving(false)
    }
  }

  const handleApproveAll = async () => {
    setIsApproving(true)
    try {
      const allPostIds = draftPosts.map(post => post.id)
      const response = await fetch('/api/posts/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          postIds: allPostIds,
          userId: user?.uid
        })
      })

      const data = await response.json()

      if (response.ok && data.success) {
        // Add successfully approved posts to approvedPosts state for visual feedback
        const successfulPostIds = data.results
          .filter((r: { success: boolean; postId: string }) => r.success)
          .map((r: { postId: string }) => r.postId)
        
        setApprovedPosts(new Set([...Array.from(approvedPosts), ...successfulPostIds]))
        
        toast.success(data.message || `Successfully approved all ${data.successCount} post(s)`)
        
        // Refresh posts to show updated status
        setTimeout(async () => {
          await refreshPosts()
        }, 800)
      } else {
        toast.error(data.error || 'Failed to approve all posts')
      }
    } catch (error) {
      console.error('Error approving all posts:', error)
      toast.error('Failed to approve all posts')
    } finally {
      setIsApproving(false)
    }
  }

  const handleEditPost = (post: ScheduledPost) => {
    setEditingPost(post)
    setEditContent(post.content.text)
    
    const date = new Date(post.scheduledFor)
    const dateStr = date.toISOString().split('T')[0]
    const timeStr = date.toTimeString().slice(0, 5)
    
    setEditDate(dateStr)
    setEditTime(timeStr)
  }

  const handleEditDateTime = (post: ScheduledPost, field: 'date' | 'time') => {
    const date = new Date(post.scheduledFor)
    setEditingDateTime({ postId: post.id, field })
    setEditDateTimeDate(date.toISOString().split('T')[0])
    setEditDateTimeTime(date.toTimeString().slice(0, 5))
  }

  const handleSaveDateTime = async (postId: string) => {
    if (!editDateTimeDate || !editDateTimeTime) return

    setIsSavingEdit(true)
    try {
      const scheduledDateTime = new Date(`${editDateTimeDate}T${editDateTimeTime}`)
      
      if (scheduledDateTime <= new Date()) { setIsSavingEdit(false); return }

      const post = reviewPosts.find(p => p.id === postId)
      if (!post) return

      const response = await fetch('/api/posts/update', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          postId,
          content: { text: post.content.text },
          scheduledFor: scheduledDateTime.toISOString(),
          userId: user?.uid
        })
      })

      if (response.ok) {
        setEditingDateTime(null)
        await refreshPosts()
      } else {
        // Silent failure for date/time updates
        await response.json().catch(() => null)
      }
    } catch (error) {
      console.error('Error updating date and time:', error)
    } finally {
      setIsSavingEdit(false)
    }
  }

  const handleSaveEdit = async () => {
    if (!editingPost) return

    setIsSavingEdit(true)
    try {
      // Combine date and time
      const scheduledDateTime = new Date(`${editDate}T${editTime}`)
      
      if (scheduledDateTime <= new Date()) {
        toast.error('Scheduled time must be in the future')
        return
      }

      const response = await fetch('/api/posts/update', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          postId: editingPost.id,
          content: { text: editContent },
          scheduledFor: scheduledDateTime.toISOString(),
          userId: user?.uid
        })
      })

      if (response.ok) {
        toast.success('Post updated successfully')
        setEditingPost(null)
        await refreshPosts()
      } else {
        const data = await response.json()
        toast.error(data.error || 'Failed to update post')
      }
    } catch (error) {
      console.error('Error updating post:', error)
      toast.error('Failed to update post')
    } finally {
      setIsSavingEdit(false)
    }
  }

  if (reviewPosts.length === 0) {
    return (
      <div className="flex-1 overflow-auto bg-palette-cream">
        <div className="max-w-7xl mx-auto p-6 md:p-8">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => router.push(`/workspace/${workspaceId}/campaigns/${campaignId}`)}
            className="mb-4 text-palette-navy hover:bg-palette-gold/10"
          >
            <ArrowLeft className="h-4 w-4 mr-2" />
            Back to Campaign
          </Button>

          <Card className="border-gray-300 bg-white">
            <CardContent className="flex flex-col items-center justify-center py-12">
              <div className="w-16 h-16 bg-green-50 rounded-full flex items-center justify-center mb-4">
                <CheckCircle2 className="h-8 w-8 text-green-600" />
              </div>
              <h3 className="text-lg font-semibold text-palette-navy mb-2">
                No posts to review
              </h3>
              <p className="text-palette-navy/60 text-sm text-center max-w-sm mb-6">
                There are no draft or scheduled posts for this campaign yet.
              </p>
              <Button 
                className="bg-palette-gold hover:bg-palette-gold/90 text-palette-navy"
                onClick={() => router.push(`/workspace/${workspaceId}/campaigns/${campaignId}`)}
              >
                View Campaign
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    )
  }

  return (
    <div className="flex-1 overflow-auto bg-palette-cream">
      <div className="max-w-7xl mx-auto p-6 md:p-8">
        {/* Header */}
        <div className="mb-8">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => router.push(`/workspace/${workspaceId}/campaigns/${campaignId}`)}
            className="mb-4 text-palette-navy hover:bg-palette-gold/10"
          >
            <ArrowLeft className="h-4 w-4 mr-2" />
            Back to Campaign
          </Button>

          <div className="flex items-start justify-between">
            <div className="flex-1">
              <div className="flex items-center gap-3 mb-2">
                <div className="p-2 rounded-lg bg-palette-gold/10">
                  <Sparkles className="w-8 h-8 text-palette-gold" />
                </div>
                <div>
                  <h1 className="text-4xl font-bold text-palette-navy">Review & Approve Posts</h1>
                  <p className="text-lg text-palette-navy/70">
                    {campaign.name} • {reviewPosts.length} total posts ({draftPosts.length} draft{draftPosts.length === 1 ? '' : 's'}, {approvedPostsFromList.length} approved)
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Schedule Overview */}
        <ScheduleOverviewCalendar 
          posts={scheduledPosts} 
          campaigns={campaigns}
          campaignId={campaignId}
          onOpenPost={(p) => setSelectedPostForPreview(p)}
          className="mb-6" 
        />

        {/* Action Buttons */}
        <div className="mb-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Checkbox
              checked={selectedPosts.size === draftPosts.length && draftPosts.length > 0}
              onCheckedChange={handleSelectAll}
            />
            <span className="text-sm text-gray-600">
              {selectedPosts.size > 0 ? `${selectedPosts.size} selected` : 'Select all'}
            </span>
          </div>
          
          <div className="flex gap-2">
            {selectedPosts.size > 0 && (
              <Button
                onClick={handleApproveSelected}
                disabled={isApproving}
                className="bg-palette-navy hover:bg-palette-navy/90 text-white"
              >
                {isApproving ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Approving...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="h-4 w-4 mr-2" />
                    Approve Selected ({selectedPosts.size})
                  </>
                )}
              </Button>
            )}
            
            <Button
              onClick={handleApproveAll}
              disabled={isApproving}
              className="bg-palette-gold hover:bg-palette-gold/90 text-palette-navy"
            >
              {isApproving ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Approving...
                </>
              ) : (
                <>
                  <CheckCheck className="h-4 w-4 mr-2" />
                  Approve & Schedule All
                </>
              )}
            </Button>
          </div>
        </div>

        {/* Posts List */}
        <div className="space-y-4">
          {reviewPosts.map((post) => {
            const isSelected = selectedPosts.has(post.id)
            const isApproved = isPostApproved(post.id)
            
            return (
              <Card 
                key={post.id} 
                className={`border-gray-300 transition-all ${
                  isApproved 
                    ? 'bg-green-50 border-green-200' 
                    : 'bg-white'
                } ${
                  isSelected ? 'ring-2 ring-palette-gold' : ''
                }`}
              >
                <CardContent className="py-4">
                  <div className="flex items-start gap-4">
                    <Checkbox
                      checked={isSelected}
                      onCheckedChange={(checked) => {
                        const newSelected = new Set(selectedPosts)
                        if (checked) {
                          newSelected.add(post.id)
                        } else {
                          newSelected.delete(post.id)
                        }
                        setSelectedPosts(newSelected)
                      }}
                      className="mt-1"
                    />
                    
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center gap-2">
                          {/* Date chip or input */}
                          {editingDateTime && editingDateTime.postId === post.id && editingDateTime.field === 'date' ? (
                            <div className="relative">
                              <Calendar className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-600" />
                              <Input
                                type="date"
                                value={editDateTimeDate}
                                onChange={(e) => setEditDateTimeDate(e.target.value)}
                                onBlur={() => handleSaveDateTime(post.id)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') handleSaveDateTime(post.id)
                                  if (e.key === 'Escape') setEditingDateTime(null)
                                }}
                                className="hide-picker border-gray-300 bg-gray-100 h-7 text-xs w-auto rounded-full pl-7 pr-3 focus:ring-0 focus-visible:ring-0"
                                disabled={isSavingEdit}
                                autoFocus
                              />
                            </div>
                          ) : (
                            <button
                              onClick={() => !isApproved && handleEditDateTime(post, 'date')}
                              disabled={isApproved}
                              className={`flex items-center gap-2 text-sm rounded-full px-3 py-1 transition-colors border bg-gray-100 ${
                                isApproved 
                                  ? 'text-gray-600 border-gray-200 cursor-default' 
                                  : 'text-gray-700 border-gray-200 hover:bg-gray-200 hover:border-gray-300'
                              }`}
                              title={isApproved ? 'Cannot edit date' : 'Click to edit date'}
                            >
                              <Calendar className="h-4 w-4" />
                              <span>
                                {post.scheduledFor.toLocaleDateString('en-US', { 
                                  weekday: 'short',
                                  month: 'short', 
                                  day: 'numeric',
                                  year: 'numeric'
                                })}
                              </span>
                            </button>
                          )}

                          {/* Time chip or input */}
                          {editingDateTime && editingDateTime.postId === post.id && editingDateTime.field === 'time' ? (
                            <div className="relative">
                              <Clock className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-600" />
                              <Input
                                type="time"
                                value={editDateTimeTime}
                                onChange={(e) => setEditDateTimeTime(e.target.value)}
                                onBlur={() => handleSaveDateTime(post.id)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') handleSaveDateTime(post.id)
                                  if (e.key === 'Escape') setEditingDateTime(null)
                                }}
                                className="hide-picker border-gray-300 bg-gray-100 h-7 text-xs w-auto rounded-full pl-7 pr-3 focus:ring-0 focus-visible:ring-0"
                                disabled={isSavingEdit}
                                autoFocus
                              />
                            </div>
                          ) : (
                            <button
                              onClick={() => !isApproved && handleEditDateTime(post, 'time')}
                              disabled={isApproved}
                              className={`flex items-center gap-2 text-sm rounded-full px-3 py-1 transition-colors border bg-gray-100 ${
                                isApproved 
                                  ? 'text-gray-600 border-gray-200 cursor-default' 
                                  : 'text-gray-700 border-gray-200 hover:bg-gray-200 hover:border-gray-300'
                              }`}
                              title={isApproved ? 'Cannot edit time' : 'Click to edit time'}
                            >
                              <Clock className="h-4 w-4" />
                              <span>
                                {post.scheduledFor.toLocaleTimeString('en-US', { 
                                  hour: '2-digit', 
                                  minute: '2-digit' 
                                })}
                              </span>
                            </button>
                          )}
                        </div>
                        
                        <div className="flex gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => setSelectedPostForPreview(post)}
                            className="border-gray-300 bg-white hover:bg-gray-50"
                            disabled={isApproved}
                          >
                            <Eye className="h-4 w-4 mr-2" />
                            Preview
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => handleEditPost(post)}
                            className="border-gray-300 bg-white hover:bg-gray-50"
                            disabled={isApproved}
                          >
                            <Edit className="h-4 w-4 mr-2" />
                            Edit
                          </Button>
                          {!isApproved && (
                            <Button
                              size="sm"
                              onClick={() => handleApprovePost(post.id)}
                              disabled={isApproving}
                              className="bg-green-600 hover:bg-green-700 text-white"
                            >
                              {isApproving ? (
                                <>
                                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                                  Approving...
                                </>
                              ) : (
                                <>
                                  <CheckCircle2 className="h-4 w-4 mr-2" />
                                  Approve
                                </>
                              )}
                            </Button>
                          )}
                          {isApproved && (
                            <Button
                              size="sm"
                              onClick={() => handleDisapprovePost(post.id)}
                              disabled={isDisapproving}
                              className="bg-red-600 hover:bg-red-700 text-white border-red-600"
                            >
                              {isDisapproving ? (
                                <>
                                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                                  Disapproving...
                                </>
                              ) : (
                                <>
                                  <XCircle className="h-4 w-4 mr-2" />
                                  Disapprove
                                </>
                              )}
                            </Button>
                          )}
                        </div>
                      </div>
                      
                      {editingPost?.id === post.id ? (
                        <>
                          <Textarea
                            id={`content-${post.id}`}
                            value={editContent}
                            onChange={(e) => setEditContent(e.target.value)}
                            className="mb-3 text-palette-navy whitespace-pre-wrap resize-none border-0 bg-transparent p-0 focus:ring-0 focus-visible:ring-0 focus-visible:ring-offset-0"
                            rows={Math.max(6, Math.ceil(editContent.split('\n').length * 1.5))}
                            style={{ 
                              fontFamily: 'inherit',
                              fontSize: 'inherit',
                              lineHeight: 'inherit',
                              boxShadow: 'none',
                              overflow: 'hidden'
                            }}
                            ref={(el) => {
                              if (el) {
                                // Set initial height to match content after render
                                requestAnimationFrame(() => {
                                  el.style.height = 'auto'
                                  el.style.height = `${el.scrollHeight}px`
                                })
                              }
                            }}
                            onInput={(e) => {
                              const target = e.target as HTMLTextAreaElement
                              target.style.height = 'auto'
                              target.style.height = `${target.scrollHeight}px`
                            }}
                            autoFocus
                          />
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
                          <div className="flex gap-2 mt-3 pt-3 border-t border-gray-200">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setEditingPost(null)}
                              className="border-gray-300 bg-white hover:bg-gray-50"
                            >
                              Cancel
                            </Button>
                            <Button
                              size="sm"
                              onClick={handleSaveEdit}
                              disabled={isSavingEdit}
                              className="bg-palette-gold hover:bg-palette-gold/90 text-palette-navy"
                            >
                              {isSavingEdit ? (
                                <>
                                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                                  Saving...
                                </>
                              ) : (
                                'Save Changes'
                              )}
                            </Button>
                          </div>
                        </>
                      ) : (
                        <>
                          <p className="mb-3 text-palette-navy whitespace-pre-wrap">
                            {renderBoldText(post.content.text)}
                          </p>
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
                        </>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            )
          })}
        </div>
      </div>

      {/* Edit dialog removed in favor of inline editing */}

      {/* Hide native picker icons so chips keep a single left icon */}
      <style jsx global>{`
        .hide-picker::-webkit-calendar-picker-indicator { display: none; }
        .hide-picker::-webkit-inner-spin-button { display: none; }
        .hide-picker::-webkit-clear-button { display: none; }
        .hide-picker { -moz-appearance: textfield; }
      `}</style>

      {/* Post Preview Dialog */}
      {selectedPostForPreview && (
        <PostPreviewDialog
          post={selectedPostForPreview}
          campaign={campaign}
          open={!!selectedPostForPreview}
          onOpenChange={(open) => !open && setSelectedPostForPreview(null)}
          onUpdate={async () => {
            await refreshPosts()
          }}
          onDelete={async () => {
            // Don't allow deletion from preview in review mode
            toast.info('Please approve or edit posts from the review screen')
          }}
        />
      )}
    </div>
  )
}

