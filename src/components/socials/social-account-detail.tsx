'use client'

import React from 'react'
import { useTranslations } from 'next-intl'
import Image from 'next/image'
import Link from 'next/link'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  ArrowLeft,
  Mic,
  MicOff,
  FileText,
  ArrowRight,
  RefreshCw,
  Settings,
  Heart,
  MessageCircle,
  Repeat2,
  Eye,
  Loader2,
} from 'lucide-react'
import type { SocialAccount, ScheduledPost, PlatformMetrics } from '@/types/database'
import { resolveBilingualString, resolveBilingualArray } from '@/types/database'
import { cn } from '@/lib/utils'
import { getImageUrl } from '@/lib/image-utils'

interface AccountStats {
  total: number
  published: number
  scheduled: number
  draft: number
  failed: number
}

interface SocialAccountDetailProps {
  account: SocialAccount
  posts: ScheduledPost[]
  stats: AccountStats
  workspaceId: string
  locale: string
  onResyncVoice: () => void
  isResyncing?: boolean
}

const getPlatformIcon = (platform: string) => {
  switch (platform) {
    case 'linkedin':
      return { icon: 'in', isImage: false, color: '#0A66C2' }
    case 'x':
      return { icon: '\u{1D54F}', isImage: false, color: '#000000' }
    case 'facebook':
      return { icon: 'f', isImage: false, color: '#1877F2' }
    case 'threads':
      return { icon: '/threads-logo.webp', isImage: true, color: '#000000' }
    case 'youtube':
      return { icon: '/youtube-logo.svg', isImage: true, color: '#FFFFFF' }
    case 'instagram':
      return { icon: '/instagram-logo.png', isImage: true, color: undefined }
    case 'tiktok':
      return { icon: '/tiktok-logo.svg', isImage: true, color: '#000000' }
    case 'pinterest':
      return { icon: '/pinterest-logo.svg', isImage: true, color: '#FFFFFF' }
    default:
      return { icon: '?', isImage: false, color: '#6B7280' }
  }
}

const getAccountTypeLabel = (type?: string) => {
  switch (type) {
    case 'personal': return 'Personal'
    case 'organization': return 'Organization'
    case 'page': return 'Page'
    default: return ''
  }
}

const getInitials = (name: string) => {
  return name.split(' ').map(w => w[0]).join('').toUpperCase().slice(0, 2)
}

function HealthBadge({ status }: { status?: string }) {
  switch (status) {
    case 'healthy':
      return (
        <Badge className="bg-green-100 hover:bg-green-100 dark:bg-green-900/30 dark:hover:bg-green-900/30 text-green-700 dark:text-green-300 border-green-200 dark:border-green-700">
          Healthy
        </Badge>
      )
    case 'expiring_soon':
      return (
        <Badge className="bg-yellow-100 hover:bg-yellow-100 dark:bg-yellow-900/30 dark:hover:bg-yellow-900/30 text-yellow-700 dark:text-yellow-300 border-yellow-200 dark:border-yellow-700">
          Expiring Soon
        </Badge>
      )
    case 'expired':
      return (
        <Badge className="bg-red-100 hover:bg-red-100 dark:bg-red-900/30 dark:hover:bg-red-900/30 text-red-700 dark:text-red-300 border-red-200 dark:border-red-700">
          Expired
        </Badge>
      )
    case 'needs_reconnection':
      return (
        <Badge className="bg-orange-100 hover:bg-orange-100 dark:bg-orange-900/30 dark:hover:bg-orange-900/30 text-orange-700 dark:text-orange-300 border-orange-200 dark:border-orange-700">
          Needs Reconnection
        </Badge>
      )
    default:
      return (
        <Badge variant="outline" className="bg-gray-50 hover:bg-gray-50 dark:bg-palette-dark dark:hover:bg-palette-dark text-gray-600 dark:text-palette-cream/70 border-gray-200 dark:border-palette-cream/20">
          Unknown
        </Badge>
      )
  }
}

