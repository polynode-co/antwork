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

const CONTENT_TYPE_COLORS: Record<string, string> = {
  educational: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300',
  storytelling: 'bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300',
  engagement: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-300',
  promotional: 'bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-300',
  'thought-leadership': 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300',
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

        {/* Topics Grid */}
        {topics.length === 0 && !isSuggestingMore ? (
          <div className="text-center py-16 text-gray-500 dark:text-palette-cream/60">
            <Sparkles className="h-12 w-12 mx-auto mb-4 opacity-50" />
            <p className="text-lg">{t('noTopics')}</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {/* Add New Topic Card */}
            <button
              type="button"
              onClick={addNewTopic}
              className="rounded-xl border-2 border-dashed border-gray-300 dark:border-palette-cream/15 p-5 flex flex-col items-center justify-center gap-2 min-h-[200px] hover:border-gray-400 dark:hover:border-palette-cream/30 hover:bg-gray-50 dark:hover:bg-palette-dark-lighter/50 transition-all group/add"
            >
              <div className="w-10 h-10 rounded-full bg-gray-100 dark:bg-palette-cream/10 flex items-center justify-center group-hover/add:bg-gray-200 dark:group-hover/add:bg-palette-cream/15 transition-colors">
                <Plus className="h-5 w-5 text-gray-400 dark:text-palette-cream/40 group-hover/add:text-gray-600 dark:group-hover/add:text-palette-cream/60" />
              </div>
              <span className="text-sm font-medium text-gray-400 dark:text-palette-cream/40 group-hover/add:text-gray-600 dark:group-hover/add:text-palette-cream/60">
                {t('addTopic')}
              </span>
            </button>
            {/* Skeleton loading cards */}
            {isSuggestingMore && Array.from({ length: 6 }).map((_, i) => (
              <div
                key={`skeleton-${i}`}
                className="rounded-xl border-2 border-gray-200 dark:border-palette-cream/10 p-5 animate-pulse"
              >
                <div className="flex items-center justify-between mb-3">
                  <div className="h-6 w-20 bg-gray-200 dark:bg-palette-cream/10 rounded-full" />
                  <div className="flex items-center gap-1">
                    <div className="w-5 h-5 bg-gray-200 dark:bg-palette-cream/10 rounded-full" />
                    <div className="w-5 h-5 bg-gray-200 dark:bg-palette-cream/10 rounded-full" />
                    <div className="w-5 h-5 bg-gray-200 dark:bg-palette-cream/10 rounded-full" />
                  </div>
                </div>
                <div className="h-5 w-full bg-gray-200 dark:bg-palette-cream/10 rounded mb-2" />
                <div className="h-5 w-3/4 bg-gray-200 dark:bg-palette-cream/10 rounded mb-3" />
                <div className="h-4 w-full bg-gray-100 dark:bg-palette-cream/5 rounded mb-1" />
                <div className="h-4 w-5/6 bg-gray-100 dark:bg-palette-cream/5 rounded mb-4" />
                <div className="flex gap-1.5 mb-4">
                  <div className="h-5 w-16 bg-gray-100 dark:bg-palette-cream/5 rounded-full" />
                  <div className="h-5 w-12 bg-gray-100 dark:bg-palette-cream/5 rounded-full" />
                  <div className="h-5 w-14 bg-gray-100 dark:bg-palette-cream/5 rounded-full" />
                </div>
                <div className="pt-3 border-t border-gray-100 dark:border-palette-cream/5 flex gap-2">
                  <div className="h-8 flex-1 bg-gray-100 dark:bg-palette-cream/5 rounded" />
                  <div className="h-8 flex-1 bg-gray-100 dark:bg-palette-cream/5 rounded" />
                </div>
              </div>
            ))}
            {topics.map((topic) => (
              <div
                key={topic.id}
                className={cn(
                  'relative group rounded-xl border-2 p-5 transition-all flex flex-col',
                  topic.status === 'accepted'
                    ? 'border-green-400 dark:border-green-600 bg-green-50/50 dark:bg-green-900/10'
                    : topic.status === 'rejected'
                    ? 'border-gray-200 dark:border-palette-cream/5 bg-gray-50 dark:bg-palette-dark-lighter/50 opacity-60'
                    : 'border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter hover:border-gray-300 dark:hover:border-palette-cream/20'
                )}
              >
                {/* Delete button - top right corner */}
                <button
                  type="button"
                  onClick={() => deleteTopic(topic.id)}
                  className="absolute -top-2 -right-2 p-0.5 rounded-full bg-white dark:bg-palette-dark border border-gray-200 dark:border-palette-cream/10 text-gray-400 hover:text-red-500 hover:border-red-300 dark:hover:text-red-400 dark:hover:border-red-400/30 transition-colors opacity-0 group-hover:opacity-100 shadow-sm"
                  title={t('deleteTopic')}
                >
                  <X className="h-4 w-4" />
                </button>

                {/* Header: Content Type Badge + Platform Icons */}
                <div className="flex items-center justify-between mb-3">
                  {topic.suggestedGoal ? (
                    <span className={cn(
                      'text-xs font-medium px-2.5 py-1 rounded-full',
                      CONTENT_TYPE_COLORS[topic.contentType] || 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300'
                    )}>
                      {t(`contentTypes.${topic.contentType}`, { defaultMessage: topic.contentType })}
                    </span>
                  ) : <span />}
                  <div className="flex items-center gap-1">
                    {campaignPlatforms.map(platform => {
                      const pi = getPlatformIcon(platform)
                      const isActive = topic.suggestedPlatforms?.some(p => p.toLowerCase() === platform.toLowerCase())
                      return (
                        <button
                          key={platform}
                          type="button"
                          onClick={() => toggleTopicPlatform(topic.id, platform)}
                          className={cn(
                            'w-5 h-5 rounded-full flex items-center justify-center transition-all',
                            isActive ? pi.bgColor : 'bg-gray-200 dark:bg-gray-700 opacity-40 hover:opacity-70'
                          )}
                          title={platform}
                        >
                          {pi.isImage ? (
                            <Image src={pi.icon} alt={platform} width={12} height={12} className={cn('object-contain', !isActive && 'grayscale')} />
                          ) : (
                            <span className={cn('text-[9px] font-bold', isActive ? 'text-white' : 'text-gray-500 dark:text-gray-400')}>{pi.icon}</span>
                          )}
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* Content area - fills remaining space */}
                <div className="flex-1 flex flex-col">
                  {/* Title (editable) */}
                  {editingField?.topicId === topic.id && editingField.field === 'title' ? (
                    <Textarea
                      value={topic.title}
                      onChange={(e) => updateTopicField(topic.id, 'title', e.target.value)}
                      onBlur={() => setEditingField(null)}
                      onKeyDown={(e) => { if (e.key === 'Escape') setEditingField(null) }}
                      autoFocus
                      placeholder={t('addTitle')}
                      className="text-lg font-semibold mb-2 border border-palette-orange/40 rounded-md px-2 py-1 min-h-[60px] bg-transparent focus:ring-1 focus:ring-palette-orange/50 text-palette-navy dark:text-palette-cream resize-none"
                    />
                  ) : topic.title ? (
                    <h3
                      className={cn(
                        'text-lg font-semibold mb-2 cursor-text rounded px-1 -mx-1 hover:bg-gray-100 dark:hover:bg-palette-cream/5 transition-colors text-palette-navy dark:text-palette-cream',
                        topic.status === 'rejected' && 'line-through'
                      )}
                      onClick={() => setEditingField({ topicId: topic.id, field: 'title' })}
                    >
                      {topic.title}
                    </h3>
                  ) : (
                    <h3
                      className="text-lg font-semibold mb-2 cursor-text rounded px-1 -mx-1 hover:bg-gray-100 dark:hover:bg-palette-cream/5 transition-colors text-gray-400 dark:text-palette-cream/30 italic"
                      onClick={() => setEditingField({ topicId: topic.id, field: 'title' })}
                    >
                      {t('addTitle')}
                    </h3>
                  )}

                  {/* Description (editable) */}
                  {editingField?.topicId === topic.id && editingField.field === 'description' ? (
                    <Textarea
                      value={topic.description}
                      onChange={(e) => updateTopicField(topic.id, 'description', e.target.value)}
                      onBlur={() => setEditingField(null)}
                      onKeyDown={(e) => { if (e.key === 'Escape') setEditingField(null) }}
                      autoFocus
                      className="text-sm mb-3 border border-palette-orange/40 rounded-md px-2 py-1 min-h-[80px] bg-transparent focus:ring-1 focus:ring-palette-orange/50 text-gray-600 dark:text-palette-cream/70 resize-none"
                    />
                  ) : topic.description ? (
                    <p
                      className="text-sm text-gray-600 dark:text-palette-cream/70 mb-3 cursor-text line-clamp-5 rounded px-1 -mx-1 hover:bg-gray-100 dark:hover:bg-palette-cream/5 transition-colors"
                      onClick={() => setEditingField({ topicId: topic.id, field: 'description' })}
                    >
                      {topic.description}
                    </p>
                  ) : (
                    <p
                      className="text-sm text-gray-400 dark:text-palette-cream/30 mb-3 cursor-text italic rounded px-1 -mx-1 hover:bg-gray-100 dark:hover:bg-palette-cream/5 transition-colors"
                      onClick={() => setEditingField({ topicId: topic.id, field: 'description' })}
                    >
                      {t('addDescription')}
                    </p>
                  )}

                  {/* Tags */}
                  {topic.tags && topic.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mb-4">
                      {topic.tags.map(tag => (
                        <span key={tag} className="text-xs bg-gray-100 dark:bg-palette-dark text-gray-600 dark:text-palette-cream/60 px-2 py-0.5 rounded-full">
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Reject/Accept Buttons */}
                <div className="flex items-center gap-2 pt-3 mt-auto border-t border-gray-100 dark:border-palette-cream/5">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => toggleTopicStatus(topic.id, 'rejected')}
                    className={cn(
                      'flex-1',
                      topic.status === 'rejected'
                        ? 'bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300 hover:bg-red-200 dark:hover:bg-red-900/40'
                        : 'text-gray-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20'
                    )}
                  >
                    <X className="h-4 w-4 mr-1" />
                    {t('topicRejected')}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => toggleTopicStatus(topic.id, 'accepted')}
                    className={cn(
                      'flex-1',
                      topic.status === 'accepted'
                        ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300 hover:bg-green-200 dark:hover:bg-green-900/40'
                        : 'text-gray-500 hover:text-green-600 hover:bg-green-50 dark:hover:bg-green-900/20'
                    )}
                  >
                    <Check className="h-4 w-4 mr-1" />
                    {t('topicAccepted')}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
