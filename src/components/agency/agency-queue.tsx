'use client'

import React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { ArrowRight, Check, ChevronDown } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context'
import { flatButtonClass } from '@/components/ui/flat-button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  ApprovalPanel,
  formatWhen,
  useApproveAction,
  type ApprovalPanelMode,
  type ReviewablePost,
} from '@/components/posts/shared/approval-panel'
import { relative } from '@/components/posts/tables/approval-bar'
import { PlatformIcon } from '@/components/routines/routine-visuals'
import { PLATFORM_BRAND, type SocialPlatform } from '@/components/socials/platform-brand'
import { reportHandledError } from '@/lib/error-reporting'
import { cn } from '@/lib/utils'
import type { AgencyClient, AgencyOverview, AgencyPost, AgencyTab } from '@/lib/agency/types'
import type { PostApproval } from '@/types/database'

const TABS: readonly AgencyTab[] = ['pending_approval', 'scheduled', 'failed', 'published']

/** The columns, shared by the header and the rows so they line up. */
const GRID = 'md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)_minmax(0,2fr)_128px_minmax(0,0.9fr)_auto] md:items-center md:gap-x-4'

const HEAD = 'font-mono text-[10px] tracking-[0.12em] uppercase text-ink-muted'

/**
 * The queue across every client: one tab of posts at a time, filtered to one
 * client or not, at most 50 rows (`GET /api/agency/posts`). A held post is
 * approved or sent back right in its row, with the posts list's own inline
 * panel; anything else opens in its workspace.
 */
