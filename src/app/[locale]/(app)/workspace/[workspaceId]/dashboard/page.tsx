'use client'

import { useEffect, useMemo, useState } from 'react'
import { useParams } from 'next/navigation'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { SocialsTab } from '@/components/brand-hub/socials-tab'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { ArrowRight, Sparkles, CheckCircle2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { Link } from '@/i18n/routing'

const MCP_CLIENTS = [
  { name: 'Claude Code', logo: '/claude-code-bot-icon.png', clientId: 'claude-code' },
  { name: 'Claude Desktop', logo: '/mcp-clients/claude-logo.svg', clientId: 'claude-desktop' },
  { name: 'Cursor', logo: '/cursor-logo.png', clientId: 'cursor' },
  { name: 'ChatGPT', logo: '/mcp-clients/chatgpt-logo.png', clientId: 'chatgpt', invert: true },
  { name: 'VS Code', logo: '/vscode-logo.png', clientId: 'vscode' },
  { name: 'Windsurf', logo: '/mcp-clients/windsurf-logo.png', clientId: 'windsurf' },
  { name: 'Gemini CLI', logo: '/mcp-clients/gemini-logo.png', clientId: 'gemini-cli' },
  { name: 'OpenClaw', logo: '/openclaw-logo.png', clientId: 'openclaw' },
]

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
  plan: 'solo' | 'grow' | 'scale'
  effectivePlan?: 'solo' | 'grow' | 'scale'
  subscriptionStatus: string
  usage: {
    socialAccounts: { current: number; limit: number }
    monthlyPosts: { current: number; limit: number | null }
  }
}

