'use client'

import React from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { ChevronDown, FileText, RefreshCw, Search, SlidersHorizontal, SquarePen, Bot, FileUp, Repeat, Lightbulb } from 'lucide-react'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { reportHandledError } from '@/lib/error-reporting'
import { cn } from '@/lib/utils'
import type { ScheduledPost, SocialAccount } from '@/types/database'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { AppEmptyState } from '@/components/ui/app-surface'
import { FirstRunEmptyState, useFirstRunStep } from '@/components/onboarding/first-run-guide'
import { PageHeader, PageShell, segmentInGroup } from '@/components/ui/app-page'
import { RaisedButton } from '@/components/ui/raised-button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { MobilePreviewDialog } from '@/components/posts/previews/mobile-preview-dialog'
import { PostPreviewModal } from '@/components/posts/dialogs/post-preview-modal'
import { DeletePostConfirmationDialog } from '@/components/posts/dialogs/delete-post-confirmation-dialog'
import { PostsTable, type PostRow } from '@/components/posts/tables/posts-table'
import { AttentionPanel } from '@/components/posts/tables/attention-panel'
import { ApprovalBar } from '@/components/posts/tables/approval-bar'
import { clusterRows, isAwaitingApproval } from '@/components/posts/shared/post-groups'
import { useWorkspaceAccess } from '@/hooks/use-workspace-access'
import {
  getPostOverallStatus,
  getPostPlatformAccounts,
  getPlatformDisplayName,
  madeByOf,
  type MadeBy,
} from '@/components/posts/shared/table-utils'
import { META_TEXT } from '@/components/ui/text-styles'
import { Link } from '@/i18n/routing'
import { BacklogView, useIdeas } from '@/components/posts/backlog/backlog-view'
import type { PublicIdea } from '@/lib/ideas/ideas'

type StatusTab = 'all' | 'idea' | 'draft' | 'pending_approval' | 'scheduled' | 'published' | 'failed'

// Left to right is a post's life: an idea, a draft, scheduled, published
// (Iker, 2026-11-11: Ideas is a tab here, not its own page).
const TABS: StatusTab[] = ['all', 'idea', 'draft', 'pending_approval', 'scheduled', 'published', 'failed']
const ALL_ACCOUNTS = 'all'
const ANY_AUTHOR = 'any'
type MadeByFilter = MadeBy | typeof ANY_AUTHOR

