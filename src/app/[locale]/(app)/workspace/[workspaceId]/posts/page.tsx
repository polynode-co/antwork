'use client'

import React from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import {
  CalendarDays,
  ChevronDown,
  FileText,
  FileUp,
  List,
  Plus,
  RefreshCw,
  Repeat,
  Search,
  SlidersHorizontal,
  SquarePen,
} from 'lucide-react'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { reportHandledError } from '@/lib/error-reporting'
import { deleteLeftPostGone } from '@/lib/posts/delete-outcome'
import { cn } from '@/lib/utils'
import type { ScheduledPost, SocialAccount } from '@/types/database'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { AppEmptyState } from '@/components/ui/app-surface'
import { FirstRunEmptyState, useFirstRunStep } from '@/components/onboarding/first-run-guide'
import { PageShell } from '@/components/ui/app-page'
import { flatButtonClass } from '@/components/ui/flat-button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { MobilePreviewDialog } from '@/components/posts/previews/mobile-preview-dialog'
import { DeletePostConfirmationDialog } from '@/components/posts/dialogs/delete-post-confirmation-dialog'
import { PlatformLogo, PostsTable, type PostRow } from '@/components/posts/tables/posts-table'
import { sortPostSections, type PostSort } from '@/components/posts/shared/post-sort'
import {
  ALL_ACCOUNTS,
  DEFAULT_POSTS_VIEW,
  parsePostsView,
  postsViewSearch,
  rememberPostsView,
  type PostsTab,
} from '@/components/posts/shared/posts-view'
import { BulkBar } from '@/components/posts/tables/bulk-bar'
import { AttentionPanel } from '@/components/posts/tables/attention-panel'
import { ApprovalBar } from '@/components/posts/tables/approval-bar'
import { isAwaitingApproval } from '@/components/posts/shared/post-groups'
import {
  buildSections,
  failedNeedsYou,
  firstCommentSkipped,
  limitSections,
  needsReconnect,
  needsYou,
  sectionFor,
} from '@/components/posts/shared/post-sections'
import { useWorkspaceAccess } from '@/hooks/use-workspace-access'
import { useFirstCommentLocked } from '@/hooks/use-first-comment-locked'
import {
  getPostOverallStatus,
  getPostPlatformAccounts,
  getPlatformDisplayName,
} from '@/components/posts/shared/table-utils'
import { Link } from '@/i18n/routing'
import { IdeasBanner, IdeasView, ideaHref } from '@/components/posts/ideas/ideas-view'
import { useIdeas } from '@/components/posts/ideas/use-ideas'
import { splitIdeas } from '@/components/posts/ideas/idea-model'

type Tab = PostsTab

// Left to right: an idea, everything, what needs you, then a post's life
// (Posts v3, Pencil `jqMAq`).
const TABS: Tab[] = ['ideas', 'all', 'needs_you', 'draft', 'scheduled', 'published']
/** Rows per "Load more". A post's versions are never split across it. */
const PAGE = 25

function inTab(post: ScheduledPost, tab: Tab, account?: SocialAccount | null, firstCommentLocked = false): boolean {
  switch (tab) {
    case 'all':
      return true
    case 'needs_you':
      return needsYou(post, account, { firstCommentLocked })
    case 'draft':
      return getPostOverallStatus(post) === 'draft'
    case 'scheduled':
      return getPostOverallStatus(post) === 'scheduled'
    case 'published':
      return getPostOverallStatus(post) === 'success'
    case 'ideas':
      return false
  }
}