export function AgencyQueue({ overview, onChanged }: { overview: AgencyOverview; onChanged: () => Promise<void> }) {
  const t = useTranslations('agency')
  const { user } = useAuth()
  const [tab, setTab] = React.useState<AgencyTab>('pending_approval')
  const [clientId, setClientId] = React.useState<string | null>(null)
  const [posts, setPosts] = React.useState<AgencyPost[] | null>(null)
  const [limit, setLimit] = React.useState(50)
  const [failed, setFailed] = React.useState(false)

  const clients = React.useMemo(() => new Map(overview.clients.map((c) => [c.id, c])), [overview.clients])

  const load = React.useCallback(async () => {
    if (!user) return
    const query = new URLSearchParams({ status: tab })
    if (clientId) query.set('workspaceId', clientId)
    try {
      const response = await fetch(`/api/agency/posts?${query}`, {
        headers: { Authorization: `Bearer ${await user.getIdToken()}` },
      })
      if (!response.ok) throw new Error(`agency posts ${response.status}`)
      const body = (await response.json()) as { posts: AgencyPost[]; limit: number }
      setPosts(body.posts)
      setLimit(body.limit)
      setFailed(false)
    } catch (error) {
      reportHandledError(error, 'agency.posts')
      setFailed(true)
    }
  }, [user, tab, clientId])

  React.useEffect(() => {
    setPosts(null)
    void load()
  }, [load])

  // A decision moves the post out of this tab and changes the clients' counts.
  const refresh = React.useCallback(async () => {
    await Promise.all([load(), onChanged()])
  }, [load, onChanged])

  const selected = clientId ? clients.get(clientId) : null
  // How many the tab holds, when it is known: the overview counts every
  // client's tab but Published, and per client only what waits for approval.
  const total = clientId
    ? tab === 'pending_approval'
      ? selected?.toApprove ?? null
      : null
    : tab === 'published'
      ? null
      : overview.counts[tab]
  const shown = posts?.length ?? 0

  return (
    <section className="flex flex-col gap-3 pt-2">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-rule">
        <div className="-mx-4 sm:mx-0 px-4 sm:px-0 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <div role="tablist" className="flex w-max gap-6">
            {TABS.map((key) => {
              const on = tab === key
              const count = key === 'published' ? null : overview.counts[key]
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => setTab(key)}
                  className={cn(
                    'shrink-0 whitespace-nowrap flex items-center gap-2 pb-2.5 pt-1 -mb-px border-b-2 font-sans text-[13.5px] transition-colors',
                    on ? 'border-ink text-ink font-semibold' : 'border-transparent text-ink-soft hover:text-ink'
                  )}
                >
                  {t(`tabs.${key}`)}
                  {count !== null && (
                    <span
                      className={cn(
                        'font-mono text-[10.5px] tabular-nums',
                        key === 'failed' && count > 0 ? 'text-danger' : 'text-ink-muted'
                      )}
                    >
                      {count}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
        </div>
        <div className="pb-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" aria-label={t('filter.label')} className={flatButtonClass('neutral', 'sm', 'max-w-[220px]')}>
                <span className="truncate">{selected ? selected.name : t('filter.all')}</span>
                <ChevronDown className="w-3.5 h-3.5 shrink-0 text-ink-muted" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56 max-h-[320px] overflow-y-auto">
              <DropdownMenuItem onClick={() => setClientId(null)}>{t('filter.all')}</DropdownMenuItem>
              {overview.clients.map((c) => (
                <DropdownMenuItem key={c.id} onClick={() => setClientId(c.id)}>
                  <span className="truncate">{c.name}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <div className="bg-white border border-rule rounded-[8px] overflow-hidden">
        <div className={cn(GRID, 'hidden px-4 h-[34px] border-b border-rule')}>
          <span className={HEAD}>{t('columns.client')}</span>
          <span className={HEAD}>{t('columns.account')}</span>
          <span className={HEAD}>{t('columns.post')}</span>
          <span className={HEAD}>{t('columns.when')}</span>
          <span className={HEAD}>
            {tab === 'pending_approval' ? t('columns.sentTo') : tab === 'failed' ? t('columns.error') : ''}
          </span>
          <span />
        </div>

        {posts === null ? (
          failed ? (
            <p className="px-4 py-8 font-sans text-[13px] text-ink-soft">{t('loadFailed')}</p>
          ) : (
            <div className="px-4 py-8" aria-busy />
          )
        ) : posts.length === 0 ? (
          <p className="px-4 py-8 font-sans text-[13px] text-ink-muted">{t(`empty.${tab}`)}</p>
        ) : (
          <ul className="divide-y divide-rule">
            {posts.map((post) => (
              <QueueRow
                key={post.id}
                post={post}
                tab={tab}
                client={clients.get(post.workspaceId)}
                account={post.accountId ? overview.accounts[post.accountId] : undefined}
                onDecided={refresh}
              />
            ))}
          </ul>
        )}

        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2.5 border-t border-rule bg-band/40">
          <p className="font-sans text-[12px] text-ink-muted min-w-0">
            {posts && total !== null && shown < total
              ? `${t('showing', { shown, total })} · `
              : posts && shown >= limit && !clientId
                ? `${t('limited', { count: limit })} `
                : ''}
            {t('footnote')}
          </p>
          {selected && (
            <Link
              href={`/workspace/${selected.id}/posts?status=${tab}` as never}
              className="flex items-center gap-1 font-sans text-[12.5px] text-flame hover:underline whitespace-nowrap"
            >
              {t('openInPosts')}
              <ArrowRight className="w-3.5 h-3.5" aria-hidden />
            </Link>
          )}
        </div>
      </div>
    </section>
  )
}

/** The queue row as the approval panel reads it: dates back to Dates. */
export function reviewable(post: AgencyPost): ReviewablePost {
  return {
    id: post.id,
    status: post.status,
    approval: post.approval
      ? ({ ...post.approval, requestedAt: new Date(post.approval.requestedAt) } as PostApproval)
      : undefined,
  }
}

/** The time a row shows: when it goes out, went out, or failed. */
export function rowTime(post: AgencyPost, tab: AgencyTab): string | null {
  if (tab === 'published') return post.publishedAt
  if (tab === 'failed') return post.updatedAt ?? post.scheduledFor
  return post.scheduledFor
}

function QueueRow({
  post,
  tab,
  client,
  account,
  onDecided,
}: {
  post: AgencyPost
  tab: AgencyTab
  client: AgencyClient | undefined
  account: AgencyOverview['accounts'][string] | undefined
  onDecided: () => Promise<void>
}) {
  const t = useTranslations('agency')
  const tApproval = useTranslations('posts.approval')
  const locale = useLocale()
  const [panel, setPanel] = React.useState<ApprovalPanelMode | null>(null)
  const { approve, busy } = useApproveAction(onDecided, () => setPanel('time'))
  const target = React.useMemo(() => reviewable(post), [post])

  const platform = (post.platform ?? account?.platform) as SocialPlatform | undefined
  const platformName = platform && PLATFORM_BRAND[platform] ? PLATFORM_BRAND[platform].name : platform ?? ''
  const handle = account ? account.handle || account.name : ''
  const when = rowTime(post, tab)
  const requested = post.approval?.requestedAt ? new Date(post.approval.requestedAt) : null
  const reviewing = tab === 'pending_approval' && post.status === 'pending_approval'

  return (
    <li>
      <div className={cn(GRID, 'flex flex-col gap-1.5 px-4 py-3 min-h-[52px]')}>
        <span className="font-sans text-[13.5px] font-semibold text-ink truncate">{client?.name ?? ''}</span>
        <span className="flex items-center gap-2 min-w-0" title={platformName || undefined}>
          {platform && <PlatformIcon platform={platform} size={14} />}
          <span className="font-mono text-[11.5px] text-ink-soft truncate">{handle || platformName}</span>
        </span>
        <span className="font-sans text-[13.5px] text-ink truncate">{post.text || t('noText')}</span>
        <span className="font-mono text-[11.5px] text-ink whitespace-nowrap">
          {when ? formatWhen(new Date(when), locale) : ''}
        </span>
        <span
          className={cn('font-mono text-[11.5px] truncate', tab === 'failed' ? 'text-danger' : 'text-ink-soft')}
          title={tab === 'failed' ? post.errorMessage ?? undefined : undefined}
        >
          {tab === 'pending_approval' && requested
            ? client?.clientName
              ? t('sentTo', { when: relative(requested, locale), name: client.clientName })
              : relative(requested, locale)
            : tab === 'failed'
              ? post.errorMessage ?? ''
              : ''}
        </span>
        <span className="flex items-center gap-2 md:justify-end pt-1 md:pt-0">
          {reviewing ? (
            <>
              <button
                type="button"
                onClick={() => void approve(target)}
                disabled={busy === 'approve'}
                className={flatButtonClass('neutral', 'sm', 'bg-ink border-ink text-white hover:bg-ink/90 hover:border-ink')}
              >
                <Check className="w-3.5 h-3.5" />
                {busy === 'approve' ? tApproval('approving') : tApproval('approve')}
              </button>
              <button type="button" onClick={() => setPanel('changes')} className={flatButtonClass()}>
                {tApproval('requestChanges')}
              </button>
            </>
          ) : (
            <Link href={`/workspace/${post.workspaceId}/posts?status=${tab}` as never} className={flatButtonClass()}>
              {t('open')}
            </Link>
          )}
        </span>
      </div>
      {reviewing && panel && (
        <ApprovalPanel post={target} mode={panel} onClose={() => setPanel(null)} onDecided={onDecided} />
      )}
    </li>
  )
}
