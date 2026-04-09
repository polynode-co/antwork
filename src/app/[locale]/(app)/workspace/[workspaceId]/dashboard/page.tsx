'use client'

import { useEffect, useMemo, useState } from 'react'
import { useParams } from 'next/navigation'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { SocialsTab } from '@/components/brand-hub/socials-tab'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { Skeleton } from '@/components/ui/skeleton'
import { Crown, Check, Info, ChevronLeft, ChevronRight } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import Image from 'next/image'
import { Link } from '@/i18n/routing'

const MCP_CLIENTS = [
  { name: 'Claude Code', logo: '/claude-code-bot-icon.png', href: '/docs/mcp/claude-code' },
  { name: 'Claude Desktop', logo: '/mcp-clients/claude-logo.svg', href: '/docs/mcp/claude-desktop' },
  { name: 'Cursor', logo: '/cursor-logo.png', href: '/docs/mcp/cursor' },
  { name: 'ChatGPT', logo: '/mcp-clients/chatgpt-logo.png', href: '/docs/mcp/chatgpt', invert: true },
  { name: 'VS Code', logo: '/vscode-logo.png', href: '/docs/mcp/vscode' },
  { name: 'Windsurf', logo: '/mcp-clients/windsurf-logo.png', href: '/docs/mcp/windsurf' },
  { name: 'Gemini CLI', logo: '/mcp-clients/gemini-logo.png', href: '/docs/mcp/gemini-cli' },
  { name: 'OpenClaw', logo: '/openclaw-logo.png', href: '/docs/mcp/openclaw' },
]

interface UsageData {
  plan: 'solo' | 'grow' | 'scale';
  effectivePlan?: 'solo' | 'grow' | 'scale';
  subscriptionStatus: string;
  billingCycleResetDate?: string | null;
  trialEnd?: string | null;
  usage: {
    socialAccounts: {
      current: number;
      limit: number;
    };
    monthlyPosts: {
      current: number;
      limit: number | null;
    };
    imageGenerations?: {
      current: number;
      limit: number | null;
    };
    videoGenerations?: {
      current: number;
      limit: number | null;
    };
  };
}