export default function PostsPage() {
  const params = useParams()
  const router = useRouter()
  const workspaceId = params.workspaceId as string
  const t = useTranslations('posts')
  const tList = useTranslations('posts.list')
  const tIdeas = useTranslations('posts.ideas')

  const { scheduledPosts, refreshPosts, currentWorkspace, loading, postsLoading } = useWorkspace()
  const { user } = useAuth()
  // Every account, the ones that need reconnecting included: their scheduled
  // posts are the ones Needs you and the red "Reconnect" badge warn about.
  const { allAccounts: socialAccounts } = useSocialAccounts()
  // Before any early return: it is a hook.
  const firstRunStep = useFirstRunStep()
  const { access } = useWorkspaceAccess()
  const firstCommentLocked = useFirstCommentLocked()

  // Posts change outside this tab too (an AI through MCP, the API, another
  // tab). Coming back to the tab reads the list again, so it does not offer
  // posts that are already gone.
  React.useEffect(() => {
    const onVisible = () => {
      // Quiet: no loading state over a list that is already on screen.
      // `refreshPosts` reports its own failures.
      if (document.visibilityState === 'visible') void refreshPosts({ quiet: true })
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [refreshPosts])

  const [tab, setTabState] = React.useState<Tab>('all')
  const { ideas, open: openIdeas, loaded: ideasLoaded, reload: reloadIdeas } = useIdeas(workspaceId)
  const [accountId, setAccountIdState] = React.useState<string>(ALL_ACCOUNTS)
  const [query, setQueryState] = React.useState('')
  const [sort, setSortState] = React.useState<PostSort | null>(null)
  const [limit, setLimit] = React.useState(PAGE)
  const [selected, setSelected] = React.useState<Set<string>>(new Set())
  const [isRefreshing, setIsRefreshing] = React.useState(false)

  // A new tab, account or search starts from the first page with nothing selected.
  const resetPage = () => {
    setLimit(PAGE)
    setSelected(new Set())
  }
  const setTab = (next: Tab) => {
    setTabState(next)
    resetPage()
  }
  const setAccountId = (next: string) => {
    setAccountIdState(next)
    resetPage()
  }
  const setQuery = (next: string) => {
    setQueryState(next)
    resetPage()
  }
  const setSort = (next: PostSort | null) => {
    setSortState(next)
    setLimit(PAGE)
  }

  const [previewRow, setPreviewRow] = React.useState<PostRow | null>(null)
  const [postToDelete, setPostToDelete] = React.useState<ScheduledPost | null>(null)
  const [isDeleting, setIsDeleting] = React.useState(false)

  // One clock for the whole render, so two rows a millisecond apart cannot land
  // in different sections or disagree about what "today" is.
  const [now] = React.useState(() => new Date())

  // Only on a workspace SWITCH. On mount this would clear the view read from
  // the URL below, so the first run is skipped rather than resetting filters
  // to defaults they already hold.
  const mountedWorkspace = React.useRef(workspaceId)
  React.useEffect(() => {
    if (mountedWorkspace.current === workspaceId) return
    mountedWorkspace.current = workspaceId
    setTabState(DEFAULT_POSTS_VIEW.tab)
    setAccountIdState(DEFAULT_POSTS_VIEW.accountId)
    setQueryState(DEFAULT_POSTS_VIEW.query)
    setSortState(DEFAULT_POSTS_VIEW.sort)
    setSelected(new Set())
  }, [workspaceId])

  // The view lives in the URL (`posts-view.ts`): an account page's "View all"
  // lands already narrowed to that account, and Back or a reload restores the
  // tab, account, search and sort that were left.
  //
  // Read from `window.location` in an effect rather than `useSearchParams`:
  // the hook would make this page need a Suspense boundary to prerender, and
  // reading it during render would hydrate against a server pass that saw no
  // query string.
  const [urlRead, setUrlRead] = React.useState(false)
  React.useEffect(() => {
    const view = parsePostsView(window.location.search)
    setTabState(view.tab)
    setAccountIdState(view.accountId)
    setQueryState(view.query)
    setSortState(view.sort)
    setUrlRead(true)
  }, [])

  // Every change goes back into the URL, replacing the entry rather than
  // adding one, so Back still leaves the page in one step. Not before the URL
  // was read, or the defaults of the first render would wipe it.
  React.useEffect(() => {
    if (!urlRead) return
    const search = postsViewSearch({ tab, accountId, query, sort }, window.location.search)
    if (search !== window.location.search) {
      window.history.replaceState(window.history.state, '', `${window.location.pathname}${search}${window.location.hash}`)
    }
    rememberPostsView(workspaceId, search)
  }, [urlRead, tab, accountId, query, sort, workspaceId])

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

  const counts = React.useMemo(() => {
    const out = { ideas: openIdeas.length } as Record<Tab, number>
    for (const tb of TABS) if (tb !== 'ideas') out[tb] = rows.filter((r) => inTab(r.post, tb, r.account, firstCommentLocked)).length
    return out
  }, [rows, openIdeas.length, firstCommentLocked])
  // Failed posts sit in Needs you with the ones waiting for approval; the tab
  // shows them as their own red count so a failure is never hidden behind a
  // neutral number. A post held to go out on its own is not listed there, so
  // it is not counted either.
  const failedCount = React.useMemo(
    () => rows.filter((r) => failedNeedsYou(r.post)).length,
    [rows]
  )
  const draftedThisMonth = React.useMemo(() => splitIdeas(ideas, now).draftedThisMonth.length, [ideas, now])

  // "9 going out this week": scheduled or held, today through Sunday.
  const goingOutThisWeek = React.useMemo(
    () =>
      rows.filter((r) => {
        const status = getPostOverallStatus(r.post)
        if (status !== 'scheduled' && status !== 'pending_approval') return false
        const section = sectionFor(r.post, now)
        return section === 'today' || section === 'thisWeek'
      }).length,
    [rows, now]
  )

  const filtered = React.useMemo(() => {
    const needle = query.trim().toLowerCase()
    return rows.filter((row) => {
      if (!inTab(row.post, tab, row.account, firstCommentLocked)) return false
      if (accountId !== ALL_ACCOUNTS && row.post.accountId !== accountId) return false
      if (needle) {
        const account = row.platformAccounts[0]?.account
        const haystack = [row.post.content.text, account?.accountHandle, account?.accountName]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
        if (!haystack.includes(needle)) return false
      }
      return true
    })
  }, [rows, tab, accountId, query, firstCommentLocked])

  // Needs you lifts failures into the attention panel, which says why and
  // offers the reconnect and the retry; everywhere else they are rows.
  const failedRows = React.useMemo(
    () =>
      tab === 'needs_you'
        ? filtered
            .filter((r) => r.platformStatus === 'failed')
            .sort((a, b) => b.post.scheduledFor.getTime() - a.post.scheduledFor.getTime())
        : [],
    [filtered, tab]
  )
  // Scheduled posts whose account needs reconnecting: they fail at their time
  // unless it is fixed, so Needs you lists them under their own heading with
  // the Reconnect action (#3274).
  const willFailRows = React.useMemo(
    () => (tab === 'needs_you' ? filtered.filter((r) => needsReconnect(r.post, r.account)) : []),
    [filtered, tab]
  )
  // Scheduled posts that go out without their first comment, because the
  // account's grant lacks the comment permission: their own heading, with the
  // same Reconnect action (#3402).
  const commentSkippedRows = React.useMemo(
    () =>
      tab === 'needs_you'
        ? filtered.filter((r) => !needsReconnect(r.post, r.account) && firstCommentSkipped(r.post, r.account, firstCommentLocked))
        : [],
    [filtered, tab, firstCommentLocked]
  )
  const tableRows = React.useMemo(
    () =>
      tab === 'needs_you'
        ? filtered.filter(
            (r) =>
              r.platformStatus !== 'failed' &&
              !needsReconnect(r.post, r.account) &&
              !firstCommentSkipped(r.post, r.account, firstCommentLocked)
          )
        : filtered,
    [filtered, tab, firstCommentLocked]
  )
  const willFailSections = React.useMemo(() => buildSections(willFailRows, now), [willFailRows, now])
  const commentSkippedSections = React.useMemo(() => buildSections(commentSkippedRows, now), [commentSkippedRows, now])
  const sections = React.useMemo(() => sortPostSections(buildSections(tableRows, now), sort), [tableRows, now, sort])
  const page = React.useMemo(() => limitSections(sections, limit), [sections, limit])


  // A selection only holds posts that still exist.
  const selectedRows = React.useMemo(() => rows.filter((r) => selected.has(r.post.id)), [rows, selected])

  const requireApproval = currentWorkspace?.settings?.requireApproval === true
  const pendingPosts = React.useMemo(
    () => rows.filter((r) => isAwaitingApproval(r.post)).map((r) => r.post),
    [rows]
  )

  const handleRefresh = async () => {
    setIsRefreshing(true)
    try {
      await Promise.all([refreshPosts(), reloadIdeas()])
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
      // A 404 is a post already deleted elsewhere (MCP, API, another tab).
      if (deleteLeftPostGone(response)) {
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
  // The tabs and filters are only worth their height once there is something
  // to filter. With no posts at all the page is a single empty state.
  const hasAnyPosts = rows.length > 0 || ideas.length > 0
  const onIdeas = tab === 'ideas'
  const editPost = (post: ScheduledPost) => router.push(`/workspace/${workspaceId}/compose?postId=${post.id}`)
  const openPost = (post: ScheduledPost) => router.push(`/workspace/${workspaceId}/posts/${post.id}`)
  const pad = 'px-4 sm:px-6 md:px-7'

  return (
    <PageShell bleed>
      <div className="flex-1 min-h-0 overflow-auto">
        {/* Header */}
        <header className={cn(pad, 'pt-6 md:pt-8 flex flex-wrap items-start justify-between gap-4')}>
          <div className="min-w-0 flex flex-col gap-1">
            <h1 className="font-ibm-plex font-light text-[24px] leading-[1.15] tracking-[-0.01em] text-ink">
              {t('title')}
            </h1>
            <p className="font-sans text-[13px] text-ink-soft">
              {onIdeas && ideasLoaded
                ? (ideas.length === 0
                    ? [tIdeas('subtitleEmpty'), tIdeas('subtitleDrafts', { count: counts.draft }), currentWorkspace.name]
                    : [
                        tIdeas('subtitle', { count: counts.ideas }),
                        ...(draftedThisMonth > 0 ? [tIdeas('subtitleDrafted', { count: draftedThisMonth })] : []),
                        currentWorkspace.name,
                      ]
                  ).join(' · ')
                : hasAnyPosts
                ? [
                    tList('subtitlePosts', { count: counts.all }),
                    tList('subtitleWeek', { count: goingOutThisWeek }),
                    currentWorkspace.name,
                  ].join(' · ')
                : t('lede')}
            </p>
          </div>
          {onIdeas ? (
            ideas.length > 0 && (
              <Link href={ideaHref(workspaceId, 'new')} className={cn(flatButtonClass(), 'hidden md:inline-flex')}>
                <Plus className="w-3.5 h-3.5" />
                {tIdeas('newIdea')}
              </Link>
            )
          ) : (
          <div className="flex flex-wrap items-center gap-2">
            <ViewSwitch workspaceId={workspaceId} />
            <button
              type="button"
              onClick={() => router.push(`/workspace/${workspaceId}/posts/recurring`)}
              className={flatButtonClass()}
            >
              <Repeat className="w-3.5 h-3.5" />
              {t('recurringLink')}
            </button>
            <button
              type="button"
              onClick={() => router.push(`/workspace/${workspaceId}/posts/import`)}
              className={flatButtonClass()}
            >
              <FileUp className="w-3.5 h-3.5" />
              {t('importCsv')}
            </button>
            <button
              type="button"
              onClick={() => router.push(`/workspace/${workspaceId}/compose`)}
              className={flatButtonClass('primary')}
            >
              <SquarePen className="w-3.5 h-3.5" />
              {t('newPost')}
            </button>
          </div>
          )}
        </header>

        <div className={cn(pad, 'pt-5 pb-8')}>
          {!isLoading && !hasAnyPosts && firstRunStep ? (
            <FirstRunEmptyState surface="posts" step={firstRunStep} />
          ) : !isLoading && !hasAnyPosts ? (
            <AppEmptyState
              icon={FileText}
              title={t('noPosts.title')}
              description={t('noPosts.description')}
              action={
                <button
                  type="button"
                  onClick={() => router.push(`/workspace/${workspaceId}/connections`)}
                  className={flatButtonClass('primary')}
                >
                  {t('noPosts.installCta')}
                </button>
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

              {onIdeas && ideasLoaded && <IdeasBanner workspaceId={workspaceId} ideas={ideas} />}

              {/* Tabs: they scroll sideways on a phone rather than wrapping. */}
              <div className="-mx-4 sm:mx-0 px-4 sm:px-0 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden border-b border-rule">
                <div className="flex w-max gap-6" role="tablist" aria-label={t('statusTabs')}>
                  {TABS.map((tb) => {
                    const active = tab === tb
                    const urgent = tb === 'needs_you' && counts.needs_you > 0
                    const failedHere = tb === 'needs_you' ? failedCount : 0
                    return (
                      <button
                        key={tb}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setTab(tb)}
                        className={cn(
                          'shrink-0 whitespace-nowrap flex items-center gap-2 pb-2.5 pt-1 -mb-px border-b-2 font-sans text-[13.5px] transition-colors',
                          active ? 'border-ink text-ink font-semibold' : 'border-transparent text-ink-soft hover:text-ink'
                        )}
                      >
                        {tList(`tabs.${tb}`)}
                        {failedHere > 0 && (
                          <span
                            title={tList('failedCount', { count: failedHere })}
                            aria-label={tList('failedCount', { count: failedHere })}
                            className="font-mono text-[10.5px] tabular-nums min-w-[18px] h-[18px] px-1 inline-flex items-center justify-center rounded-full bg-danger text-white"
                          >
                            {failedHere}
                          </span>
                        )}
                        {(failedHere === 0 || counts[tb] > failedHere) && (
                        <span
                          className={cn(
                            'font-mono text-[10.5px] tabular-nums',
                            urgent
                              ? 'min-w-[18px] h-[18px] px-1 inline-flex items-center justify-center rounded-full bg-ink text-paper'
                              : active
                                ? 'px-1.5 rounded-[3px] bg-band text-ink-soft'
                                : 'text-ink-muted'
                          )}
                        >
                          {failedHere > 0 ? counts[tb] - failedHere : counts[tb]}
                        </span>
                        )}
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Toolbar (Ideas has its own, in IdeasView) */}
              {!onIdeas && (
              <>
              <div className="flex flex-wrap items-center gap-2.5 pt-4">
                <div className="flex flex-1 min-w-[220px] items-center gap-2 px-3 h-9 bg-white border border-rule-strong rounded-[4px] focus-within:border-ink transition-colors">
                  <Search className="w-3.5 h-3.5 shrink-0 text-ink-warm" />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={tList('searchPlaceholder')}
                    aria-label={tList('searchPlaceholder')}
                    className="w-full bg-transparent font-sans text-[13px] text-ink placeholder:text-ink-muted focus:outline-none"
                  />
                </div>
                <AccountFilter
                  accounts={socialAccounts}
                  value={accountId}
                  onChange={setAccountId}
                  allLabel={tList('allNetworks')}
                />
              </div>

              {/* Count row */}
              <div className="flex flex-wrap items-center gap-2.5 py-3">
                <button
                  type="button"
                  onClick={handleRefresh}
                  disabled={isRefreshing}
                  className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[4px] border border-rule-strong bg-white font-sans text-[12.5px] font-semibold text-ink hover:border-ink transition-colors disabled:opacity-60"
                >
                  <RefreshCw className={cn('w-3.5 h-3.5', isRefreshing && 'animate-spin')} />
                  {tList('refresh')}
                </button>
                <span className="font-sans text-[13px] text-ink">
                  <span className="font-semibold">{tList('count', { count: filtered.length })}</span>
                  <span className="hidden sm:inline text-ink-soft"> · {tList('countHint')}</span>
                </span>
              </div>
              </>
              )}

              {!isLoading && tab === 'needs_you' && failedRows.length > 0 && (
                <h2 className="mt-5 -mb-3 font-mono text-[10.5px] font-semibold uppercase tracking-[0.12em] text-danger">
                  {tList('needsYouFailed', { count: failedRows.length })}
                </h2>
              )}
              {!isLoading && tab === 'needs_you' && (
                <AttentionPanel
                  rows={failedRows}
                  onRowClick={openPost}
                  onEditPost={editPost}
                  onDeletePost={setPostToDelete}
                  onReconnect={() => router.push(`/workspace/${workspaceId}/connections`)}
                  onRefresh={refreshPosts}
                />
              )}

              {!isLoading && tab === 'needs_you' && willFailRows.length > 0 && (
                <section className="mt-5 flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.12em] text-danger">
                      {tList('needsYouWillFail', { count: willFailRows.length })}
                    </h2>
                    <Link
                      href={`/workspace/${workspaceId}/connections` as never}
                      className={flatButtonClass('primary', 'xs')}
                    >
                      {tList('reconnect')}
                    </Link>
                  </div>
                  <PostsTable
                    sections={willFailSections}
                    now={now}
                    loading={false}
                    onRowClick={openPost}
                    onPreviewClick={(row) => setPreviewRow(row)}
                    onEditPost={editPost}
                    onDeletePost={setPostToDelete}
                    onRefresh={refreshPosts}
                    canDecide={!!access?.canDecide}
                  />
                </section>
              )}

              {!isLoading && tab === 'needs_you' && commentSkippedRows.length > 0 && (
                <section className="mt-5 flex flex-col gap-2" data-testid="needs-you-first-comment-skipped">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-col gap-0.5">
                      <h2 className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.12em] text-flame">
                        {tList('needsYouFirstCommentSkipped', { count: commentSkippedRows.length })}
                      </h2>
                      <p className="font-sans text-[12.5px] text-ink-soft">{tList('needsYouFirstCommentSkippedHint')}</p>
                    </div>
                    <Link
                      href={`/workspace/${workspaceId}/connections` as never}
                      className={flatButtonClass('primary', 'xs')}
                    >
                      {tList('reconnect')}
                    </Link>
                  </div>
                  <PostsTable
                    sections={commentSkippedSections}
                    now={now}
                    loading={false}
                    onRowClick={openPost}
                    onPreviewClick={(row) => setPreviewRow(row)}
                    onEditPost={editPost}
                    onDeletePost={setPostToDelete}
                    onRefresh={refreshPosts}
                    canDecide={!!access?.canDecide}
                  />
                </section>
              )}

              {!onIdeas && (
                <BulkBar
                  workspaceId={workspaceId}
                  rows={selectedRows}
                  onClear={() => setSelected(new Set())}
                  onRefreshPosts={refreshPosts}
                  onRefreshIdeas={reloadIdeas}
                />
              )}

              {onIdeas ? (
                !ideasLoaded ? (
                  <BrandedLoading variant="inline" />
                ) : (
                  <IdeasView
                    workspaceId={workspaceId}
                    ideas={ideas}
                    reloadIdeas={reloadIdeas}
                    posts={scheduledPosts}
                    draftCount={counts.draft}
                    onOpenDrafts={() => setTab('draft')}
                  />
                )
              ) : (
                <>
                  {!isLoading && tab === 'needs_you' && tableRows.length > 0 && (
                    <h2 className="mt-4 -mb-1 font-mono text-[10.5px] font-semibold uppercase tracking-[0.12em] text-ink-soft">
                      {tList('needsYouApproval', { count: tableRows.length })}
                    </h2>
                  )}
                  <PostsTable
                    sections={page.sections}
                    now={now}
                    loading={isLoading}
                    selected={selected}
                    onSelect={(ids, on) =>
                      setSelected((prev) => {
                        const next = new Set(prev)
                        for (const id of ids) {
                          if (on) next.add(id)
                          else next.delete(id)
                        }
                        return next
                      })
                    }
                    onRowClick={openPost}
                    onPreviewClick={(row) => setPreviewRow(row)}
                    onEditPost={editPost}
                    onAddMedia={(post) =>
                      router.push(`/workspace/${workspaceId}/compose?postId=${post.id}&focus=media`)
                    }
                    onReusePost={(post) =>
                      router.push(`/workspace/${workspaceId}/compose?postId=${post.id}&reuse=true`)
                    }
                    onDeletePost={setPostToDelete}
                    onRefresh={refreshPosts}
                    canDecide={!!access?.canDecide}
                    sort={sort}
                    onSortChange={setSort}
                    empty={
                      failedRows.length > 0 || willFailRows.length > 0 || commentSkippedRows.length > 0 ? null : (
                        <div className="py-14 text-center font-sans text-[13px] text-ink-muted border border-rule rounded-[6px] bg-white">
                          {t('noMatches')}
                        </div>
                      )
                    }
                  />
                  {!isLoading && page.total > 0 && (
                    <div className="flex items-center justify-between gap-4 pt-3">
                      <span className="font-sans text-[12.5px] text-ink-muted">
                        {tList('showing', { shown: page.shown, total: page.total })}
                      </span>
                      {page.shown < page.total && (
                        <button
                          type="button"
                          onClick={() => setLimit((n) => n + PAGE)}
                          className="font-sans text-[13px] font-semibold text-ink hover:text-flame transition-colors"
                        >
                          {tList('loadMore')}
                        </button>
                      )}
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </div>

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

/** List here, Calendar one click away: the same posts on the calendar page. */
function ViewSwitch({ workspaceId }: { workspaceId: string }) {
  const t = useTranslations('posts.list.view')
  const item = 'inline-flex items-center gap-1.5 px-2.5 h-[26px] rounded-[4px] font-sans text-[12.5px]'
  return (
    <nav aria-label={t('label')} className="hidden sm:inline-flex items-center p-[2px] border border-rule rounded-[6px] bg-white">
      <span aria-current="page" className={cn(item, 'bg-band font-semibold text-ink')}>
        <List className="w-3.5 h-3.5" />
        {t('list')}
      </span>
      <Link href={`/workspace/${workspaceId}/calendar`} className={cn(item, 'text-ink-soft hover:text-ink')}>
        <CalendarDays className="w-3.5 h-3.5" />
        {t('calendar')}
      </Link>
    </nav>
  )
}

/**
 * Filters by account, not by platform.
 *
 * A post is bound to exactly one account, and a workspace can hold two
 * accounts on the same platform: a personal LinkedIn and a company one. A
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
        className="w-auto h-9 gap-2 px-3 bg-white border border-rule-strong rounded-[4px] font-sans text-[13px] text-ink [&>svg:last-child]:hidden"
      >
        <SlidersHorizontal className="w-3.5 h-3.5 shrink-0 text-ink-warm" />
        <SelectValue />
        <ChevronDown className="w-3 h-3 shrink-0 text-ink-warm" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL_ACCOUNTS}>{allLabel}</SelectItem>
        {accounts.map((account) => (
          <SelectItem key={account.id} value={account.id}>
            <span className="inline-flex items-center gap-2">
              <PlatformLogo platform={account.platform} size={14} />
              {account.accountHandle || account.accountName || getPlatformDisplayName(account.platform)}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
