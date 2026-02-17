'use client'

import React, { useState, useEffect, useCallback, useRef } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import {
  ArrowLeft,
  Sparkles,
  Check,
  X,
  Loader2,
  RefreshCw,
  CheckCircle2,
  Plus,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { toast } from 'sonner'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { CampaignTopic } from '@/types/database'
import { useTranslations } from 'next-intl'
import { useLocale } from 'next-intl'
import Image from 'next/image'
import { cn } from '@/lib/utils'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { Card, CardContent } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Skeleton } from '@/components/ui/skeleton'
import { Trash2 } from 'lucide-react'

const GOAL_CHIP_COLORS = [
  'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300',
  'bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-300',
  'bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300',
  'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300',
  'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300',
  'bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300',
  'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300',
  'bg-teal-100 text-teal-700 dark:bg-teal-900/30 dark:text-teal-300',
]

function getGoalColor(goal: string, allGoals: string[]): string {
  const idx = allGoals.indexOf(goal)
  if (idx >= 0) return GOAL_CHIP_COLORS[idx % GOAL_CHIP_COLORS.length]
  return GOAL_CHIP_COLORS[0]
}

const getPlatformIcon = (platform: string): { icon: string; isImage: boolean; bgColor: string } => {
  switch (platform.toLowerCase()) {
    case 'linkedin':
      return { icon: 'in', isImage: false, bgColor: 'bg-[#0A66C2]' }
    case 'x':
      return { icon: '𝕏', isImage: false, bgColor: 'bg-black' }
    case 'facebook':
      return { icon: 'f', isImage: false, bgColor: 'bg-[#1877F2]' }
    case 'threads':
      return { icon: '/threads-logo.webp', isImage: true, bgColor: 'bg-black' }
    case 'youtube':
      return { icon: '/youtube-logo.svg', isImage: true, bgColor: 'bg-white' }
    case 'instagram':
      return { icon: '/instagram-logo.png', isImage: true, bgColor: 'bg-gradient-to-br from-[#833AB4] via-[#FD1D1D] to-[#F77737]' }
    case 'tiktok':
      return { icon: '/tiktok-logo.svg', isImage: true, bgColor: 'bg-white' }
    case 'pinterest':
      return { icon: '/pinterest-logo.svg', isImage: true, bgColor: 'bg-white' }
    default:
      return { icon: '?', isImage: false, bgColor: 'bg-gray-500' }
  }
}