export default function DashboardPage() {
  const params = useParams()
  const workspaceId = params.workspaceId as string
  const { currentWorkspace, scheduledPosts, loading } = useWorkspace()
  const { user, loading: authLoading } = useAuth()
  const t = useTranslations('usage')

  const [usageData, setUsageData] = useState<UsageData | null>(null)
  const [, setUsageLoading] = useState(true)
  const [mcpClients, setMcpClients] = useState<{ clientId: string; clientName: string; lastActiveAt: string | null }[]>([])
  const [mcpActivity, setMcpActivity] = useState<{ clientName: string; toolName: string; calledAt: string | null }[]>([])

  const matchMcpClient = (clientName: string) => {
    const lower = clientName.toLowerCase()
    const exact = MCP_CLIENTS.find((m) => lower === m.name.toLowerCase())
    if (exact) return exact
    const contains = MCP_CLIENTS.find((m) => lower.includes(m.name.toLowerCase()))
    if (contains) return contains
    if (lower === 'claude' || lower === 'claude desktop') {
      return MCP_CLIENTS.find((m) => m.name === 'Claude Desktop')
    }
    return null
  }

  useEffect(() => {
    if (authLoading || !user) return
    const fetchData = async () => {
      setUsageLoading(true)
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
        setUsageLoading(false)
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

  const recentActivity = mcpActivity.slice(0, 5)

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

  const summarizeTool = (toolName: string): string => {
    const map: Record<string, string> = {
      create_post: 'Created a draft',
      update_post: 'Updated a draft',
      schedule_post: 'Scheduled a post',
      publish_post: 'Published a post',
      generate_post: 'Generated a draft',
      generate_image: 'Generated an image',
      delete_post_tool: 'Deleted a post',
      duplicate_post: 'Duplicated a post',
      list_posts: 'Listed posts',
      get_post: 'Read a post',
      get_calendar: 'Checked the calendar',
      get_performance: 'Checked performance',
      get_engagement_history: 'Checked engagement history',
      attach_media: 'Attached media',
      list_social_accounts: 'Listed connected accounts',
    }
    return map[toolName] || toolName.replace(/_/g, ' ')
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
  const showQuickstart = !hasConnectedSocials || !hasConnectedMcp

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
      <div className="max-w-[1280px] mx-auto px-6 md:px-12 py-10 md:py-14 flex flex-col gap-9">
        {/* Editorial headline */}
        <div className="flex flex-col gap-3.5">
          <div className="flex items-center gap-2.5">
            <span className="w-6 h-px bg-[#FF6D1F]" />
            <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#FF6D1F] uppercase">
              Today  ·  {formatWeekdayDate(today)}
            </span>
          </div>
          <h1 className="font-playfair font-semibold text-[#1A1A1A] text-[34px] md:text-[42px] leading-[1.08] tracking-[-0.02em] max-w-[1100px]">
            {todayDraftCount > 0 ? (
              <>
                Your AI drafted {todayDraftCount} {todayDraftCount === 1 ? 'post' : 'posts'}
                {todayScheduledCount > 0 && (
                  <>
                    <br className="hidden md:block" /> and scheduled {todayScheduledCount} of them.
                  </>
                )}
                {todayScheduledCount === 0 && '.'}
              </>
            ) : showQuickstart ? (
              <>Welcome to Antwork.<br className="hidden md:block" /> Connect your AI to get started.</>
            ) : (
              <>Quiet day. Your AI hasn&apos;t drafted anything yet.</>
            )}
          </h1>
          <p className="font-sans text-[#555555] text-[15px] leading-[1.6] max-w-[680px]">
            Antwork is a passive inspector. Drafts, schedules, and replies all happen
            inside the AI tool you already use. Open it to do more.
          </p>
        </div>

        {/* Stats strip */}
        <div className="grid grid-cols-2 md:grid-cols-4 border-y border-[#E5E2DC]">
          <Stat label="DRAFTS THIS WEEK" value={stats.draftsThisWeek} hint={stats.draftsThisWeek > 0 ? 'across your AI tools' : undefined} divider />
          <Stat
            label="SCHEDULED"
            value={stats.scheduled}
            hint={
              upcomingPosts[0]?.scheduledFor
                ? `next: ${formatRelativeDay(new Date(upcomingPosts[0].scheduledFor as unknown as string)).toLowerCase()}, ${formatTime(new Date(upcomingPosts[0].scheduledFor as unknown as string))}`
                : 'nothing queued'
            }
            divider
          />
          <Stat label="PUBLISHED THIS WEEK" value={stats.publishedThisWeek} hint={hasConnectedSocials ? `${usageData?.usage.socialAccounts.current ?? 0} accounts connected` : undefined} divider />
          <Stat label="AI ACTIONS" value={stats.aiActionsThisWeek} hint={dedupedMcpClients.length > 0 ? `via ${dedupedMcpClients.length} connected ${dedupedMcpClients.length === 1 ? 'AI tool' : 'AI tools'}` : undefined} />
        </div>

        {/* Quickstart prompt for new users */}
        {showQuickstart && (
          <Quickstart
            workspaceId={workspaceId}
            hasConnectedSocials={hasConnectedSocials}
            hasConnectedMcp={hasConnectedMcp}
          />
        )}

        {/* Two-column: activity feed + scheduled queue */}
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_380px] gap-8 items-start">
          {/* Left — What your AI did */}
          <div className="flex flex-col gap-5">
            <div className="flex items-end justify-between gap-4">
              <h2 className="font-playfair font-semibold text-[24px] tracking-[-0.02em]">
                What your AI did
              </h2>
              {mcpActivity.length > 5 && (
                <Link
                  href={`/workspace/${workspaceId}/posts`}
                  className="font-sans text-[12px] font-semibold text-[#FF6D1F] hover:text-[#FF6D1F]/80"
                >
                  View all activity →
                </Link>
              )}
            </div>
            <div className="bg-[#FAF7F1] border border-[#E5E2DC]">
              {recentActivity.length === 0 ? (
                <div className="flex flex-col items-center gap-2 py-16 px-6 text-center">
                  <p className="font-playfair italic text-[16px] text-[#777777]">
                    Nothing yet. Open your AI and ask Antwork to write a post.
                  </p>
                </div>
              ) : (
                recentActivity.map((entry, i) => {
                  const matchedMcp = matchMcpClient(entry.clientName)
                  const displayName = matchedMcp ? matchedMcp.name : entry.clientName
                  return (
                    <div
                      key={i}
                      className={`flex gap-5 px-6 py-5 ${i < recentActivity.length - 1 ? 'border-b border-[#E5E2DC]' : ''}`}
                    >
                      <div className="flex flex-col w-20 shrink-0 gap-0.5">
                        <span className="font-sans text-[13px] font-semibold text-[#1A1A1A]">
                          {formatActivityTimestamp(entry.calledAt)}
                        </span>
                        <span className="font-sans text-[11px] text-[#777777]">{displayName}</span>
                      </div>
                      <div className="flex-1 min-w-0 flex flex-col gap-1">
                        <span className="font-sans text-[14px] font-semibold text-[#1A1A1A]">
                          {summarizeTool(entry.toolName)}
                        </span>
                        <span className="font-mono text-[11.5px] text-[#777777]">
                          {entry.toolName}
                        </span>
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </div>

          {/* Right — Next up */}
          <div className="flex flex-col gap-5">
            <div className="flex items-end justify-between gap-4">
              <h2 className="font-playfair font-semibold text-[24px] tracking-[-0.02em]">Next up</h2>
              <Link
                href={`/workspace/${workspaceId}/calendar`}
                className="font-sans text-[12px] font-semibold text-[#FF6D1F] hover:text-[#FF6D1F]/80"
              >
                Calendar →
              </Link>
            </div>

            {upcomingPosts.length === 0 ? (
              <div className="flex flex-col gap-2 px-5 py-6 bg-[#FAF7F1] border border-[#E5E2DC]">
                <p className="font-sans text-[14px] font-semibold text-[#1A1A1A]">
                  Nothing scheduled.
                </p>
                <p className="font-sans text-[13px] text-[#555555] leading-[1.55]">
                  Your AI can schedule posts for you. Try: <span className="font-mono text-[12px]">&ldquo;schedule this for tomorrow at 9am&rdquo;</span>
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
                    className="group flex flex-col gap-3 px-5 py-5 bg-[#FDFCF9] border border-[#E5E2DC] hover:border-[#FF6D1F] transition-colors"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span
                          className="w-3.5 h-3.5"
                          style={{ background: PLATFORM_COLORS[platform.toLowerCase()] || '#1A1A1A' }}
                        />
                        <span className="font-sans text-[12px] font-semibold capitalize">
                          {platform}
                        </span>
                      </div>
                      <span className="font-sans text-[11px] font-bold tracking-[0.1em] text-[#FF6D1F] uppercase">
                        {formatRelativeDay(scheduled)}, {formatTime(scheduled)}
                      </span>
                    </div>
                    <p className="font-playfair italic text-[16px] text-[#1A1A1A] leading-[1.4] line-clamp-3">
                      &ldquo;{preview.slice(0, 140)}{preview.length > 140 ? '…' : ''}&rdquo;
                    </p>
                  </Link>
                )
              })
            )}

            {/* Quiet-state panel — only when nothing needs attention */}
            {upcomingPosts.length > 0 && stats.draftsThisWeek === 0 && (
              <div className="flex flex-col gap-2 px-5 py-5 bg-[#F1F8F4] border border-[#BBE3C9]">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#16A34A]" />
                  <span className="font-sans text-[13px] font-semibold text-[#1A1A1A]">
                    Nothing needs your attention
                  </span>
                </div>
                <p className="font-sans text-[12px] text-[#555555] leading-[1.55]">
                  All drafts approved. No failed posts. No comments waiting too long.
                </p>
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
      className={`flex flex-col gap-1.5 px-6 py-6 ${divider ? 'md:border-r md:border-[#E5E2DC]' : ''}`}
    >
      <span className="font-sans text-[10px] font-bold tracking-[0.22em] text-[#777777]">
        {label}
      </span>
      <span className="font-playfair font-semibold text-[40px] leading-none tracking-[-0.04em] text-[#1A1A1A]">
        {value}
      </span>
      {hint && (
        <span className="font-sans text-[12px] text-[#777777] mt-0.5">{hint}</span>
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
    <section className="flex flex-col gap-5 p-6 md:p-8 bg-[#FFF7F2] border border-[#F7D6C1]">
      <div className="flex items-center gap-2.5">
        <Sparkles className="w-4 h-4 text-[#FF6D1F]" />
        <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#FF6D1F] uppercase">
          Get connected
        </span>
      </div>
      <h2 className="font-playfair font-semibold text-[#1A1A1A] text-[26px] md:text-[28px] leading-[1.15] tracking-[-0.015em]">
        Two quick connections and your AI takes over.
      </h2>
      <div className="flex flex-col gap-4 mt-2">
        <QuickstartStep
          n={1}
          title="Connect a social account"
          description="So Antwork has somewhere to publish."
          done={hasConnectedSocials}
          href={`/workspace/${workspaceId}/socials`}
          ctaLabel="Connect a social account"
        />
        <QuickstartStep
          n={2}
          title="Install Antwork in your AI"
          description="So your AI can ask Antwork to do things."
          done={hasConnectedMcp}
          href={`/workspace/${workspaceId}/connect-ai`}
          ctaLabel="Install in your AI"
        />
      </div>
      {!hasConnectedSocials && (
        <div className="mt-2">
          <SocialsTab workspaceId={workspaceId} hideHeader />
        </div>
      )}
    </section>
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
    <div className="flex items-center gap-4 px-4 py-3 bg-[#FDFCF9] border border-[#E5E2DC]">
      <span
        className={`flex items-center justify-center w-8 h-8 font-playfair font-semibold text-[16px] shrink-0 ${
          done ? 'bg-[#16A34A] text-[#FDFCF9]' : 'bg-[#1A1A1A] text-[#FDFCF9]'
        }`}
      >
        {done ? <CheckCircle2 className="w-4 h-4" /> : String(n).padStart(2, '0')}
      </span>
      <div className="flex-1 min-w-0">
        <p className="font-sans text-[14px] font-semibold text-[#1A1A1A]">{title}</p>
        <p className="font-sans text-[12.5px] text-[#777777]">{description}</p>
      </div>
      {!done && (
        <Link
          href={href as never}
          className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#FF6D1F] text-[#1A1A1A] font-sans text-[12px] font-semibold hover:bg-[#FF6D1F]/90 transition-colors shrink-0"
        >
          {ctaLabel}
          <ArrowRight className="w-3 h-3" />
        </Link>
      )}
    </div>
  )
}