export default function PostsPage() {
  const params = useParams()
  const router = useRouter()
  const workspaceId = params.workspaceId as string
  const t = useTranslations('posts')


  const { scheduledPosts, refreshPosts, currentWorkspace, loading, postsLoading } = useWorkspace()
  const { user } = useAuth()
  const { socialAccounts } = useSocialAccounts()
  // Before any early return: it is a hook.
  const firstRunStep = useFirstRunStep()
  const { access } = useWorkspaceAccess()

  const [statusTab, setStatusTab] = React.useState<StatusTab>('all')
  const { ideas, loaded: ideasLoaded, reload: reloadIdeas } = useIdeas(workspaceId)
  const [ideaDialog, setIdeaDialog] = React.useState<null | 'new' | PublicIdea>(null)
  const [accountId, setAccountId] = React.useState<string>(ALL_ACCOUNTS)
  const [madeBy, setMadeBy] = React.useState<MadeByFilter>(ANY_AUTHOR)
  const [query, setQuery] = React.useState('')
  const [page, setPage] = React.useState(1)
  const [rowsPerPage, setRowsPerPage] = React.useState(25)
  const [isRefreshing, setIsRefreshing] = React.useState(false)

  const [previewPost, setPreviewPost] = React.useState<ScheduledPost | null>(null)
  const [previewRow, setPreviewRow] = React.useState<PostRow | null>(null)
  const [postToDelete, setPostToDelete] = React.useState<ScheduledPost | null>(null)
  const [isDeleting, setIsDeleting] = React.useState(false)

  // One clock for the whole render, so two rows a millisecond apart cannot land
  // in different groups or disagree about what "tomorrow" is.
  const [now] = React.useState(() => new Date())

  // Only on a workspace SWITCH. On mount this would clear the `?accountId=`
  // applied below, so the first run is skipped rather than resetting filters to
  // defaults they already hold.
  const mountedWorkspace = React.useRef(workspaceId)
  React.useEffect(() => {
    if (mountedWorkspace.current === workspaceId) return
    mountedWorkspace.current = workspaceId
    setStatusTab('all')
    setAccountId(ALL_ACCOUNTS)
    setMadeBy(ANY_AUTHOR)
    setQuery('')
  }, [workspaceId])

  // An account page's "View all" link lands here already narrowed to that
  // account, rather than on every row the reader then has to re-filter.
  //
  // Read from `window.location` in an effect rather than `useSearchParams`:
  // the hook would make this page need a Suspense boundary to prerender, and
  // reading it during render would hydrate against a server pass that saw no
  // query string.
  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const fromUrl = params.get('accountId')
    if (fromUrl) setAccountId(fromUrl)
    // `?status=draft` from the review link a manager run ends with.
    const status = params.get('status')
    if (status && (TABS as readonly string[]).includes(status)) setStatusTab(status as StatusTab)
  }, [])

  const rows: PostRow[] = React.useMemo(
    () =>
      scheduledPosts
        .filter((post) => post.workspaceId === workspaceId)
        .map((post) => {
          const platformAccounts = getPostPlatformAccounts(post, socialAccounts)
          return {
            post,
            platform: platformAccounts[0]?.platform ?? post.platform ?? '',
            account: platformAccounts[0]?.account ?? null,
            platformStatus: getPostOverallStatus(post),
            platformAccounts,
          }
        }),
    [scheduledPosts, workspaceId, socialAccounts]
  )

  // Only the surfaces this workspace's posts actually came from, so the filter
  // never offers an option that empties the list.
  const authors = React.useMemo(() => {
    const seen = new Set(rows.map((r) => madeByOf(r.post)).filter((m): m is MadeBy => !!m))
    return (['agent', 'web', 'api'] as const).filter((m) => seen.has(m))
  }, [rows])

  const counts = React.useMemo(
    () => ({
      all: rows.length,
      idea: ideas.length,
      draft: rows.filter((r) => r.platformStatus === 'draft').length,
      pending_approval: rows.filter((r) => r.platformStatus === 'pending_approval').length,
      scheduled: rows.filter((r) => r.platformStatus === 'scheduled').length,
      published: rows.filter((r) => r.platformStatus === 'success').length,
      failed: rows.filter((r) => r.platformStatus === 'failed').length,
    }),
    [rows, ideas.length]
  )

  const filtered = React.useMemo(() => {
    const needle = query.trim().toLowerCase()
    return rows.filter((row) => {
      if (statusTab !== 'all') {
        const want = statusTab === 'published' ? 'success' : statusTab
        if (row.platformStatus !== want) return false
      }
      if (accountId !== ALL_ACCOUNTS && row.post.accountId !== accountId) return false
      if (madeBy !== ANY_AUTHOR && madeByOf(row.post) !== madeBy) return false
      if (needle) {
        const account = row.platformAccounts[0]?.account
        const haystack = [
          row.post.content.text,
          account?.accountHandle,
          account?.accountName,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
        if (!haystack.includes(needle)) return false
      }
      return true
    })
  }, [rows, statusTab, accountId, madeBy, query])

  // Clustered before pagination: a fan-out is ONE entry on the page, so a page
  // boundary cannot cut a campaign in half and show it as two partial ones.
  // Failed posts are lifted out of the paginated list into the attention
  // panel, which is never paged: a failure on page 3 is still the first thing
  // to fix. A campaign with one failed member keeps its healthy members in the
  // list, re-clustered without it.
  const failedRows = React.useMemo(
    () =>
      filtered
        .filter((r) => r.platformStatus === 'failed')
        .sort((a, b) => b.post.scheduledFor.getTime() - a.post.scheduledFor.getTime()),
    [filtered]
  )
  const ordered = React.useMemo(
    () => clusterRows(filtered.filter((r) => r.platformStatus !== 'failed'), now),
    [filtered, now]
  )

  const totalPages = Math.max(1, Math.ceil(ordered.length / rowsPerPage))
  const currentPage = Math.min(page, totalPages)
  const start = (currentPage - 1) * rowsPerPage
  const pageRows = ordered.slice(start, start + rowsPerPage)

  React.useEffect(() => {
    setPage(1)
  }, [statusTab, accountId, madeBy, query, rowsPerPage])

  // The "To approve" tab exists while approvals are on, or while anything is
  // still held from when they were.
  const requireApproval = currentWorkspace?.settings?.requireApproval === true
  const tabs = TABS.filter((tab) => tab !== 'pending_approval' || requireApproval || counts.pending_approval > 0)
  const pendingPosts = React.useMemo(
    () => rows.filter((r) => isAwaitingApproval(r.post)).map((r) => r.post),
    [rows]
  )

  const handleRefresh = async () => {
    setIsRefreshing(true)
    try {
      await refreshPosts()
    } catch (error) {
      // Reported: the spinner stops and the list is unchanged, with no toast.
      reportHandledError(error, 'posts_page.refresh')
    } finally {
      setIsRefreshing(false)
    }
  }

  const handleDeleteConfirm = async (confirm?: { deleteFromPlatforms: string[] }) => {
    if (!postToDelete || !user?.uid) return
    setIsDeleting(true)
    try {
      const token = await user.getIdToken()
      const response = await fetch('/api/posts/delete', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          postId: postToDelete.id,
          userId: user.uid,
          deleteFromPlatforms: confirm?.deleteFromPlatforms?.length
            ? confirm.deleteFromPlatforms
            : undefined,
        }),
      })
      if (response.ok) {
        await refreshPosts()
        toast.success(t('delete.success'))
      } else {
        toast.error(t('delete.error'))
      }
    } catch (error) {
      reportHandledError(error, 'posts_page.delete_post')
      toast.error(t('delete.error'))
    } finally {
      setIsDeleting(false)
      setPostToDelete(null)
    }
  }

  if (!currentWorkspace) return <BrandedLoading variant="inline" />

  const isLoading = loading || postsLoading
  // The filter bar is only worth its height once there is something to filter.
  // With no posts at all the page is a single empty state, not a workbench.
  const hasAnyPosts = rows.length > 0 || ideas.length > 0
  const onIdeas = statusTab === 'idea'
  const onBacklog = statusTab === 'draft' || onIdeas

  return (
    <PageShell bleed>
      <div className="shrink-0 px-4 sm:px-6 md:px-10 pt-6 md:pt-8">
        <PageHeader look="landing"
          eyebrow={hasAnyPosts ? t('eyebrowCount', { count: counts.all }) : t('title')}
          title={t('title')}
          description={t('lede')}
          actions={
            <>
              {/* Raised like the actions beside it, icon only. */}
              <RaisedButton
                onClick={handleRefresh}
                disabled={isRefreshing}
                aria-label={t('refresh')}
                title={t('refresh')}
                className="flex cursor-pointer items-center justify-center px-3 py-2.5"
              >
                <RefreshCw className={cn('w-3.5 h-3.5', isRefreshing && 'animate-spin')} />
              </RaisedButton>
              <RaisedButton
                onClick={() => router.push(`/workspace/${workspaceId}/posts/recurring`)}
                className="flex items-center gap-2 px-4 py-2.5 font-sans text-[13px] font-semibold"
              >
                <Repeat className="w-3.5 h-3.5" />
                {t('recurringLink')}
              </RaisedButton>
              <RaisedButton
                onClick={() => router.push(`/workspace/${workspaceId}/posts/import`)}
                className="flex items-center gap-2 px-4 py-2.5 font-sans text-[13px] font-semibold"
              >
                <FileUp className="w-3.5 h-3.5" />
                {t('importCsv')}
              </RaisedButton>
              {onIdeas ? (
                <RaisedButton
                  variant="primary"
                  onClick={() => setIdeaDialog('new')}
                  className="flex items-center gap-2 px-4 py-2.5 font-sans text-[13px] font-semibold"
                >
                  <Lightbulb className="w-3.5 h-3.5" />
                  {t('backlog.newIdea')}
                </RaisedButton>
              ) : (
                <RaisedButton
                  variant="primary"
                  onClick={() => router.push(`/workspace/${workspaceId}/compose`)}
                  className="flex items-center gap-2 px-4 py-2.5 font-sans text-[13px] font-semibold"
                >
                  <SquarePen className="w-3.5 h-3.5" />
                  {t('newPost')}
                </RaisedButton>
              )}
            </>
          }
        />
      </div>

      {/* Toolbar */}
      {hasAnyPosts && (
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 md:px-10 pt-5 pb-4">
          {/* Five segments at their natural width are wider than a phone, and
              the page frame is `overflow-hidden`, so Published and Failed sat
              past the right edge with no way to reach them. The strip scrolls
              instead. */}
          <div className="min-w-0 max-w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <div className="flex w-max" role="group" aria-label={t('statusTabs')}>
              {tabs.map((tab, i) => {
                const active = statusTab === tab
                return (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setStatusTab(tab)}
                    aria-pressed={active}
                    className={segmentInGroup(
                      active,
                      i,
                      cn(
                        'shrink-0 whitespace-nowrap flex items-center gap-2 px-4 py-2.5 text-[13px] font-semibold',
                        !active && 'text-ink',
                        i === 0 && 'rounded-l-[4px]',
                        i === tabs.length - 1 && 'rounded-r-[4px]'
                      )
                    )}
                  >
                    {t(`status.${tab}`)}
                    <span
                      className={cn(
                        'font-mono text-[11px] font-normal tabular-nums',
                        active
                          ? 'text-paper/70'
                          : tab === 'failed' && counts.failed > 0
                            ? 'text-danger'
                            : tab === 'pending_approval' && counts.pending_approval > 0
                              ? 'text-flame'
                              : 'text-[#8C857D]'
                      )}
                    >
                      {counts[tab]}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
            <div className="flex items-center gap-2 w-full sm:w-[240px] px-3 py-[9px] bg-paper border border-rule rounded-[4px] focus-within:border-ink transition-colors">
              <Search className="w-3.5 h-3.5 shrink-0 text-[#8C857D]" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('searchPlaceholder')}
                aria-label={t('searchPlaceholder')}
                className="w-full bg-transparent font-sans text-[13px] text-ink placeholder:text-ink-muted focus:outline-none"
              />
            </div>

            <AccountFilter
              accounts={socialAccounts}
              value={accountId}
              onChange={setAccountId}
              allLabel={t('allAccounts')}
            />

            <MadeByFilterSelect authors={authors} value={madeBy} onChange={setMadeBy} />
          </div>
        </div>
      )}

      {/* Rows */}
      <div className={cn('flex-1 min-h-0 overflow-auto px-4 sm:px-6 md:px-10 pb-8', !hasAnyPosts && 'pt-6')}>
        {!isLoading && !hasAnyPosts && firstRunStep ? (
          <FirstRunEmptyState surface="posts" step={firstRunStep} />
        ) : !isLoading && !hasAnyPosts ? (
          <AppEmptyState
            icon={FileText}
            title={t('noPosts.title')}
            description={t('noPosts.description')}
            action={
              <RaisedButton
                variant="primary"
                onClick={() => router.push(`/workspace/${workspaceId}/connections`)}
                className="px-5 py-2.5 font-sans text-[13px] font-semibold"
              >
                {t('noPosts.installCta')}
              </RaisedButton>
            }
          />
        ) : (
          <>
          {!isLoading && (
            <ApprovalBar
              pending={pendingPosts}
              workspaceName={currentWorkspace.name}
              requireApproval={requireApproval}
              canDecide={!!access?.canDecide}
              onDecided={refreshPosts}
            />
          )}
          {!isLoading && (
            <AttentionPanel
              rows={failedRows}
              onRowClick={setPreviewPost}
              onEditPost={(post) =>
                router.push(`/workspace/${workspaceId}/compose?postId=${post.id}`)
              }
              onDeletePost={setPostToDelete}
              onReconnect={() => router.push(`/workspace/${workspaceId}/connections`)}
              onRefresh={refreshPosts}
            />
          )}
          {onIdeas ? (
            !ideasLoaded ? (
              <BrandedLoading variant="inline" />
            ) : (
              <BacklogView
                key="ideas"
                only="ideas"
                workspaceId={workspaceId}
                drafts={[]}
                ideas={ideas}
                reloadIdeas={reloadIdeas}
                query={query}
                accountFiltered={false}
                socialAccounts={socialAccounts}
                onEditPost={(post) => router.push(`/workspace/${workspaceId}/compose?postId=${post.id}`)}
                onDeletePost={setPostToDelete}
                onRefreshPosts={refreshPosts}
                ideaDialog={ideaDialog}
                setIdeaDialog={setIdeaDialog}
              />
            )
          ) : statusTab === 'draft' ? (
            <BacklogView
              key="drafts"
              only="drafts"
              workspaceId={workspaceId}
              drafts={filtered.filter((r) => r.platformStatus === 'draft')}
              ideas={[]}
              reloadIdeas={reloadIdeas}
              query={query}
              accountFiltered={accountId !== ALL_ACCOUNTS || madeBy !== ANY_AUTHOR}
              socialAccounts={socialAccounts}
              onEditPost={(post) => router.push(`/workspace/${workspaceId}/compose?postId=${post.id}`)}
              onDeletePost={setPostToDelete}
              onRefreshPosts={refreshPosts}
              ideaDialog={null}
              setIdeaDialog={setIdeaDialog}
            />
          ) : (
          <PostsTable
            clusters={pageRows}
            now={now}
            loading={isLoading}
            onRowClick={setPreviewPost}
            onPreviewClick={(row) => setPreviewRow(row)}
            onEditPost={(post) =>
              router.push(`/workspace/${workspaceId}/compose?postId=${post.id}`)
            }
            onReusePost={(post) =>
              router.push(`/workspace/${workspaceId}/compose?postId=${post.id}&reuse=true`)
            }
            onDeletePost={setPostToDelete}
            onRefresh={refreshPosts}
            canDecide={!!access?.canDecide}
            empty={
              failedRows.length > 0 ? null : (
                <div className="py-14 text-center font-sans text-[13px] text-ink-muted">
                  {t('noMatches')}
                </div>
              )
            }
          />
          )}
          </>
        )}
      </div>

      {/* Footer */}
      {hasAnyPosts && !isLoading && !onBacklog && ordered.length + failedRows.length > 0 && (
        <footer className="shrink-0 flex flex-wrap items-center justify-between gap-4 px-4 sm:px-6 md:px-10 py-3 border-t border-rule">
          <span className="font-mono text-[12px] text-ink-muted">
            {t('pagination.showingOf', {
              shown: pageRows.length + failedRows.length,
              total: ordered.length + failedRows.length,
            })}
          </span>
          <div className="flex items-center gap-3">
            {totalPages > 1 && (
              <div className="flex items-center gap-1.5">
                <PageStep
                  label={t('pagination.previous')}
                  disabled={currentPage === 1}
                  onClick={() => setPage(currentPage - 1)}
                  direction="prev"
                />
                <span className="font-mono text-[12px] text-ink-soft tabular-nums min-w-[3.5ch] text-center">
                  {currentPage}/{totalPages}
                </span>
                <PageStep
                  label={t('pagination.next')}
                  disabled={currentPage === totalPages}
                  onClick={() => setPage(currentPage + 1)}
                  direction="next"
                />
              </div>
            )}
            <span className={META_TEXT}>
              {t('pagination.rows')}
            </span>
            <Select
              value={String(rowsPerPage)}
              onValueChange={(value) => setRowsPerPage(Number(value))}
            >
              <SelectTrigger
                aria-label={t('pagination.rows')}
                className="w-auto h-auto gap-2 px-[11px] py-[7px] bg-paper border border-rule rounded-[4px] font-mono text-[12px] font-semibold text-ink"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[25, 50, 100, 200].map((n) => (
                  <SelectItem key={n} value={String(n)}>
                    {n}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </footer>
      )}

      {previewRow && (
        <MobilePreviewDialog
          post={previewRow.post}
          platform={previewRow.platform}
          account={previewRow.account}
          platformAccounts={previewRow.platformAccounts}
          open
          onOpenChange={(open) => !open && setPreviewRow(null)}
        />
      )}

      {previewPost && (
        <PostPreviewModal
          post={previewPost}
          socialAccounts={socialAccounts}
          open
          onOpenChange={(open) => !open && setPreviewPost(null)}
          onUpdate={async () => {
            await refreshPosts()
          }}
        />
      )}

      <DeletePostConfirmationDialog
        open={!!postToDelete}
        onOpenChange={(open) => !open && setPostToDelete(null)}
        onConfirm={handleDeleteConfirm}
        isDeleting={isDeleting}
        post={postToDelete}
      />
    </PageShell>
  )
}

/**
 * Filters by account, not by platform.
 *
 * A post is bound to exactly one account, and a workspace can hold two
 * accounts on the same platform — a personal LinkedIn and a company one. A
 * platform filter cannot separate those, which is the case the filter exists
 * for.
 */
function AccountFilter({
  accounts,
  value,
  onChange,
  allLabel,
}: {
  accounts: SocialAccount[]
  value: string
  onChange: (value: string) => void
  allLabel: string
}) {
  if (accounts.length === 0) return null

  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger
        aria-label={allLabel}
        className="w-auto h-auto gap-2 px-3 py-[9px] bg-paper border border-rule rounded-[4px] font-sans text-[13px] text-ink [&>svg:last-child]:hidden"
      >
        <SlidersHorizontal className="w-3.5 h-3.5 shrink-0 text-[#8C857D]" />
        <SelectValue />
        <ChevronDown className="w-3 h-3 shrink-0 text-[#8C857D]" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL_ACCOUNTS}>{allLabel}</SelectItem>
        {accounts.map((account) => (
          <SelectItem key={account.id} value={account.id}>
            {account.accountHandle || account.accountName || getPlatformDisplayName(account.platform)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/**
 * Filters by who wrote the post: the agent, the web composer, or the API.
 * Hidden until the workspace holds posts from more than one of them, because
 * a filter with one real option only ever narrows to everything.
 */
function MadeByFilterSelect({
  authors,
  value,
  onChange,
}: {
  authors: readonly MadeBy[]
  value: MadeByFilter
  onChange: (value: MadeByFilter) => void
}) {
  const t = useTranslations('posts.madeBy')
  if (authors.length < 2) return null

  return (
    <Select value={value} onValueChange={(v) => onChange(v as MadeByFilter)}>
      <SelectTrigger
        aria-label={t('filterLabel')}
        className="w-auto h-auto gap-2 px-3 py-[9px] bg-paper border border-rule rounded-[4px] font-sans text-[13px] text-ink [&>svg:last-child]:hidden"
      >
        <Bot className="w-3.5 h-3.5 shrink-0 text-[#8C857D]" />
        <span className="text-ink-muted">{t('filterPrefix')}</span>
        <SelectValue />
        <ChevronDown className="w-3 h-3 shrink-0 text-[#8C857D]" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ANY_AUTHOR}>{t('any')}</SelectItem>
        {authors.map((author) => (
          <SelectItem key={author} value={author}>
            {t(author)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

function PageStep({
  label,
  disabled,
  onClick,
  direction,
}: {
  label: string
  disabled: boolean
  onClick: () => void
  direction: 'prev' | 'next'
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className={cn(
        'w-7 h-7 flex items-center justify-center rounded-[3px] transition-colors',
        disabled ? 'text-ink-faint cursor-not-allowed' : 'text-ink-soft hover:bg-paper hover:text-ink'
      )}
    >
      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={2}
          d={direction === 'prev' ? 'M15 19l-7-7 7-7' : 'M9 5l7 7-7 7'}
        />
      </svg>
    </button>
  )
}