export default function TopicCurationPage() {
  const params = useParams()
  const router = useRouter()
  const { user } = useAuth()
  const t = useTranslations('campaigns.topics')
  const locale = useLocale()
  const workspaceId = params.workspaceId as string
  const campaignId = params.campaignId as string

  const { campaigns, loading: workspaceLoading, campaignsLoading } = useWorkspace()
  const campaign = campaigns.find(c => c.id === campaignId)

  const [topics, setTopics] = useState<CampaignTopic[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [isSuggestingMore, setIsSuggestingMore] = useState(false)
  const [isApproving, setIsApproving] = useState(false)
  const [editingField, setEditingField] = useState<{ topicId: string; field: 'title' | 'description' } | null>(null)

  // Debounced save
  const saveTimeoutRef = useRef<NodeJS.Timeout | null>(null)

  const acceptedCount = topics.filter(t => t.status === 'accepted').length
  const uniqueGoals = Array.from(new Set(topics.map(t => t.suggestedGoal).filter(Boolean)))

  // Load topics
  const loadTopics = useCallback(async () => {
    try {
      const res = await fetch(`/api/ai/campaigns/${campaignId}/topics`)
      if (!res.ok) {
        if (res.status === 404) {
          setTopics([])
          return
        }
        throw new Error('Failed to load topics')
      }
      const data = await res.json()
      setTopics(data.topics || [])
    } catch (error) {
      console.error('Error loading topics:', error)
      toast.error(t('loadError'))
    } finally {
      setIsLoading(false)
    }
  }, [campaignId, t])

  useEffect(() => {
    loadTopics()
  }, [loadTopics])

  // Save topics (debounced)
  const saveTopics = useCallback(async (updatedTopics: CampaignTopic[]) => {
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current)
    }

    saveTimeoutRef.current = setTimeout(async () => {
      try {
        const token = await user?.getIdToken()
        if (!token) return

        await fetch(`/api/ai/campaigns/${campaignId}/topics`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
          },
          body: JSON.stringify({ topics: updatedTopics }),
        })
      } catch (error) {
        console.error('Error saving topics:', error)
      }
    }, 1000)
  }, [campaignId, user])

  // Toggle topic status
  const toggleTopicStatus = (topicId: string, newStatus: 'accepted' | 'rejected') => {
    const updated = topics.map(topic => {
      if (topic.id === topicId) {
        // Toggle: if already in this status, go back to pending
        const status = topic.status === newStatus ? 'pending' : newStatus
        return { ...topic, status } as CampaignTopic
      }
      return topic
    })
    setTopics(updated)
    saveTopics(updated)
  }

  // Edit topic
  const updateTopicField = (topicId: string, field: 'title' | 'description', value: string) => {
    const updated = topics.map(topic =>
      topic.id === topicId ? { ...topic, [field]: value } : topic
    )
    setTopics(updated)
    saveTopics(updated)
  }

  // Toggle platform on a topic
  const toggleTopicPlatform = (topicId: string, platform: string) => {
    const updated = topics.map(topic => {
      if (topic.id !== topicId) return topic
      const current = topic.suggestedPlatforms || []
      const hasIt = current.some(p => p.toLowerCase() === platform.toLowerCase())
      const newPlatforms = hasIt
        ? current.filter(p => p.toLowerCase() !== platform.toLowerCase())
        : [...current, platform]
      // Ensure at least one platform remains
      if (newPlatforms.length === 0) return topic
      return { ...topic, suggestedPlatforms: newPlatforms }
    })
    setTopics(updated)
    saveTopics(updated)
  }

  // Campaign platforms are the available pool
  const campaignPlatforms = (campaign?.settings?.platforms as string[]) || []

  // Delete topic
  const deleteTopic = (topicId: string) => {
    const updated = topics.filter(topic => topic.id !== topicId)
    setTopics(updated)
    saveTopics(updated)
  }

  // Add new blank topic
  const CONTENT_TYPES = ['educational', 'storytelling', 'engagement', 'promotional', 'thought-leadership'] as const
  const addNewTopic = () => {
    const maxIdx = topics.reduce((max, t) => {
      const match = t.id.match(/topic-(\d+)/)
      return match ? Math.max(max, parseInt(match[1], 10)) : max
    }, 0)
    const randomType = CONTENT_TYPES[Math.floor(Math.random() * CONTENT_TYPES.length)]
    const newTopic: CampaignTopic = {
      id: `topic-${maxIdx + 1}`,
      title: '',
      description: '',
      contentType: randomType,
      suggestedPlatforms: [...campaignPlatforms],
      suggestedGoal: '',
      suggestedVoice: '',
      tags: [],
      status: 'pending',
    }
    const updated = [newTopic, ...topics]
    setTopics(updated)
    saveTopics(updated)
    // Auto-focus the title of the new topic
    setTimeout(() => setEditingField({ topicId: newTopic.id, field: 'title' }), 100)
  }

  // Suggest more topics
  const handleSuggestMore = async () => {
    if (!user?.uid) return
    setIsSuggestingMore(true)

    try {
      const token = await user.getIdToken()
      const res = await fetch(`/api/ai/campaigns/${campaignId}/topics`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          action: 'suggest-more',
          userId: user.uid,
          workspaceId,
          locale,
        }),
      })

      if (!res.ok) {
        const errorData = await res.json()
        throw new Error(errorData.error || 'Failed to suggest more topics')
      }

      const data = await res.json()
      setTopics(data.topics || [])
      toast.success(t('moreTopicsGenerated', { count: data.newTopicCount }))
    } catch (error) {
      console.error('Error suggesting more:', error)
      toast.error(error instanceof Error ? error.message : t('suggestMoreError'))
    } finally {
      setIsSuggestingMore(false)
    }
  }

  // Approve selection
  const handleApprove = async () => {
    if (acceptedCount < 3) {
      toast.error(t('minTopicsError'))
      return
    }

    if (!user?.uid) return
    setIsApproving(true)

    try {
      const token = await user.getIdToken()
      const res = await fetch(`/api/ai/campaigns/${campaignId}/topics/approve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({
          userId: user.uid,
          workspaceId,
        }),
      })

      if (!res.ok) {
        const errorData = await res.json()
        throw new Error(errorData.error || 'Failed to approve topics')
      }

      toast.success(t('topicsApproved'))
      router.push(`/workspace/${workspaceId}/campaigns/${campaignId}`)
    } catch (error) {
      console.error('Error approving:', error)
      toast.error(error instanceof Error ? error.message : t('approveError'))
    } finally {
      setIsApproving(false)
    }
  }

  if (workspaceLoading || campaignsLoading || isLoading) {
    return (
      <div className="flex items-center justify-center h-full">
        <BrandedLoading />
      </div>
    )
  }

  if (!campaign) {
    return (
      <div className="flex items-center justify-center h-full">
        <BrandedLoading message={t('campaignNotFound')} />
      </div>
    )
  }

  return (
    <div className="flex-1 overflow-auto bg-white dark:bg-background">
      <div className="max-w-[1400px] mx-auto p-6 md:p-8">
        {/* Header */}
        <div className="mb-8">
          <div className="flex items-center gap-2 mb-4">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => router.push(`/workspace/${workspaceId}/campaigns/${campaignId}`)}
              className="text-palette-navy dark:text-palette-cream hover:bg-gray-100 dark:hover:bg-palette-dark-lighter/50"
            >
              <ArrowLeft className="h-4 w-4 mr-2" />
              {t('backToCampaign')}
            </Button>
          </div>

          <div className="flex items-start justify-between">
            <div>
              <h1 className="text-3xl font-bold text-palette-navy dark:text-palette-cream mb-2">
                {t('title')}
              </h1>
              <p className="text-gray-600 dark:text-palette-cream/70">
                {campaign.name} &mdash; {t('subtitle')}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-2 px-3 py-2 bg-blue-50 dark:bg-palette-orange/20 border border-blue-200 dark:border-palette-orange/30 rounded-lg">
                <CheckCircle2 className="h-4 w-4 text-blue-600 dark:text-palette-orange" />
                <span className="text-sm font-medium text-blue-700 dark:text-palette-cream">
                  {acceptedCount}/{topics.length} {t('accepted')}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Action Bar */}
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              onClick={addNewTopic}
              className="border-gray-300 dark:border-palette-cream/10"
            >
              <Plus className="h-4 w-4 mr-2" />
              {t('addTopic')}
            </Button>
            <Button
              variant="outline"
              onClick={handleSuggestMore}
              disabled={isSuggestingMore}
              className="border-gray-300 dark:border-palette-cream/10"
            >
              {isSuggestingMore ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4 mr-2" />
              )}
              {t('suggestMore')}
            </Button>
          </div>

          <Button
            onClick={handleApprove}
            disabled={isApproving || acceptedCount < 3}
            className="bg-palette-navy hover:bg-palette-navy/90 dark:bg-palette-orange dark:hover:bg-palette-orange/90 text-white"
          >
            {isApproving ? (
              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4 mr-2" />
            )}
            {t('approveTopics', { count: acceptedCount })}
          </Button>
        </div>

        {/* Topics Table */}
        {topics.length === 0 && !isSuggestingMore ? (
          <div className="text-center py-16 text-gray-500 dark:text-palette-cream/60">
            <Sparkles className="h-12 w-12 mx-auto mb-4 opacity-50" />
            <p className="text-lg">{t('noTopics')}</p>
          </div>
        ) : (
          <Card className="border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter shadow-sm overflow-hidden">
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow className="border-b border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter hover:bg-white dark:hover:bg-palette-dark-lighter">
                    <TableHead className="w-[250px] px-5 py-3 font-semibold text-palette-dark dark:text-palette-cream text-xs uppercase tracking-wider">
                      {t('addTitle')}
                    </TableHead>
                    <TableHead className="px-5 py-3 font-semibold text-palette-dark dark:text-palette-cream text-xs uppercase tracking-wider hidden lg:table-cell">
                      {t('addDescription')}
                    </TableHead>
                    <TableHead className="w-[220px] px-5 py-3 font-semibold text-palette-dark dark:text-palette-cream text-xs uppercase tracking-wider hidden md:table-cell">
                      Goal
                    </TableHead>
                    <TableHead className="w-[120px] px-5 py-3 font-semibold text-palette-dark dark:text-palette-cream text-xs uppercase tracking-wider">
                      Platforms
                    </TableHead>
                    <TableHead className="w-[120px] px-5 py-3 font-semibold text-palette-dark dark:text-palette-cream text-xs uppercase tracking-wider text-right">
                      Actions
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {/* Skeleton loading rows */}
                  {isSuggestingMore && Array.from({ length: 4 }).map((_, i) => (
                    <TableRow key={`skeleton-${i}`} className="border-b border-gray-200 dark:border-palette-cream/10">
                      <TableCell className="px-5 py-4">
                        <Skeleton className="h-4 w-48" />
                      </TableCell>
                      <TableCell className="px-5 py-4 hidden lg:table-cell">
                        <Skeleton className="h-4 w-64" />
                      </TableCell>
                      <TableCell className="px-5 py-4 hidden md:table-cell">
                        <Skeleton className="h-5 w-24 rounded-full" />
                      </TableCell>
                      <TableCell className="px-5 py-4">
                        <div className="flex items-center gap-2">
                          <Skeleton className="h-6 w-6 rounded" />
                          <Skeleton className="h-6 w-6 rounded" />
                        </div>
                      </TableCell>
                      <TableCell className="px-5 py-4">
                        <div className="flex items-center justify-end gap-1">
                          <Skeleton className="h-7 w-7 rounded-md" />
                          <Skeleton className="h-7 w-7 rounded-md" />
                          <Skeleton className="h-8 w-8 rounded-md" />
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                  {topics.map((topic) => (
                    <TableRow
                      key={topic.id}
                      className={cn(
                        'border-b border-gray-200 dark:border-palette-cream/10 transition-all duration-200 group',
                        topic.status === 'accepted'
                          ? 'bg-green-50/50 dark:bg-green-900/10 hover:bg-green-50 dark:hover:bg-green-900/15'
                          : topic.status === 'rejected'
                          ? 'bg-gray-50/50 dark:bg-palette-dark-lighter/50 opacity-60 hover:opacity-80'
                          : 'hover:bg-gray-50 dark:hover:bg-palette-dark'
                      )}
                    >
                      {/* Title */}
                      <TableCell className="px-5 py-4">
                        {editingField?.topicId === topic.id && editingField.field === 'title' ? (
                          <Textarea
                            value={topic.title}
                            onChange={(e) => updateTopicField(topic.id, 'title', e.target.value)}
                            onBlur={() => setEditingField(null)}
                            onKeyDown={(e) => { if (e.key === 'Escape') setEditingField(null) }}
                            autoFocus
                            placeholder={t('addTitle')}
                            className="text-sm font-semibold border border-palette-orange/40 rounded-md px-2 py-1 min-h-[40px] bg-transparent focus:ring-1 focus:ring-palette-orange/50 text-palette-navy dark:text-palette-cream resize-none"
                          />
                        ) : (
                          <div
                            className={cn(
                              'text-sm font-semibold cursor-text rounded px-1 -mx-1 hover:bg-gray-100 dark:hover:bg-palette-cream/5 transition-colors',
                              topic.title ? 'text-palette-dark dark:text-palette-cream' : 'text-palette-dark/50 dark:text-palette-cream/30 italic',
                              topic.status === 'rejected' && topic.title && 'line-through'
                            )}
                            onClick={() => setEditingField({ topicId: topic.id, field: 'title' })}
                          >
                            {topic.title || t('addTitle')}
                          </div>
                        )}
                      </TableCell>

                      {/* Description */}
                      <TableCell className="px-5 py-4 hidden lg:table-cell">
                        {editingField?.topicId === topic.id && editingField.field === 'description' ? (
                          <Textarea
                            value={topic.description}
                            onChange={(e) => updateTopicField(topic.id, 'description', e.target.value)}
                            onBlur={() => setEditingField(null)}
                            onKeyDown={(e) => { if (e.key === 'Escape') setEditingField(null) }}
                            autoFocus
                            className="text-xs border border-palette-orange/40 rounded-md px-2 py-1 min-h-[40px] bg-transparent focus:ring-1 focus:ring-palette-orange/50 text-gray-600 dark:text-palette-cream/70 resize-none"
                          />
                        ) : (
                          <div
                            className={cn(
                              'text-sm cursor-text rounded px-1 -mx-1 hover:bg-gray-100 dark:hover:bg-palette-cream/5 transition-colors',
                              topic.description ? 'text-palette-dark/70 dark:text-palette-cream/70' : 'text-palette-dark/50 dark:text-palette-cream/30 italic',
                            )}
                            onClick={() => setEditingField({ topicId: topic.id, field: 'description' })}
                          >
                            {topic.description || t('addDescription')}
                          </div>
                        )}
                      </TableCell>

                      {/* Goal */}
                      <TableCell className="px-5 py-4 hidden md:table-cell">
                        {topic.suggestedGoal && (
                          <TooltipProvider delayDuration={200}>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <span className={cn(
                                  'text-xs font-medium px-2.5 py-1 rounded-full cursor-default inline-block',
                                  getGoalColor(topic.suggestedGoal, uniqueGoals)
                                )}>
                                  {topic.suggestedGoal}
                                </span>
                              </TooltipTrigger>
                              <TooltipContent side="bottom" className="max-w-xs bg-white dark:bg-palette-dark-lighter text-palette-dark dark:text-palette-cream text-xs border-gray-200 dark:border-palette-cream/10">
                                {topic.suggestedGoal}
                              </TooltipContent>
                            </Tooltip>
                          </TooltipProvider>
                        )}
                      </TableCell>

                      {/* Platform icons */}
                      <TableCell className="px-5 py-4">
                        <div className="flex flex-wrap items-center gap-2">
                          {campaignPlatforms.map(platform => {
                            const pi = getPlatformIcon(platform)
                            const isActive = topic.suggestedPlatforms?.some(p => p.toLowerCase() === platform.toLowerCase())
                            return (
                              <TooltipProvider key={platform} delayDuration={200}>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <button
                                      type="button"
                                      onClick={() => toggleTopicPlatform(topic.id, platform)}
                                      className={cn(
                                        'w-6 h-6 rounded-full flex items-center justify-center transition-all shrink-0',
                                        isActive ? pi.bgColor : 'bg-gray-200 dark:bg-gray-700 opacity-40 hover:opacity-70'
                                      )}
                                    >
                                      {pi.isImage ? (
                                        <Image src={pi.icon} alt={platform} width={14} height={14} className={cn('object-contain', !isActive && 'grayscale')} />
                                      ) : (
                                        <span className={cn('text-[10px] font-bold', isActive ? 'text-white' : 'text-gray-500 dark:text-gray-400')}>{pi.icon}</span>
                                      )}
                                    </button>
                                  </TooltipTrigger>
                                  <TooltipContent className="bg-white dark:bg-palette-dark-lighter text-palette-dark dark:text-palette-cream text-xs border-gray-200 dark:border-palette-cream/10">
                                    <p className="font-medium">{platform}</p>
                                  </TooltipContent>
                                </Tooltip>
                              </TooltipProvider>
                            )
                          })}
                        </div>
                      </TableCell>

                      {/* Actions: Accept / Reject / Delete */}
                      <TableCell className="px-5 py-4">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => toggleTopicStatus(topic.id, 'rejected')}
                            className={cn(
                              'p-1.5 rounded-md transition-colors',
                              topic.status === 'rejected'
                                ? 'bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-300'
                                : 'text-gray-300 dark:text-palette-cream/20 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20'
                            )}
                            title={t('topicRejected')}
                          >
                            <X className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleTopicStatus(topic.id, 'accepted')}
                            className={cn(
                              'p-1.5 rounded-md transition-colors',
                              topic.status === 'accepted'
                                ? 'bg-green-100 dark:bg-green-900/30 text-green-600 dark:text-green-300'
                                : 'text-gray-300 dark:text-palette-cream/20 hover:text-green-500 hover:bg-green-50 dark:hover:bg-green-900/20'
                            )}
                            title={t('topicAccepted')}
                          >
                            <Check className="h-4 w-4" />
                          </button>
                          <TooltipProvider>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="h-8 w-8 p-0 opacity-0 group-hover:opacity-100 transition-opacity rounded-md"
                                  onClick={() => deleteTopic(topic.id)}
                                >
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent>
                                <p>{t('deleteTopic')}</p>
                              </TooltipContent>
                            </Tooltip>
                          </TooltipProvider>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                  {topics.length === 0 && !isSuggestingMore && (
                    <TableRow>
                      <TableCell colSpan={5} className="px-5 py-12 text-center">
                        <div className="flex flex-col items-center justify-center gap-2">
                          <Sparkles className="h-12 w-12 text-gray-300 dark:text-palette-cream/30" />
                          <p className="text-sm font-medium text-palette-dark dark:text-palette-cream">{t('noTopics')}</p>
                        </div>
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  )
}
