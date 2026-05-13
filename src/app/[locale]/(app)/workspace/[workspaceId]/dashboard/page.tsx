'use client'

import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import Image from 'next/image'
import { useParams } from 'next/navigation'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { SocialsTab } from '@/components/workspace/socials-tab'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { ArrowRight, Sparkles, CheckCircle2, ExternalLink, ChevronDown, Check } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { Link } from '@/i18n/routing'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import type { ScheduledPost, SocialAccount } from '@/types/database'
import { cn } from '@/lib/utils'

const PLATFORM_COLORS: Record<string, string> = {
  linkedin: '#0077B5',
  x: '#1A1A1A',
  twitter: '#1A1A1A',
  instagram: '#E1306C',
  facebook: '#1877F2',
  tiktok: '#000000',
  threads: '#000000',
  youtube: '#FF0000',
  pinterest: '#E60023',
}

interface UsageData {
  plan: 'free' | 'solo'
  effectivePlan?: 'free' | 'solo'
  subscriptionStatus: string
  usage: {
    socialAccounts: { current: number; limit: number | null }
    monthlyPosts: { current: number; limit: number | null }
  }
}

export default function DashboardPage() {
  const params = useParams()
  const workspaceId = params.workspaceId as string
  const { currentWorkspace, scheduledPosts, loading } = useWorkspace()
  const { user, loading: authLoading } = useAuth()
  const { socialAccounts } = useSocialAccounts()
  const t = useTranslations('usage')

  const [usageData, setUsageData] = useState<UsageData | null>(null)
  const [dashboardLoaded, setDashboardLoaded] = useState(false)
  const [mcpClients, setMcpClients] = useState<{ clientId: string; clientName: string; lastActiveAt: string | null }[]>([])
  const [mcpActivity, setMcpActivity] = useState<{ clientName: string; toolName: string; calledAt: string | null }[]>([])

  useEffect(() => {
    if (authLoading || !user) return
    const fetchData = async () => {
      try {
        const token = await user.getIdToken()
        const [usageRes, mcpRes, activityRes] = await Promise.all([
          fetch('/api/user/usage', { headers: { Authorization: `Bearer ${token}` } }),
          fetch('/api/user/mcp-clients', { headers: { Authorization: `Bearer ${token}` } }),
          fetch('/api/user/mcp-activity', { headers: { Authorization: `Bearer ${token}` } }),
        ])
        if (usageRes.ok) setUsageData(await usageRes.json())
        if (mcpRes.ok) setMcpClients((await mcpRes.json()).clients || [])
        if (activityRes.ok) setMcpActivity((await activityRes.json()).activity || [])
      } catch (error) {
        console.error('Error fetching dashboard data:', error)
        toast.error(t('failedToLoad'))
      } finally {
        setDashboardLoaded(true)
      }
    }
    fetchData()
  }, [user, authLoading, t])

  // ---- derived data ----
  const workspacePosts = useMemo(
    () => scheduledPosts.filter((p) => p.workspaceId === workspaceId),
    [scheduledPosts, workspaceId]
  )

  const startOfWeek = useMemo(() => {
    const d = new Date()
    const day = d.getDay() // 0 = Sun
    const diff = day === 0 ? 6 : day - 1 // back to Monday
    d.setDate(d.getDate() - diff)
    d.setHours(0, 0, 0, 0)
    return d
  }, [])

  const stats = useMemo(() => {
    const draftsThisWeek = workspacePosts.filter(
      (p) => p.status === 'draft' && new Date(p.createdAt as unknown as string) >= startOfWeek
    ).length
    const scheduled = workspacePosts.filter((p) => p.status === 'scheduled').length
    const publishedThisWeek = workspacePosts.filter(
      (p) => p.status === 'published' && p.publishedAt && new Date(p.publishedAt as unknown as string) >= startOfWeek
    ).length
    const aiActionsThisWeek = mcpActivity.filter(
      (a) => a.calledAt && new Date(a.calledAt) >= startOfWeek
    ).length
    return { draftsThisWeek, scheduled, publishedThisWeek, aiActionsThisWeek }
  }, [workspacePosts, mcpActivity, startOfWeek])

  // Real today copy: "Your AI drafted X posts and scheduled Y of them."
  const todayDraftCount = useMemo(() => {
    const startOfToday = new Date()
    startOfToday.setHours(0, 0, 0, 0)
    return workspacePosts.filter(
      (p) => p.createdAt && new Date(p.createdAt as unknown as string) >= startOfToday
    ).length
  }, [workspacePosts])

  const todayScheduledCount = useMemo(() => {
    const startOfToday = new Date()
    startOfToday.setHours(0, 0, 0, 0)
    return workspacePosts.filter(
      (p) =>
        p.status === 'scheduled' &&
        p.createdAt &&
        new Date(p.createdAt as unknown as string) >= startOfToday
    ).length
  }, [workspacePosts])

  const upcomingPosts = useMemo(
    () =>
      workspacePosts
        .filter((p) => p.status === 'scheduled' && p.scheduledFor)
        .sort(
          (a, b) =>
            new Date(a.scheduledFor as unknown as string).getTime() -
            new Date(b.scheduledFor as unknown as string).getTime()
        )
        .slice(0, 2),
    [workspacePosts]
  )

  const recentPosts = useMemo(
    () =>
      workspacePosts
        .slice()
        .sort((a, b) => {
          const aTime = new Date((a.updatedAt ?? a.createdAt) as unknown as string).getTime()
          const bTime = new Date((b.updatedAt ?? b.createdAt) as unknown as string).getTime()
          return bTime - aTime
        })
        .slice(0, 5),
    [workspacePosts]
  )

  // ---- helpers ----
  const formatWeekdayDate = (d: Date) =>
    d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })

  const formatRelativeDay = (date: Date) => {
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const target = new Date(date)
    target.setHours(0, 0, 0, 0)
    const diffDays = Math.round((target.getTime() - today.getTime()) / 86400000)
    if (diffDays === 0) return 'Today'
    if (diffDays === 1) return 'Tomorrow'
    if (diffDays === -1) return 'Yesterday'
    if (diffDays > 0 && diffDays < 7) return date.toLocaleDateString(undefined, { weekday: 'long' })
    return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  }

  const formatTime = (date: Date) =>
    date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false })

  const formatActivityTimestamp = (calledAt: string | null) => {
    if (!calledAt) return ''
    const d = new Date(calledAt)
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const target = new Date(d)
    target.setHours(0, 0, 0, 0)
    if (target.getTime() === today.getTime()) return formatTime(d)
    if ((today.getTime() - target.getTime()) / 86400000 === 1) return 'Yesterday'
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  }

  const dedupedMcpClients = useMemo(
    () =>
      Array.from(
        mcpClients
          .filter((c) => c.clientName?.toLowerCase() !== 'mcp cli proxy')
          .reduce((map, client) => {
            if (!map.has(client.clientName)) map.set(client.clientName, client)
            return map
          }, new Map<string, typeof mcpClients[0]>()).values()
      ),
    [mcpClients]
  )

  const hasConnectedSocials = (usageData?.usage.socialAccounts.current ?? 0) > 0
  const hasConnectedMcp = dedupedMcpClients.length > 0
  const showQuickstart = dashboardLoaded && (!hasConnectedSocials || !hasConnectedMcp)

  if (loading || !currentWorkspace) {
    return (
      <div className="flex items-center justify-center h-full w-full bg-[#FDFCF9]">
        <BrandedLoading />
      </div>
    )
  }

  const today = new Date()

  return (
    <div className="flex-1 overflow-auto bg-[#FDFCF9] text-[#1A1A1A]">
      <div className="max-w-[1280px] mx-auto px-6 md:px-10 py-5 md:py-6 flex flex-col gap-5">
        {/* Header */}
        <div className="flex items-baseline justify-between gap-4 flex-wrap">
          <h1 className="font-sans font-semibold text-[#1A1A1A] text-[18px] tracking-[-0.005em]">
            {todayDraftCount > 0
              ? `${todayDraftCount} ${todayDraftCount === 1 ? 'draft' : 'drafts'} today${todayScheduledCount > 0 ? ` · ${todayScheduledCount} scheduled` : ''}`
              : showQuickstart
              ? 'Welcome'
              : 'Dashboard'}
          </h1>
          <span className="font-sans text-[12px] text-[#777777]">
            {formatWeekdayDate(today)}
          </span>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 md:grid-cols-4 bg-[#FDFCF9] border border-[#E5E2DC]">
          <Stat label="Drafts this week" value={stats.draftsThisWeek} hint={stats.draftsThisWeek > 0 ? 'across your AI tools' : undefined} divider />
          <Stat
            label="Scheduled"
            value={stats.scheduled}
            hint={
              upcomingPosts[0]?.scheduledFor
                ? `next ${formatRelativeDay(new Date(upcomingPosts[0].scheduledFor as unknown as string)).toLowerCase()}, ${formatTime(new Date(upcomingPosts[0].scheduledFor as unknown as string))}`
                : 'nothing queued'
            }
            divider
          />
          <Stat label="Published this week" value={stats.publishedThisWeek} hint={hasConnectedSocials ? `${usageData?.usage.socialAccounts.current ?? 0} accounts` : undefined} divider />
          <Stat label="AI actions" value={stats.aiActionsThisWeek} hint={dedupedMcpClients.length > 0 ? `${dedupedMcpClients.length} ${dedupedMcpClients.length === 1 ? 'tool' : 'tools'}` : undefined} />
        </div>

        {/* Quickstart prompt for new users */}
        {showQuickstart && (
          <Quickstart
            workspaceId={workspaceId}
            hasConnectedSocials={hasConnectedSocials}
            hasConnectedMcp={hasConnectedMcp}
          />
        )}

        {/* Connected accounts */}
        {socialAccounts.length > 0 && (
          <ConnectedAccounts
            workspaceId={workspaceId}
            accounts={socialAccounts}
          />
        )}

        {/* Publishing activity */}
        <ContributionGraph posts={workspacePosts} />

        {/* Two-column: activity feed + scheduled queue */}
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-5 items-start">
          {/* Left — Activity */}
          <div className="flex flex-col gap-3 min-w-0">
            <div className="flex items-center justify-between gap-4">
              <h2 className="font-sans font-semibold text-[14px] text-[#1A1A1A]">
                Recent posts
              </h2>
              {workspacePosts.length > 5 && (
                <Link
                  href={`/workspace/${workspaceId}/posts`}
                  className="font-sans text-[12px] font-medium text-[#FF6D1F] hover:text-[#FF6D1F]/80"
                >
                  View all →
                </Link>
              )}
            </div>
            <div className="bg-[#FDFCF9] border border-[#E5E2DC]">
              {recentPosts.length === 0 ? (
                <div className="flex items-center justify-center py-10 px-6 text-center">
                  <p className="font-sans text-[13px] text-[#777777]">
                    No posts yet. Ask your AI to draft one.
                  </p>
                </div>
              ) : (
                recentPosts.map((post, i) => {
                  const platform = post.platforms?.[0] || 'linkedin'
                  const preview = post.content?.text || ''
                  const stamp = (post.updatedAt ?? post.createdAt) as unknown as string
                  const statusLabel =
                    post.status === 'published'
                      ? 'Published'
                      : post.status === 'scheduled'
                      ? 'Scheduled'
                      : post.status === 'failed'
                      ? 'Failed'
                      : 'Draft'
                  const statusColor =
                    post.status === 'published'
                      ? 'text-[#16A34A]'
                      : post.status === 'scheduled'
                      ? 'text-[#FF6D1F]'
                      : post.status === 'failed'
                      ? 'text-[#DC2626]'
                      : 'text-[#777777]'
                  return (
                    <Link
                      key={post.id}
                      href={`/workspace/${workspaceId}/compose?postId=${post.id}` as never}
                      className={`group flex items-center gap-4 px-4 py-3 hover:bg-[#FAF7F1] transition-colors overflow-hidden ${i < recentPosts.length - 1 ? 'border-b border-[#E5E2DC]' : ''}`}
                    >
                      <div className="flex flex-col w-24 shrink-0">
                        <span className="font-sans text-[12px] font-medium text-[#1A1A1A]">
                          {formatActivityTimestamp(stamp)}
                        </span>
                        <span className={`font-sans text-[11px] font-medium ${statusColor}`}>
                          {statusLabel}
                        </span>
                      </div>
                      <div className="flex-1 min-w-0 flex items-center gap-2">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ background: PLATFORM_COLORS[platform.toLowerCase()] || '#1A1A1A' }}
                        />
                        <span className="font-sans text-[13px] text-[#1A1A1A] truncate">
                          {preview || <span className="italic text-[#999999]">Empty post</span>}
                        </span>
                      </div>
                    </Link>
                  )
                })
              )}
            </div>
          </div>

          {/* Right — Next up */}
          <div className="flex flex-col gap-3 min-w-0">
            <div className="flex items-center justify-between gap-4">
              <h2 className="font-sans font-semibold text-[14px] text-[#1A1A1A]">Next up</h2>
              <Link
                href={`/workspace/${workspaceId}/calendar`}
                className="font-sans text-[12px] font-medium text-[#FF6D1F] hover:text-[#FF6D1F]/80"
              >
                Calendar →
              </Link>
            </div>

            {upcomingPosts.length === 0 ? (
              <div className="flex flex-col gap-1.5 px-4 py-4 bg-[#FDFCF9] border border-[#E5E2DC]">
                <p className="font-sans text-[13px] font-medium text-[#1A1A1A]">
                  Nothing scheduled
                </p>
                <p className="font-sans text-[12px] text-[#777777] leading-[1.5]">
                  Try <span className="font-mono text-[11px]">&ldquo;schedule this for tomorrow 9am&rdquo;</span>
                </p>
              </div>
            ) : (
              upcomingPosts.map((post) => {
                const platform = post.platforms?.[0] || 'linkedin'
                const scheduled = new Date(post.scheduledFor as unknown as string)
                const preview = post.content?.text || ''
                return (
                  <Link
                    key={post.id}
                    href={`/workspace/${workspaceId}/compose?postId=${post.id}` as never}
                    className="group flex flex-col gap-2 px-4 py-3 bg-[#FDFCF9] border border-[#E5E2DC] hover:border-[#FF6D1F] transition-colors"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="w-2 h-2 rounded-full"
                          style={{ background: PLATFORM_COLORS[platform.toLowerCase()] || '#1A1A1A' }}
                        />
                        <span className="font-sans text-[11px] font-medium text-[#555555] capitalize">
                          {platform}
                        </span>
                      </div>
                      <span className="font-sans text-[11px] font-medium text-[#FF6D1F]">
                        {formatRelativeDay(scheduled)}, {formatTime(scheduled)}
                      </span>
                    </div>
                    <p className="font-sans text-[13px] text-[#1A1A1A] leading-[1.45] line-clamp-3">
                      {preview.slice(0, 140)}{preview.length > 140 ? '…' : ''}
                    </p>
                  </Link>
                )
              })
            )}

            {upcomingPosts.length > 0 && stats.draftsThisWeek === 0 && (
              <div className="flex items-center gap-2 px-4 py-3 bg-[#F1F8F4] border border-[#BBE3C9]">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#16A34A] shrink-0" />
                <span className="font-sans text-[12px] text-[#1A1A1A]">
                  Nothing needs your attention
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

/* -------------------------------- helpers -------------------------------- */

function Stat({
  label,
  value,
  hint,
  divider,
}: {
  label: string
  value: number | string
  hint?: string
  divider?: boolean
}) {
  return (
    <div
      className={`flex flex-col gap-1 px-4 py-3.5 ${divider ? 'md:border-r md:border-[#E5E2DC]' : ''}`}
    >
      <span className="font-sans text-[11px] font-medium text-[#777777]">
        {label}
      </span>
      <span className="font-sans font-semibold text-[24px] leading-none tracking-[-0.01em] text-[#1A1A1A] tabular-nums">
        {value}
      </span>
      {hint && (
        <span className="font-sans text-[11px] text-[#999999] mt-0.5">{hint}</span>
      )}
    </div>
  )
}

function Quickstart({
  workspaceId,
  hasConnectedSocials,
  hasConnectedMcp,
}: {
  workspaceId: string
  hasConnectedSocials: boolean
  hasConnectedMcp: boolean
}) {
  return (
    <section className="flex flex-col gap-3 p-4 md:p-5 bg-[#FFF7F2] border border-[#F7D6C1]">
      <div className="flex items-center gap-2">
        <Sparkles className="w-3.5 h-3.5 text-[#FF6D1F]" />
        <h2 className="font-sans font-semibold text-[#1A1A1A] text-[14px]">
          Two quick steps to get started
        </h2>
      </div>
      <div className="flex flex-col gap-2">
        <QuickstartStep
          n={1}
          title="Connect a social account"
          description="So Antwork has somewhere to publish."
          done={hasConnectedSocials}
          href={`/workspace/${workspaceId}/socials`}
          ctaLabel="Connect"
        />
        <QuickstartStep
          n={2}
          title="Install Antwork in your AI"
          description="So your AI can ask Antwork to do things."
          done={hasConnectedMcp}
          href={`/workspace/${workspaceId}/connect-ai`}
          ctaLabel="Install"
        />
      </div>
      {!hasConnectedSocials && (
        <div className="mt-1">
          <SocialsTab workspaceId={workspaceId} hideHeader />
        </div>
      )}
    </section>
  )
}

function ConnectedAccounts({
  workspaceId,
  accounts,
}: {
  workspaceId: string
  accounts: SocialAccount[]
}) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <h2 className="font-sans font-semibold text-[14px] text-[#1A1A1A]">
          Connected accounts
          <span className="ml-2 font-normal text-[12px] text-[#777777]">
            ({accounts.length})
          </span>
        </h2>
        <Link
          href={`/workspace/${workspaceId}/socials`}
          className="font-sans text-[12px] font-medium text-[#FF6D1F] hover:text-[#FF6D1F]/80"
        >
          Manage →
        </Link>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 bg-[#FDFCF9] border border-[#E5E2DC]">
        {accounts.map((acc, i) => {
          const url = externalProfileUrl(acc)
          const handleText = acc.accountHandle && acc.accountHandle !== acc.accountName
            ? acc.accountHandle.startsWith('@')
              ? acc.accountHandle
              : `@${acc.accountHandle}`
            : platformLabel(acc.platform)
          const initials = (acc.accountName || acc.platform || '?')
            .split(/\s+/)
            .map((p) => p[0])
            .filter(Boolean)
            .slice(0, 2)
            .join('')
            .toUpperCase()
          const platformIcon = getPlatformIcon(acc.platform)

          // Right-side border for grid separation (mirrors stats grid pattern)
          const borderClasses = [
            i % 2 === 0 ? 'sm:border-r sm:border-[#E5E2DC]' : '',
            i % 3 !== 2 ? 'lg:border-r lg:border-[#E5E2DC]' : '',
            i % 4 !== 3 ? 'xl:border-r xl:border-[#E5E2DC]' : '',
            // Bottom border for all rows except the visual last row (handled by container's own bottom border)
            i < accounts.length - 4 ? 'xl:border-b xl:border-[#E5E2DC]' : '',
            i < accounts.length - 3 ? 'lg:border-b lg:border-[#E5E2DC]' : '',
            i < accounts.length - 2 ? 'sm:border-b sm:border-[#E5E2DC]' : '',
            i < accounts.length - 1 ? 'border-b border-[#E5E2DC]' : '',
          ].join(' ')

          const inner = (
            <>
              {/* Avatar with platform badge — matches the socials page */}
              <div className="relative shrink-0">
                <div className="w-9 h-9 rounded-full bg-[#F0EDE5] border border-[#E5E2DC] overflow-hidden flex items-center justify-center">
                  {acc.profileImageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={acc.profileImageUrl}
                      alt={acc.accountName}
                      className="w-full h-full object-cover"
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).style.display = 'none'
                      }}
                    />
                  ) : (
                    <span className="font-sans font-semibold text-[11px] text-[#555555]">
                      {initials}
                    </span>
                  )}
                </div>
                {platformIcon.src && (
                  <div
                    className="absolute -bottom-0.5 -right-0.5 w-[18px] h-[18px] rounded-full bg-[#FDFCF9] border border-[#E5E2DC] flex items-center justify-center"
                    title={platformLabel(acc.platform)}
                  >
                    <Image
                      src={platformIcon.src}
                      alt={acc.platform}
                      width={11}
                      height={11}
                      className={cn('object-contain', platformIcon.invert && 'brightness-0')}
                      unoptimized={platformIcon.unoptimized}
                    />
                  </div>
                )}
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="font-sans text-[13px] font-medium text-[#1A1A1A] truncate">
                    {acc.accountName}
                  </span>
                  {acc.tokenHealthStatus === 'needs_reconnection' && (
                    <span
                      className="w-1.5 h-1.5 rounded-full bg-[#DC2626] shrink-0"
                      title="Needs reconnection"
                    />
                  )}
                </div>
                <span className="font-sans text-[11px] text-[#777777] truncate block">
                  {handleText}
                </span>
              </div>

              {url && (
                <ExternalLink className="w-3.5 h-3.5 text-[#999999] shrink-0 group-hover:text-[#FF6D1F] transition-colors" />
              )}
            </>
          )

          const baseClasses = `group flex items-center gap-3 px-4 py-3 hover:bg-[#FAF7F1] transition-colors min-w-0 ${borderClasses}`

          return url ? (
            <a
              key={acc.id}
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className={baseClasses}
            >
              {inner}
            </a>
          ) : (
            <div key={acc.id} className={baseClasses}>
              {inner}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function externalProfileUrl(acc: SocialAccount): string | null {
  const handle = (acc.accountHandle || '').replace(/^@/, '').trim()
  switch (acc.platform) {
    case 'linkedin':
      if (!handle) return null
      return acc.accountType === 'organization'
        ? `https://www.linkedin.com/company/${handle}`
        : `https://www.linkedin.com/in/${handle}`
    case 'x':
      return handle ? `https://x.com/${handle}` : null
    case 'instagram':
      return handle ? `https://instagram.com/${handle}` : null
    case 'threads':
      return handle ? `https://www.threads.net/@${handle}` : null
    case 'facebook':
      if (acc.accountId) return `https://facebook.com/${acc.accountId}`
      return handle ? `https://facebook.com/${handle}` : null
    case 'tiktok':
      return handle ? `https://www.tiktok.com/@${handle}` : null
    case 'youtube':
      if (handle) return `https://www.youtube.com/@${handle}`
      return acc.accountId ? `https://www.youtube.com/channel/${acc.accountId}` : null
    case 'pinterest':
      return handle ? `https://www.pinterest.com/${handle}` : null
    default:
      return null
  }
}

function platformLabel(platform: string): string {
  switch (platform) {
    case 'x': return 'X'
    case 'linkedin': return 'LinkedIn'
    case 'instagram': return 'Instagram'
    case 'threads': return 'Threads'
    case 'facebook': return 'Facebook'
    case 'tiktok': return 'TikTok'
    case 'youtube': return 'YouTube'
    case 'pinterest': return 'Pinterest'
    default: return platform
  }
}

// Same shape as the connected-accounts-table on the socials page —
// keeps the avatar + platform-badge pattern visually consistent.
function getPlatformIcon(platform: string): { src: string; invert?: boolean; unoptimized?: boolean } {
  switch (platform) {
    case 'linkedin':
      return { src: '/linkedin-logo.svg' }
    case 'x':
      return { src: '/x-logo.svg', invert: true }
    case 'facebook':
      return { src: '/facebook-logo.svg' }
    case 'threads':
      return { src: '/threads-logo.webp', unoptimized: true }
    case 'youtube':
      return { src: '/youtube-logo.svg' }
    case 'instagram':
      return { src: '/Instagram_logo_2022.svg.webp', unoptimized: true }
    case 'tiktok':
      return { src: '/tiktok-logo.svg', invert: true }
    case 'pinterest':
      return { src: '/pinterest-logo.svg' }
    default:
      return { src: '' }
  }
}

const CONTRIB_LEVEL_COLORS = ['#F1ECE2', '#FAD7B6', '#F7B380', '#F58E50', '#FF6D1F'] as const
const CONTRIB_WEEKS = 53

const KNOWN_PLATFORMS = [
  'linkedin',
  'x',
  'instagram',
  'threads',
  'facebook',
  'tiktok',
  'youtube',
  'pinterest',
] as const

function PlatformDropdown({
  value,
  onChange,
  options,
}: {
  value: string
  onChange: (v: string) => void
  options: string[]
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [open])

  const selectedIcon = value === 'all' ? null : getPlatformIcon(value)
  const selectedLabel = value === 'all' ? 'All platforms' : platformLabel(value)

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-2 font-sans text-[12px] text-[#1A1A1A] bg-[#FDFCF9] border border-[#E5E2DC] hover:border-[#FF6D1F] focus:border-[#FF6D1F] focus:outline-none px-2 py-1 cursor-pointer transition-colors"
      >
        {selectedIcon?.src && (
          <Image
            src={selectedIcon.src}
            alt={value}
            width={12}
            height={12}
            className={cn('object-contain', selectedIcon.invert && 'brightness-0')}
            unoptimized={selectedIcon.unoptimized}
          />
        )}
        <span>{selectedLabel}</span>
        <ChevronDown className="w-3 h-3 text-[#777777]" />
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-1 z-30 min-w-[180px] bg-[#1A1A1A] shadow-[0_8px_20px_-4px_rgba(0,0,0,0.3)] py-1">
          <button
            type="button"
            onClick={() => {
              onChange('all')
              setOpen(false)
            }}
            className="w-full flex items-center gap-2 px-3 py-1.5 font-sans text-[12px] text-[#FDFCF9] hover:bg-[#2A2A2A] transition-colors text-left"
          >
            <Check
              className={cn('w-3 h-3 shrink-0', value === 'all' ? 'opacity-100' : 'opacity-0')}
            />
            <span>All platforms</span>
          </button>
          {options.map((p) => {
            const icon = getPlatformIcon(p)
            return (
              <button
                key={p}
                type="button"
                onClick={() => {
                  onChange(p)
                  setOpen(false)
                }}
                className="w-full flex items-center gap-2 px-3 py-1.5 font-sans text-[12px] text-[#FDFCF9] hover:bg-[#2A2A2A] transition-colors text-left"
              >
                <Check
                  className={cn('w-3 h-3 shrink-0', value === p ? 'opacity-100' : 'opacity-0')}
                />
                {icon.src ? (
                  <Image
                    src={icon.src}
                    alt={p}
                    width={12}
                    height={12}
                    className={cn(
                      'object-contain shrink-0',
                      icon.invert && 'invert'
                    )}
                    unoptimized={icon.unoptimized}
                  />
                ) : (
                  <span className="w-3" />
                )}
                <span>{platformLabel(p)}</span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

function ContributionGraph({ posts }: { posts: ScheduledPost[] }) {
  const [platform, setPlatform] = useState<string>('all')

  const availablePlatforms = useMemo(() => {
    const set = new Set<string>()
    for (const post of posts) {
      if (post.status !== 'published') continue
      post.platforms?.forEach((p) => {
        if ((KNOWN_PLATFORMS as readonly string[]).includes(p)) set.add(p)
      })
    }
    return Array.from(set).sort()
  }, [posts])

  const { weeks, total, streak, monthLabels } = useMemo(() => {
    const today = new Date()
    today.setHours(0, 0, 0, 0)

    const dayOfWeek = today.getDay()
    const endDate = new Date(today)
    endDate.setDate(today.getDate() + (6 - dayOfWeek))
    const startDate = new Date(endDate)
    startDate.setDate(endDate.getDate() - (CONTRIB_WEEKS * 7 - 1))

    const counts: Record<string, number> = {}
    for (const post of posts) {
      if (post.status !== 'published') continue
      if (platform !== 'all' && !post.platforms?.includes(platform as ScheduledPost['platforms'][number])) continue
      const stamp = post.publishedAt ?? post.createdAt
      if (!stamp) continue
      const d = new Date(stamp as unknown as string)
      if (Number.isNaN(d.getTime())) continue
      const key = d.toISOString().slice(0, 10)
      counts[key] = (counts[key] || 0) + 1
    }

    type Cell = { count: number; date: Date; level: 0 | 1 | 2 | 3 | 4; isFuture: boolean }
    const weeks: Cell[][] = []
    let total = 0
    for (let w = 0; w < CONTRIB_WEEKS; w++) {
      const week: Cell[] = []
      for (let d = 0; d < 7; d++) {
        const date = new Date(startDate)
        date.setDate(startDate.getDate() + w * 7 + d)
        const key = date.toISOString().slice(0, 10)
        const count = counts[key] || 0
        const isFuture = date.getTime() > today.getTime()
        if (!isFuture) total += count
        let level: Cell['level'] = 0
        if (count >= 5) level = 4
        else if (count >= 3) level = 3
        else if (count >= 2) level = 2
        else if (count >= 1) level = 1
        week.push({ count, date, level, isFuture })
      }
      weeks.push(week)
    }

    let streak = 0
    const cursor = new Date(today)
    while (counts[cursor.toISOString().slice(0, 10)] > 0) {
      streak++
      cursor.setDate(cursor.getDate() - 1)
    }

    const monthLabels: { weekIndex: number; label: string }[] = []
    let lastMonth = -1
    for (let w = 0; w < weeks.length; w++) {
      const firstDay = weeks[w][0].date
      if (firstDay.getMonth() !== lastMonth && firstDay.getDate() <= 7) {
        monthLabels.push({
          weekIndex: w,
          label: firstDay.toLocaleString(undefined, { month: 'short' }),
        })
        lastMonth = firstDay.getMonth()
      }
    }

    return { weeks, total, streak, monthLabels }
  }, [posts, platform])

  const gridTemplateColumns = `28px repeat(${CONTRIB_WEEKS}, minmax(0, 1fr))`

  const gridRef = useRef<HTMLDivElement>(null)
  const [tooltip, setTooltip] = useState<
    | { x: number; y: number; count: number; date: Date; level: 0 | 1 | 2 | 3 | 4 }
    | null
  >(null)

  const handleCellEnter = (
    e: React.MouseEvent<HTMLDivElement>,
    day: { count: number; date: Date; level: 0 | 1 | 2 | 3 | 4; isFuture: boolean }
  ) => {
    if (day.isFuture || !gridRef.current) return
    const cellRect = e.currentTarget.getBoundingClientRect()
    const gridRect = gridRef.current.getBoundingClientRect()
    setTooltip({
      x: cellRect.left - gridRect.left + cellRect.width / 2,
      y: cellRect.top - gridRect.top,
      count: day.count,
      date: day.date,
      level: day.level,
    })
  }

  return (
    <div className="flex flex-col gap-3 min-w-0">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <h2 className="font-sans font-semibold text-[14px] text-[#1A1A1A]">
          Publishing activity
          <span className="ml-2 font-normal text-[12px] text-[#777777]">
            {total.toLocaleString()} {total === 1 ? 'post' : 'posts'} published · last 365 days
          </span>
        </h2>
        <div className="flex items-center gap-3">
          {streak > 0 && (
            <span className="font-sans text-[12px] font-medium text-[#FF6D1F]">
              {streak}-day streak
            </span>
          )}
          {availablePlatforms.length > 1 && (
            <PlatformDropdown
              value={platform}
              onChange={setPlatform}
              options={availablePlatforms}
            />
          )}
        </div>
      </div>

      <div className="bg-[#FDFCF9] border border-[#E5E2DC] px-4 md:px-5 py-4">
        <div
          ref={gridRef}
          className="relative grid gap-[3px]"
          style={{ gridTemplateColumns }}
          onMouseLeave={() => setTooltip(null)}
        >
          <div />
          {weeks.map((_, w) => {
            const m = monthLabels.find((ml) => ml.weekIndex === w)
            return (
              <div
                key={`m-${w}`}
                className="h-3 font-sans text-[10px] text-[#999999] leading-none overflow-visible whitespace-nowrap"
              >
                {m?.label || ''}
              </div>
            )
          })}

          {[0, 1, 2, 3, 4, 5, 6].map((row) => (
            <Fragment key={`r-${row}`}>
              <div className="flex items-center justify-end pr-1">
                {['', 'Mon', '', 'Wed', '', 'Fri', ''][row] && (
                  <span className="font-sans text-[10px] text-[#999999] leading-none">
                    {['', 'Mon', '', 'Wed', '', 'Fri', ''][row]}
                  </span>
                )}
              </div>
              {weeks.map((week, w) => {
                const day = week[row]
                return (
                  <div
                    key={`c-${row}-${w}`}
                    className="aspect-square rounded-[2px] transition-transform duration-100 hover:scale-[1.35]"
                    style={{
                      background: day.isFuture
                        ? 'transparent'
                        : CONTRIB_LEVEL_COLORS[day.level],
                    }}
                    onMouseEnter={(e) => handleCellEnter(e, day)}
                  />
                )
              })}
            </Fragment>
          ))}

          {tooltip && (
            <div
              className="absolute pointer-events-none z-20 -translate-x-1/2 -translate-y-full"
              style={{ left: tooltip.x, top: tooltip.y - 10 }}
            >
              <div className="bg-[#1A1A1A] text-[#FDFCF9] px-3 py-2 shadow-[0_8px_20px_-4px_rgba(0,0,0,0.18)] whitespace-nowrap">
                <div className="flex items-center gap-2">
                  <span
                    className="w-2 h-2 rounded-[1px] shrink-0"
                    style={{ background: CONTRIB_LEVEL_COLORS[tooltip.level] }}
                  />
                  <span className="font-sans font-semibold text-[12px] tracking-[-0.005em]">
                    {tooltip.count === 0
                      ? 'No posts'
                      : `${tooltip.count} ${tooltip.count === 1 ? 'post' : 'posts'}`}
                  </span>
                </div>
                <div className="font-sans text-[11px] text-[#999999] mt-1">
                  {tooltip.date.toLocaleDateString(undefined, {
                    weekday: 'long',
                    month: 'short',
                    day: 'numeric',
                    year: 'numeric',
                  })}
                </div>
              </div>
              <div className="absolute left-1/2 -translate-x-1/2 -bottom-[3px] w-1.5 h-1.5 bg-[#1A1A1A] rotate-45" />
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-4 mt-4 pt-3 border-t border-[#E5E2DC]">
          <span className="font-sans text-[11px] text-[#777777] italic">
            Published posts across {platform === 'all' ? 'every connected channel' : platformLabel(platform)}.
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <span className="font-sans text-[11px] text-[#999999]">Less</span>
            <div className="flex gap-[3px] items-center">
              {CONTRIB_LEVEL_COLORS.map((c) => (
                <div
                  key={c}
                  className="w-[11px] h-[11px] rounded-[2px]"
                  style={{ background: c }}
                />
              ))}
            </div>
            <span className="font-sans text-[11px] text-[#999999]">More</span>
          </div>
        </div>
      </div>
    </div>
  )
}

function QuickstartStep({
  n,
  title,
  description,
  done,
  href,
  ctaLabel,
}: {
  n: number
  title: string
  description: string
  done: boolean
  href: string
  ctaLabel: string
}) {
  return (
    <div className="flex items-center gap-3 px-3 py-2.5 bg-[#FDFCF9] border border-[#E5E2DC]">
      <span
        className={`flex items-center justify-center w-6 h-6 font-sans font-semibold text-[12px] shrink-0 ${
          done ? 'bg-[#16A34A] text-[#FDFCF9]' : 'bg-[#1A1A1A] text-[#FDFCF9]'
        }`}
      >
        {done ? <CheckCircle2 className="w-3.5 h-3.5" /> : n}
      </span>
      <div className="flex-1 min-w-0">
        <p className="font-sans text-[13px] font-medium text-[#1A1A1A]">{title}</p>
        <p className="font-sans text-[12px] text-[#777777]">{description}</p>
      </div>
      {!done && (
        <Link
          href={href as never}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#FF6D1F] text-[#1A1A1A] font-sans text-[12px] font-medium hover:bg-[#FF6D1F]/90 transition-colors shrink-0"
        >
          {ctaLabel}
          <ArrowRight className="w-3 h-3" />
        </Link>
      )}
    </div>
  )
}