function PostStatusBadge({ status, t }: { status: string; t: (key: string) => string }) {
  switch (status) {
    case 'published':
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-green-900/30 text-green-300">
          {t('published')}
        </span>
      )
    case 'scheduled':
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-blue-900/30 text-blue-300">
          {t('scheduled')}
        </span>
      )
    case 'draft':
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-gray-700/50 text-gray-300">
          {t('draft')}
        </span>
      )
    case 'failed':
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-red-900/30 text-red-300">
          {t('failed')}
        </span>
      )
    default:
      return null
  }
}

export function SocialAccountDetail({
  account,
  posts,
  stats,
  workspaceId,
  locale,
  onResyncVoice,
  isResyncing = false,
}: SocialAccountDetailProps) {
  const t = useTranslations('socials.accountDetail')
  const tVoice = useTranslations('socials.accountDetail.voiceProfile')
  const tPosts = useTranslations('socials.accountDetail.recentPosts')
  const tStats = useTranslations('socials.accountDetail.stats')

  const platformIcon = getPlatformIcon(account.platform)
  const profileImageUrl = account.profileImageUrl ? getImageUrl(account.profileImageUrl) : null
  const shouldUseUnoptimized = ['tiktok', 'instagram', 'facebook'].includes(account.platform)
  const isLinkedInPersonal = account.platform === 'linkedin' && account.accountType === 'personal'
  const voiceAvailable = account.voiceProfileStatus === 'completed' && account.voiceAnalysis

  const sortedPosts = [...posts]
    .sort((a, b) => {
      const dateA = a.scheduledFor ? new Date(a.scheduledFor).getTime() : 0
      const dateB = b.scheduledFor ? new Date(b.scheduledFor).getTime() : 0
      return dateB - dateA
    })
    .slice(0, 10)

  const formatDateTime = (date: string | Date | undefined) => {
    if (!date) return ''
    const d = typeof date === 'string' ? new Date(date) : date
    return d.toLocaleDateString(locale, { month: 'short', day: 'numeric', year: 'numeric' }) +
      ' \u00B7 ' +
      d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
  }

  const getPostMetrics = (post: ScheduledPost) => {
    const platformMetrics = post.platformMetrics?.[account.platform as keyof typeof post.platformMetrics] as PlatformMetrics | undefined
    return platformMetrics?.metrics
  }

  const formatMetricNumber = (n: number) => {
    if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`
    if (n >= 1000) return `${(n / 1000).toFixed(1)}K`
    return n.toString()
  }

  return (
    <div className="flex flex-col gap-6 md:gap-8">
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 text-sm">
        <Link
          href={`/${locale}/workspace/${workspaceId}/socials`}
          className="flex items-center gap-1.5 text-gray-500 dark:text-palette-cream/50 hover:text-gray-700 dark:hover:text-palette-cream/70 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          {t('backToSocials')}
        </Link>
        <span className="text-gray-400 dark:text-palette-cream/30">/</span>
        <span className="text-gray-900 dark:text-palette-cream font-medium">{account.accountName}</span>
      </div>

      {/* Account Header */}
      <div className="flex items-center gap-5">
        {/* Avatar with platform badge */}
        <div className="relative flex-shrink-0">
          <Avatar className="w-16 h-16 border-2 border-gray-200 dark:border-palette-cream/20">
            {profileImageUrl ? (
              shouldUseUnoptimized ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={profileImageUrl}
                  alt={account.accountName}
                  className="w-full h-full object-cover rounded-full"
                  crossOrigin="anonymous"
                  referrerPolicy="no-referrer"
                  onError={(e) => { (e.target as HTMLImageElement).style.display = 'none' }}
                />
              ) : (
                <Image
                  src={profileImageUrl}
                  alt={account.accountName}
                  fill
                  sizes="64px"
                  className="object-cover"
                  onError={(e) => { (e.target as HTMLImageElement).style.display = 'none' }}
                />
              )
            ) : null}
            <AvatarFallback className="bg-gradient-to-br from-gray-400 to-gray-600 text-white font-bold text-lg">
              {getInitials(account.accountName)}
            </AvatarFallback>
          </Avatar>
          <div
            className={cn(
              'absolute -bottom-1 -right-1 rounded-full flex items-center justify-center border-2 border-white dark:border-palette-dark shadow-md',
              'w-6 h-6',
              platformIcon.isImage ? 'p-0.5' : ''
            )}
            style={{
              backgroundColor: platformIcon.color,
              ...(account.platform === 'instagram' ? { backgroundImage: 'linear-gradient(to right, #E4405F, #FCAF45)' } : {}),
            }}
          >
            {platformIcon.isImage ? (
              <Image
                src={platformIcon.icon}
                alt={account.platform}
                width={20}
                height={20}
                className={cn(
                  'object-contain w-full h-full',
                  account.platform === 'tiktok' ? 'brightness-0 invert' : ''
                )}
              />
            ) : (
              <span className="text-white font-bold text-xs">{platformIcon.icon}</span>
            )}
          </div>
        </div>

        {/* Account info */}
        <div className="flex flex-col gap-1 min-w-0">
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="text-xl md:text-2xl font-semibold text-gray-900 dark:text-palette-cream">
              {account.accountName}
            </h1>
            <HealthBadge status={account.tokenHealthStatus} />
          </div>
          <div className="flex items-center gap-2 text-sm text-gray-500 dark:text-palette-cream/50">
            <span>{account.accountHandle}</span>
            {account.accountType && (
              <>
                <span>\u00B7</span>
                <span>{getAccountTypeLabel(account.accountType)}</span>
              </>
            )}
          </div>
        </div>

        {/* Actions pushed right */}
        <div className="flex items-center gap-2 ml-auto flex-shrink-0">
          <Link href={`/${locale}/workspace/${workspaceId}/socials`}>
            <Button variant="outline" size="sm" className="gap-1.5 dark:border-palette-cream/20 dark:text-palette-cream/70 dark:hover:text-palette-cream">
              <Settings className="w-4 h-4" />
              {t('manage')}
            </Button>
          </Link>
          {!isLinkedInPersonal && (
            <Button
              size="sm"
              onClick={onResyncVoice}
              disabled={isResyncing}
              className="gap-1.5 bg-orange-500 hover:bg-orange-600 text-white"
            >
              {isResyncing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <RefreshCw className="w-4 h-4" />
              )}
              {isResyncing ? t('resyncingVoice') : t('resyncVoice')}
            </Button>
          )}
        </div>
      </div>

      {/* Stats Row */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 md:gap-4">
        {[
          { label: tStats('totalPosts'), value: stats.total, color: 'text-gray-900 dark:text-palette-cream' },
          { label: tStats('published'), value: stats.published, color: 'text-green-600 dark:text-green-400' },
          { label: tStats('scheduled'), value: stats.scheduled, color: 'text-blue-600 dark:text-blue-400' },
          { label: tStats('drafts'), value: stats.draft, color: 'text-gray-900 dark:text-palette-cream' },
          { label: tStats('failed'), value: stats.failed, color: stats.failed > 0 ? 'text-red-600 dark:text-red-400' : 'text-gray-400 dark:text-palette-cream/40' },
        ].map((stat) => (
          <div
            key={stat.label}
            className="flex flex-col gap-1 p-4 md:p-5 rounded-lg bg-white dark:bg-palette-dark-lighter border border-gray-200 dark:border-palette-cream/10"
          >
            <span className="text-xs font-medium text-gray-500 dark:text-palette-cream/50 uppercase tracking-wide">
              {stat.label}
            </span>
            <span className={cn('text-2xl font-bold', stat.color)}>
              {stat.value}
            </span>
          </div>
        ))}
      </div>

      {/* Two Column Content */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Voice Profile Card */}
        <div className="rounded-lg bg-white dark:bg-palette-dark-lighter border border-gray-200 dark:border-palette-cream/10 overflow-hidden">
          {/* Card Header */}
          <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200 dark:border-palette-cream/10">
            <div className="flex items-center gap-2.5">
              <Mic className="w-4 h-4 text-amber-500 dark:text-palette-gold" />
              <h2 className="text-base font-semibold text-gray-900 dark:text-palette-cream">{tVoice('title')}</h2>
            </div>
            {voiceAvailable && (
              <Badge className="bg-green-100 hover:bg-green-100 dark:bg-green-900/30 dark:hover:bg-green-900/30 text-green-700 dark:text-green-300 border-green-200 dark:border-green-700">
                <Mic className="w-3 h-3 mr-1" />
                Ready {account.voicePostCount ? `\u00B7 ${account.voicePostCount} posts` : ''}
              </Badge>
            )}
          </div>

          {/* Card Body */}
          <div className="p-5">
            {isLinkedInPersonal ? (
              <div className="flex flex-col items-center gap-3 py-8 text-center">
                <MicOff className="w-8 h-8 text-gray-400 dark:text-palette-cream/30" />
                <p className="text-sm text-gray-500 dark:text-palette-cream/50">{tVoice('notAvailable')}</p>
              </div>
            ) : !voiceAvailable ? (
              <div className="flex flex-col items-center gap-3 py-8 text-center">
                <MicOff className="w-8 h-8 text-gray-400 dark:text-palette-cream/30" />
                <p className="text-sm text-gray-500 dark:text-palette-cream/50">{tVoice('empty')}</p>
                <Button size="sm" variant="outline" onClick={onResyncVoice} disabled={isResyncing} className="mt-2 gap-1.5">
                  <RefreshCw className="w-3.5 h-3.5" />
                  {t('resyncVoice')}
                </Button>
              </div>
            ) : (
              <VoiceProfileContent analysis={account.voiceAnalysis!} locale={locale} tVoice={tVoice} />
            )}
          </div>
        </div>

        {/* Recent Posts Card */}
        <div className="rounded-lg bg-white dark:bg-palette-dark-lighter border border-gray-200 dark:border-palette-cream/10 overflow-hidden">
          {/* Card Header */}
          <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200 dark:border-palette-cream/10">
            <div className="flex items-center gap-2.5">
              <FileText className="w-4 h-4 text-amber-500 dark:text-palette-gold" />
              <h2 className="text-base font-semibold text-gray-900 dark:text-palette-cream">{tPosts('title')}</h2>
            </div>
            {posts.length > 0 && (
              <Link
                href={`/${locale}/workspace/${workspaceId}/posts`}
                className="flex items-center gap-1 text-xs font-medium text-gray-500 dark:text-palette-cream/50 hover:text-gray-700 dark:hover:text-palette-cream/70 transition-colors px-2.5 py-1.5 rounded border border-gray-200 dark:border-palette-cream/15"
              >
                {tPosts('viewAll')}
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            )}
          </div>

          {/* Posts List */}
          <div className="divide-y divide-gray-200 dark:divide-palette-cream/10">
            {sortedPosts.length === 0 ? (
              <div className="flex flex-col items-center gap-3 py-12 text-center px-5">
                <FileText className="w-8 h-8 text-gray-400 dark:text-palette-cream/30" />
                <p className="text-sm text-gray-500 dark:text-palette-cream/50">{tPosts('empty')}</p>
              </div>
            ) : (
              sortedPosts.map((post) => {
                const metrics = getPostMetrics(post)
                const postText = post.platformTexts?.[account.platform] || post.content?.text || ''

                return (
                  <div key={post.id} className="px-5 py-4 flex flex-col gap-2">
                    {/* Date + Status */}
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-gray-400 dark:text-palette-cream/40">
                        {post.status === 'draft' ? tPosts('draft') : formatDateTime(post.scheduledFor)}
                      </span>
                      <PostStatusBadge status={post.status} t={tPosts} />
                    </div>

                    {/* Post text */}
                    <p className="text-sm text-gray-700 dark:text-palette-cream/80 line-clamp-3 leading-relaxed">
                      {postText}
                    </p>

                    {/* Metrics */}
                    {metrics && (
                      <div className="flex items-center gap-4 mt-1">
                        {metrics.likes > 0 && (
                          <span className="flex items-center gap-1 text-xs text-gray-400 dark:text-palette-cream/40">
                            <Heart className="w-3.5 h-3.5" />
                            {formatMetricNumber(metrics.likes)}
                          </span>
                        )}
                        {metrics.comments > 0 && (
                          <span className="flex items-center gap-1 text-xs text-gray-400 dark:text-palette-cream/40">
                            <MessageCircle className="w-3.5 h-3.5" />
                            {formatMetricNumber(metrics.comments)}
                          </span>
                        )}
                        {metrics.shares > 0 && (
                          <span className="flex items-center gap-1 text-xs text-gray-400 dark:text-palette-cream/40">
                            <Repeat2 className="w-3.5 h-3.5" />
                            {formatMetricNumber(metrics.shares)}
                          </span>
                        )}
                        {metrics.impressions > 0 && (
                          <span className="flex items-center gap-1 text-xs text-gray-400 dark:text-palette-cream/40">
                            <Eye className="w-3.5 h-3.5" />
                            {formatMetricNumber(metrics.impressions)}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                )
              })
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

function VoiceSection({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[11px] font-semibold text-gray-400 dark:text-palette-cream/40 uppercase tracking-wider">
        {label}
      </span>
      {children}
    </div>
  )
}

function VoiceProfileContent({
  analysis,
  locale,
  tVoice,
}: {
  analysis: NonNullable<SocialAccount['voiceAnalysis']>
  locale: string
  tVoice: (key: string) => string
}) {
  const tones = resolveBilingualArray(analysis.toneDescriptors, locale)
  const writingStyle = resolveBilingualString(analysis.writingStyle, locale)
  const vocabularyLevel = resolveBilingualString(analysis.vocabularyLevel, locale)
  const emojiUsage = resolveBilingualString(analysis.emojiUsage, locale)
  const hashtagStyle = resolveBilingualString(analysis.hashtagStyle, locale)
  const contentThemes = resolveBilingualArray(analysis.contentThemes, locale)
  const examplePhrases = resolveBilingualArray(analysis.examplePhrases, locale)
  const ctaPatterns = resolveBilingualString(analysis.ctaPatterns, locale)
  const uniqueMannerisms = resolveBilingualString(analysis.uniqueMannerisms, locale)

  return (
    <div className="flex flex-col gap-5">
      {/* Tone */}
      <VoiceSection label={tVoice('tone')}>
        <div className="flex flex-wrap gap-2">
          {tones.map((tone) => (
            <span
              key={tone}
              className="px-3 py-1 rounded-full text-xs font-medium bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-700/50"
            >
              {tone}
            </span>
          ))}
        </div>
      </VoiceSection>

      {/* Writing Style */}
      <VoiceSection label={tVoice('writingStyle')}>
        <p className="text-sm text-gray-600 dark:text-palette-cream/70 leading-relaxed">
          {writingStyle}
        </p>
      </VoiceSection>

      {/* Metadata Row */}
      <div className="grid grid-cols-3 gap-4">
        <VoiceSection label={tVoice('vocabulary')}>
          <p className="text-sm text-gray-900 dark:text-palette-cream">{vocabularyLevel}</p>
        </VoiceSection>
        <VoiceSection label={tVoice('emojiUsage')}>
          <p className="text-sm text-gray-900 dark:text-palette-cream">{emojiUsage}</p>
        </VoiceSection>
        <VoiceSection label={tVoice('hashtags')}>
          <p className="text-sm text-gray-900 dark:text-palette-cream">{hashtagStyle}</p>
        </VoiceSection>
      </div>

      {/* Content Themes */}
      <VoiceSection label={tVoice('contentThemes')}>
        <div className="flex flex-wrap gap-2">
          {contentThemes.map((theme) => (
            <span
              key={theme}
              className="px-3 py-1 rounded-full text-xs font-medium bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-700/50"
            >
              {theme}
            </span>
          ))}
        </div>
      </VoiceSection>

      {/* Example Phrases */}
      {examplePhrases.length > 0 && (
        <VoiceSection label={tVoice('examplePhrases')}>
          <div className="flex flex-col gap-2">
            {examplePhrases.slice(0, 3).map((phrase, i) => (
              <p key={i} className="text-sm text-gray-600 dark:text-palette-cream/70 italic pl-3 border-l-2 border-amber-400 dark:border-palette-gold">
                &ldquo;{phrase}&rdquo;
              </p>
            ))}
          </div>
        </VoiceSection>
      )}

      {/* CTA Patterns */}
      <VoiceSection label={tVoice('ctaPatterns')}>
        <p className="text-sm text-gray-600 dark:text-palette-cream/70 leading-relaxed">
          {ctaPatterns}
        </p>
      </VoiceSection>

      {/* Unique Mannerisms */}
      <VoiceSection label={tVoice('uniqueMannerisms')}>
        <p className="text-sm text-gray-600 dark:text-palette-cream/70 leading-relaxed">
          {uniqueMannerisms}
        </p>
      </VoiceSection>
    </div>
  )
}