export default function DashboardPage() {
  const params = useParams()
  const workspaceId = params.workspaceId as string
  const { currentWorkspace, loading } = useWorkspace()
  const { user, loading: authLoading } = useAuth()
  const t = useTranslations('usage')
  const tPlans = useTranslations('usage.plans')

  const [usageData, setUsageData] = useState<UsageData | null>(null)
  const [usageLoading, setUsageLoading] = useState(true)
  const [mcpClients, setMcpClients] = useState<{ clientId: string; clientName: string; lastActiveAt: string | null }[]>([])
  const [mcpActivity, setMcpActivity] = useState<{ clientName: string; toolName: string; calledAt: string | null }[]>([])
  const [activityPage, setActivityPage] = useState(0)
  const ACTIVITY_PAGE_SIZE = 10

  const matchMcpClient = (clientName: string) => {
    const lower = clientName.toLowerCase()
    // Exact match first (e.g. "Claude Code" matches before "Claude Desktop")
    const exact = MCP_CLIENTS.find((m) => lower === m.name.toLowerCase())
    if (exact) return exact
    // Contains match
    const contains = MCP_CLIENTS.find((m) => lower.includes(m.name.toLowerCase()))
    if (contains) return contains
    // "Claude" alone (without "Code") → Claude Desktop
    if (lower === 'claude' || lower === 'claude desktop') {
      return MCP_CLIENTS.find((m) => m.name === 'Claude Desktop')
    }
    return null
  }

  const activityTotalPages = Math.ceil(mcpActivity.length / ACTIVITY_PAGE_SIZE)
  const paginatedActivity = useMemo(
    () => mcpActivity.slice(activityPage * ACTIVITY_PAGE_SIZE, (activityPage + 1) * ACTIVITY_PAGE_SIZE),
    [mcpActivity, activityPage]
  )

  useEffect(() => {
    if (authLoading || !user) return

    const fetchUsageData = async () => {
      setUsageLoading(true)
      try {
        const token = await user.getIdToken()
        const [usageRes, mcpRes, activityRes] = await Promise.all([
          fetch('/api/user/usage', { headers: { 'Authorization': `Bearer ${token}` } }),
          fetch('/api/user/mcp-clients', { headers: { 'Authorization': `Bearer ${token}` } }),
          fetch('/api/user/mcp-activity', { headers: { 'Authorization': `Bearer ${token}` } }),
        ])
        if (usageRes.ok) {
          setUsageData(await usageRes.json())
        } else {
          const text = await usageRes.text().catch(() => '')
          console.error('[dashboard] /api/user/usage failed', usageRes.status, text)
        }
        if (mcpRes.ok) {
          const mcpData = await mcpRes.json()
          setMcpClients(mcpData.clients || [])
        }
        if (activityRes.ok) {
          const activityData = await activityRes.json()
          setMcpActivity(activityData.activity || [])
        }
      } catch (error) {
        console.error('Error fetching dashboard data:', error)
        toast.error(t('failedToLoad'))
      } finally {
        setUsageLoading(false)
      }
    }

    fetchUsageData()
  }, [user, authLoading, t])

  const getUsagePercentage = (current: number, limit: number | null): number => {
    if (limit === null) return 0
    return Math.min((current / limit) * 100, 100)
  }

  const getUsageColor = (percentage: number): string => {
    if (percentage >= 90) return 'bg-red-500'
    if (percentage >= 75) return 'bg-palette-orange'
    return 'bg-emerald-500'
  }

  const getRelativeTime = (dateStr: string | null): string => {
    if (!dateStr) return 'never'
    const diff = Date.now() - new Date(dateStr).getTime()
    const mins = Math.floor(diff / 60000)
    if (mins < 1) return 'just now'
    if (mins < 60) return `${mins}m ago`
    const hours = Math.floor(mins / 60)
    if (hours < 24) return `${hours}h ago`
    const days = Math.floor(hours / 24)
    if (days < 30) return `${days}d ago`
    return `${Math.floor(days / 30)}mo ago`
  }

  const getPlanDisplayName = (plan: string): string => {
    const planNames: Record<string, string> = {
      solo: tPlans('solo'),
      grow: tPlans('grow'),
      scale: tPlans('scale'),
      free: tPlans('free'),
    }
    return planNames[plan] || tPlans('free')
  }

  if (loading || !currentWorkspace) {
    return (
      <div className="flex items-center justify-center h-full w-full">
        <BrandedLoading />
      </div>
    )
  }

  return (
    <div className="flex-1 overflow-auto bg-[#0A0A0A]">
      <div className="max-w-7xl mx-auto px-6 py-6 md:px-8 md:py-8 space-y-6">

        {/* Header */}
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h1 className="font-jetbrains text-xl font-bold text-[#FAFAFA]">
{t('dashboardTitle')}
          </h1>
          {usageData && (
            <div className="flex items-center gap-2 px-4 py-2 border border-[#2a2a2a]">
              <Crown className="w-3.5 h-3.5 text-palette-orange" />
              <span className="font-jetbrains text-xs font-semibold text-[#FAFAFA]">
                {getPlanDisplayName(usageData.plan)}
              </span>
              <span className="font-jetbrains text-[10px] font-semibold text-emerald-500">
                {t(`statuses.${usageData.subscriptionStatus}`)}
              </span>
              {usageData.subscriptionStatus === 'trialing' && usageData.trialEnd && (
                <span className="font-jetbrains text-[10px] text-[#4B5563]">
                  · {t('trialBanner.daysLeft', { days: Math.ceil((new Date(usageData.trialEnd).getTime() - Date.now()) / (1000 * 60 * 60 * 24)) })}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Usage Stats Row */}
        {usageLoading ? (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        ) : usageData && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Social Accounts */}
            <div className="bg-[#0F0F0F] border border-[#1a1a1a] p-5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-jetbrains text-[10px] font-semibold text-[#4B5563] tracking-wider uppercase">
                  {t('socialAccounts.title')}
                </span>
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Info className="w-3 h-3 text-[#4B5563] cursor-help" />
                    </TooltipTrigger>
                    <TooltipContent side="top" className="max-w-xs bg-[#0F0F0F] border border-[#2a2a2a]">
                      <p className="font-jetbrains text-xs text-[#9CA3AF]">
                        {t('tooltips.socialAccountsLimit', { limit: usageData.usage.socialAccounts.limit })}
                      </p>
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              </div>
              <div className="flex items-end gap-1.5">
                <span className="font-jetbrains text-2xl font-bold text-[#FAFAFA]">
                  {usageData.usage.socialAccounts.current}
                </span>
                <span className="font-jetbrains text-sm text-[#4B5563] mb-0.5">
                  / {usageData.usage.socialAccounts.limit}
                </span>
              </div>
              <div className="w-full h-1 bg-[#1a1a1a] rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${getUsageColor(getUsagePercentage(usageData.usage.socialAccounts.current, usageData.usage.socialAccounts.limit))}`}
                  style={{ width: `${Math.max(getUsagePercentage(usageData.usage.socialAccounts.current, usageData.usage.socialAccounts.limit), 2)}%` }}
                />
              </div>
            </div>

            {/* Monthly Posts */}
            <div className="bg-[#0F0F0F] border border-[#1a1a1a] p-5 space-y-2">
              <span className="font-jetbrains text-[10px] font-semibold text-[#4B5563] tracking-wider uppercase block">
                {t('monthlyPosts.title')}
              </span>
              {usageData.usage.monthlyPosts.limit === null ? (
                <div className="flex items-end gap-1.5">
                  <span className="font-jetbrains text-2xl font-bold text-[#FAFAFA]">
                    {usageData.usage.monthlyPosts.current}
                  </span>
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-emerald-500/20 rounded text-[10px] font-jetbrains font-medium text-emerald-500 mb-1">
                    <Check className="w-3 h-3" />
                    {t('monthlyPosts.unlimited')}
                  </span>
                </div>
              ) : (
                <>
                  <div className="flex items-end gap-1.5">
                    <span className="font-jetbrains text-2xl font-bold text-[#FAFAFA]">
                      {usageData.usage.monthlyPosts.current}
                    </span>
                    <span className="font-jetbrains text-sm text-[#4B5563] mb-0.5">
                      / {usageData.usage.monthlyPosts.limit}
                    </span>
                  </div>
                  <div className="w-full h-1 bg-[#1a1a1a] rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${getUsageColor(getUsagePercentage(usageData.usage.monthlyPosts.current, usageData.usage.monthlyPosts.limit))}`}
                      style={{ width: `${Math.max(getUsagePercentage(usageData.usage.monthlyPosts.current, usageData.usage.monthlyPosts.limit), 2)}%` }}
                    />
                  </div>
                </>
              )}
              {usageData.billingCycleResetDate && (
                <span className="font-jetbrains text-[10px] text-[#4B5563]">
                  {t('monthlyPosts.resetsOn', { date: new Date(usageData.billingCycleResetDate).toLocaleDateString() })}
                </span>
              )}
            </div>

            {/* Image Generations */}
            {usageData.usage.imageGenerations && (
              <div className="bg-[#0F0F0F] border border-[#1a1a1a] p-5 space-y-2">
                <span className="font-jetbrains text-[10px] font-semibold text-[#4B5563] tracking-wider uppercase block">
                  {t('imageGenerations.title')}
                </span>
                {usageData.usage.imageGenerations.limit === null ? (
                  <div className="flex items-end gap-1.5">
                    <span className="font-jetbrains text-2xl font-bold text-[#FAFAFA]">
                      {usageData.usage.imageGenerations.current}
                    </span>
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-emerald-500/20 rounded text-[10px] font-jetbrains font-medium text-emerald-500 mb-1">
                      <Check className="w-3 h-3" />
                      {t('imageGenerations.unlimited')}
                    </span>
                  </div>
                ) : (
                  <>
                    <div className="flex items-end gap-1.5">
                      <span className="font-jetbrains text-2xl font-bold text-[#FAFAFA]">
                        {usageData.usage.imageGenerations.current}
                      </span>
                      <span className="font-jetbrains text-sm text-[#4B5563] mb-0.5">
                        / {usageData.usage.imageGenerations.limit}
                      </span>
                    </div>
                    <div className="w-full h-1 bg-[#1a1a1a] rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${getUsageColor(getUsagePercentage(usageData.usage.imageGenerations.current, usageData.usage.imageGenerations.limit))}`}
                        style={{ width: `${Math.max(getUsagePercentage(usageData.usage.imageGenerations.current, usageData.usage.imageGenerations.limit), 2)}%` }}
                      />
                    </div>
                  </>
                )}
                {usageData.billingCycleResetDate && (
                  <span className="font-jetbrains text-[10px] text-[#4B5563]">
                    {t('imageGenerations.resetsOn', { date: new Date(usageData.billingCycleResetDate).toLocaleDateString() })}
                  </span>
                )}
              </div>
            )}

            {/* Video Generations (Veo) */}
            {usageData.usage.videoGenerations && (
              <div className="bg-[#0F0F0F] border border-[#1a1a1a] p-5 space-y-2">
                <span className="font-jetbrains text-[10px] font-semibold text-[#4B5563] tracking-wider uppercase block">
                  {t('videoGenerations.title')}
                </span>
                {usageData.usage.videoGenerations.limit === null ? (
                  <div className="flex items-end gap-1.5">
                    <span className="font-jetbrains text-2xl font-bold text-[#FAFAFA]">
                      {usageData.usage.videoGenerations.current}
                    </span>
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-emerald-500/20 rounded text-[10px] font-jetbrains font-medium text-emerald-500 mb-1">
                      <Check className="w-3 h-3" />
                      {t('videoGenerations.unlimited')}
                    </span>
                  </div>
                ) : (
                  <>
                    <div className="flex items-end gap-1.5">
                      <span className="font-jetbrains text-2xl font-bold text-[#FAFAFA]">
                        {usageData.usage.videoGenerations.current}
                      </span>
                      <span className="font-jetbrains text-sm text-[#4B5563] mb-0.5">
                        / {usageData.usage.videoGenerations.limit}
                      </span>
                    </div>
                    <div className="w-full h-1 bg-[#1a1a1a] rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${getUsageColor(getUsagePercentage(usageData.usage.videoGenerations.current, usageData.usage.videoGenerations.limit))}`}
                        style={{ width: `${Math.max(getUsagePercentage(usageData.usage.videoGenerations.current, usageData.usage.videoGenerations.limit), 2)}%` }}
                      />
                    </div>
                  </>
                )}
                {usageData.billingCycleResetDate && (
                  <span className="font-jetbrains text-[10px] text-[#4B5563]">
                    {t('videoGenerations.resetsOn', { date: new Date(usageData.billingCycleResetDate).toLocaleDateString() })}
                  </span>
                )}
              </div>
            )}

          </div>
        )}

        {/* Quickstart — Step 1: Connect Socials */}
        <div className="space-y-4" data-tour="connect-socials">
          <div className="flex items-center gap-3">
            <span className="flex items-center justify-center w-5 h-5 rounded-full bg-palette-orange/10 font-jetbrains text-[10px] font-bold text-palette-orange">1</span>
            <h2 className="font-jetbrains text-lg font-bold text-[#FAFAFA]">
{t('connectSocials')}
            </h2>
          </div>
          <SocialsTab workspaceId={workspaceId} hideHeader />
        </div>

        {/* Quickstart — Step 2: Connect AI Agents */}
        <div className="space-y-4" data-tour="connect-mcp">
          <div className="flex items-center gap-3">
            <span className="flex items-center justify-center w-5 h-5 rounded-full bg-palette-orange/10 font-jetbrains text-[10px] font-bold text-palette-orange">2</span>
            <h2 className="font-jetbrains text-lg font-bold text-[#FAFAFA]">
{t('connectAi')}
            </h2>
            {mcpClients.length > 0 && Array.from(
              mcpClients
                // Hide the mcp-remote stdio bridge — it's not a real client,
                // it's a shim other clients use to talk OAuth/HTTPS to us.
                .filter((c) => c.clientName?.toLowerCase() !== 'mcp cli proxy')
                .reduce((map, client) => {
                  if (!map.has(client.clientName)) map.set(client.clientName, client)
                  return map
                }, new Map<string, typeof mcpClients[0]>()).values()
            ).map((client) => {
              const matchedMcp = matchMcpClient(client.clientName)
              return (
                <span key={client.clientId} className="inline-flex items-center gap-1.5 font-jetbrains text-[10px] font-semibold text-emerald-500 px-2 py-0.5 bg-emerald-500/10 rounded">
                  {matchedMcp && (
                    <Image src={matchedMcp.logo} alt="" width={12} height={12} className={`object-contain ${matchedMcp.invert ? 'brightness-0 invert' : ''}`} />
                  )}
                  {matchedMcp ? matchedMcp.name : client.clientName}
                </span>
              )
            })}
          </div>
          {mcpClients.length === 0 && (
            <>
              <p className="font-jetbrains text-[11px] text-[#4B5563]">
{t('mcpDescription')}
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
                {MCP_CLIENTS.map((mcp) => (
                  <Link
                    key={mcp.name}
                    href={mcp.href}
                    className="group flex flex-col items-center gap-2 p-3 rounded-lg border bg-[#0F0F0F] border-[#1a1a1a] hover:border-[#2a2a2a] transition-colors"
                  >
                    <div className="w-9 h-9 rounded-lg bg-[#1a1a1a] border border-[#2a2a2a] flex items-center justify-center group-hover:border-[#3a3a3a] transition-colors">
                      <Image
                        src={mcp.logo}
                        alt={mcp.name}
                        width={22}
                        height={22}
                        className={`object-contain opacity-60 group-hover:opacity-100 transition-opacity ${mcp.invert ? 'brightness-0 invert' : ''}`}
                      />
                    </div>
                    <span className="font-jetbrains text-[10px] text-[#4B5563] group-hover:text-[#9CA3AF] transition-colors text-center leading-tight">
                      {mcp.name}
                    </span>
                  </Link>
                ))}
              </div>
            </>
          )}

          {/* MCP Activity Log */}
          {mcpActivity.length > 0 && (
            <div className="mt-4 border border-[#1a1a1a] rounded-lg overflow-hidden overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-[#1a1a1a] bg-[#0A0A0A]">
                    <th className="text-left font-jetbrains text-[10px] font-semibold text-[#4B5563] px-4 py-2 uppercase tracking-wider">client</th>
                    <th className="text-left font-jetbrains text-[10px] font-semibold text-[#4B5563] px-4 py-2 uppercase tracking-wider">tool</th>
                    <th className="text-right font-jetbrains text-[10px] font-semibold text-[#4B5563] px-4 py-2 uppercase tracking-wider">time</th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedActivity.map((entry, i) => {
                    const matchedMcp = matchMcpClient(entry.clientName)
                    const displayName = matchedMcp ? matchedMcp.name : entry.clientName
                    return (
                      <tr key={activityPage * ACTIVITY_PAGE_SIZE + i} className="border-b border-[#1a1a1a] last:border-0 hover:bg-[#111]">
                        <td className="px-4 py-2 flex items-center gap-2">
                          {matchedMcp && (
                            <Image src={matchedMcp.logo} alt="" width={14} height={14} className={`object-contain ${matchedMcp.invert ? 'brightness-0 invert' : ''}`} />
                          )}
                          <span className="font-jetbrains text-[11px] text-[#9CA3AF]">{displayName}</span>
                        </td>
                        <td className="px-4 py-2">
                          <span className="font-jetbrains text-[11px] text-palette-orange">{entry.toolName}</span>
                        </td>
                        <td className="px-4 py-2 text-right">
                          <span className="font-jetbrains text-[10px] text-[#4B5563]">{getRelativeTime(entry.calledAt)}</span>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              {activityTotalPages > 1 && (
                <div className="flex items-center justify-between px-4 py-2 border-t border-[#1a1a1a] bg-[#0A0A0A]">
                  <span className="font-jetbrains text-[10px] text-[#4B5563]">
                    {activityPage * ACTIVITY_PAGE_SIZE + 1}–{Math.min((activityPage + 1) * ACTIVITY_PAGE_SIZE, mcpActivity.length)} of {mcpActivity.length}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => setActivityPage((p) => Math.max(0, p - 1))}
                      disabled={activityPage === 0}
                      className="p-1 rounded hover:bg-[#1a1a1a] disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                    >
                      <ChevronLeft className="w-3.5 h-3.5 text-[#9CA3AF]" />
                    </button>
                    <button
                      onClick={() => setActivityPage((p) => Math.min(activityTotalPages - 1, p + 1))}
                      disabled={activityPage >= activityTotalPages - 1}
                      className="p-1 rounded hover:bg-[#1a1a1a] disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                    >
                      <ChevronRight className="w-3.5 h-3.5 text-[#9CA3AF]" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
