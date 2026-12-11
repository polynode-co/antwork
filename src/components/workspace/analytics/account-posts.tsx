'use client'

import * as React from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { List, PenLine } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { flatButtonClass } from '@/components/ui/flat-button'
import { useWorkspace } from '@/contexts/workspace-context'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { PostsTable, type PostRow } from '@/components/posts/tables/posts-table'
import { sortPostSections, type PostSort } from '@/components/posts/shared/post-sort'
import { MobilePreviewDialog } from '@/components/posts/previews/mobile-preview-dialog'
import { buildSections, limitSections } from '@/components/posts/shared/post-sections'
import { getPostOverallStatus, getPostPlatformAccounts } from '@/components/posts/shared/table-utils'
import { accountPosts } from '@/lib/metrics/analytics-overview'
import { POSTS_ORIGIN, withPostOrigin, type PostOrigin } from '@/lib/posts/post-origin'

/** Rows per "Load more", as on the Posts page. */
const PAGE = 25

/**
 * The account's posts in the workspace's loaded list: every status, or with
 * `only`, just those posts (Analytics passes the ones published in its
 * window). `only: null` means that list is not known yet, and reads as loading.
 */
export function useAccountPostRows(
  workspaceId: string,
  accountId: string,
  only?: ReadonlySet<string> | null,
): { rows: PostRow[]; loading: boolean } {
  const { scheduledPosts, loading, postsLoading } = useWorkspace()
  const { socialAccounts } = useSocialAccounts()
  const rows = React.useMemo(
    () =>
      accountPosts(scheduledPosts, workspaceId, accountId, only).map((post) => {
        const platformAccounts = getPostPlatformAccounts(post, socialAccounts)
        return {
          post,
          platform: platformAccounts[0]?.platform ?? post.platform ?? '',
          account: platformAccounts[0]?.account ?? null,
          platformStatus: getPostOverallStatus(post),
          platformAccounts,
        }
      }),
    [scheduledPosts, workspaceId, accountId, socialAccounts, only],
  )
  return { rows, loading: loading || postsLoading || only === null }
}

/**
 * One account's posts: the Posts page's table, already narrowed to the
 * account, sectioned and paged the same way. Bulk actions and deleting stay
 * on Posts. `readOnly` (the account page) drops the row menu: the rows only
 * open and preview.
 *
 * Without `published` (the account page) it lists every status. Analytics
 * passes `published`, the posts published in its window, and lists only
 * those: they all have a publish date, so they fall under the published
 * sections, newest first, and drafts and scheduled posts stay on Posts.
 */
export function AccountPosts({
  workspaceId,
  accountId,
  readOnly = false,
  published,
}: {
  workspaceId: string
  accountId: string
  readOnly?: boolean
  /** Null while that list loads. */
  published?: ReadonlySet<string> | null
}) {
  const router = useRouter()
  const t = useTranslations('posts')
  const tList = useTranslations('posts.list')
  const { refreshPosts } = useWorkspace()
  const { rows, loading } = useAccountPostRows(workspaceId, accountId, published)
  const onlyPublished = published !== undefined
  const [now] = React.useState(() => new Date())
  const [limit, setLimit] = React.useState(PAGE)
  const [sort, setSort] = React.useState<PostSort | null>(null)
  const [previewRow, setPreviewRow] = React.useState<PostRow | null>(null)

  const sections = React.useMemo(() => sortPostSections(buildSections(rows, now), sort), [rows, now, sort])
  const page = React.useMemo(() => limitSections(sections, limit), [sections, limit])
  // On Analytics (`published` given) a post's breadcrumb returns to Analytics,
  // on this account (`?from=`).
  const origin: PostOrigin = onlyPublished ? { page: 'analytics', accountId } : POSTS_ORIGIN
  const compose = (postId: string, extra = '') =>
    router.push(withPostOrigin(`/workspace/${workspaceId}/compose?postId=${postId}${extra}`, origin))

  return (
    <div className="flex flex-col">
      <PostsTable
        sections={page.sections}
        now={now}
        loading={loading}
        hideActions={readOnly}
        onRowClick={(post) => router.push(withPostOrigin(`/workspace/${workspaceId}/posts/${post.id}`, origin))}
        onPreviewClick={setPreviewRow}
        onEditPost={(post) => compose(post.id)}
        onAddMedia={(post) => compose(post.id, '&focus=media')}
        onReusePost={(post) => compose(post.id, '&reuse=true')}
        onRefresh={refreshPosts}
        sort={sort}
        onSortChange={(next) => {
          setSort(next)
          setLimit(PAGE)
        }}
        empty={
          // The table gets no filter of its own here, so an empty table means
          // the account has no posts, or none published in the window.
          <div className="flex flex-col items-center gap-3 rounded-[6px] border border-rule bg-white py-14 text-center font-sans text-[13px] text-ink-muted">
            {onlyPublished ? (
              <>
                <span>{t('accountNonePublished')}</span>
                <Link href={`/workspace/${workspaceId}/posts`} className={flatButtonClass('neutral', 'sm')}>
                  <List className="h-3.5 w-3.5" aria-hidden />
                  {t('accountNonePublishedAction')}
                </Link>
              </>
            ) : (
              <>
                <span>{t('accountEmpty')}</span>
                <Link href={`/workspace/${workspaceId}/compose`} className={flatButtonClass('neutral', 'sm')}>
                  <PenLine className="h-3.5 w-3.5" aria-hidden />
                  {t('accountEmptyAction')}
                </Link>
              </>
            )}
          </div>
        }
      />
      {!loading && page.total > 0 && (
        <div className="flex items-center justify-between gap-4 pt-3">
          <span className="font-sans text-[12.5px] text-ink-muted">
            {tList('showing', { shown: page.shown, total: page.total })}
          </span>
          {page.shown < page.total && (
            <button
              type="button"
              onClick={() => setLimit((n) => n + PAGE)}
              className="font-sans text-[13px] font-semibold text-ink transition-colors hover:text-flame"
            >
              {tList('loadMore')}
            </button>
          )}
        </div>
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
    </div>
  )
}
