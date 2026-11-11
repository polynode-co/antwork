'use client'

import React from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Lightbulb, Search } from 'lucide-react'
import { useWorkspace } from '@/contexts/workspace-context'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { PageHeader, PageShell } from '@/components/ui/app-page'
import { RaisedButton } from '@/components/ui/raised-button'
import { BacklogView, useIdeas } from '@/components/posts/backlog/backlog-view'
import type { PublicIdea } from '@/lib/ideas/ideas'

/**
 * Ideas, its own sidebar item (#2711): notes for a post with no account yet.
 * An idea is not a post until "Turn into post" makes one draft per chosen
 * account, and those drafts then live on Posts under Drafts. The list is the
 * same `BacklogView` the Posts page uses, pinned to ideas.
 */
export default function IdeasPage() {
  const { workspaceId } = useParams<{ workspaceId: string }>()
  const router = useRouter()
  const t = useTranslations('posts.ideasPage')
  const tb = useTranslations('posts.backlog')
  const { currentWorkspace, refreshPosts } = useWorkspace()
  const { socialAccounts } = useSocialAccounts()
  const { ideas, loaded, reload } = useIdeas(workspaceId)
  const [ideaDialog, setIdeaDialog] = React.useState<null | 'new' | PublicIdea>(null)
  const [query, setQuery] = React.useState('')

  if (!currentWorkspace) return <BrandedLoading variant="inline" />

  return (
    <PageShell bleed>
      <div className="shrink-0 px-4 sm:px-6 md:px-10 pt-6 md:pt-8">
        <PageHeader
          look="landing"
          eyebrow={ideas.length > 0 ? t('eyebrowCount', { count: ideas.length }) : t('title')}
          title={t('title')}
          description={t('lede')}
          actions={
            <RaisedButton
              variant="primary"
              onClick={() => setIdeaDialog('new')}
              className="flex items-center gap-2 px-4 py-2.5 font-sans text-[13px] font-semibold"
            >
              <Lightbulb className="w-3.5 h-3.5" />
              {tb('newIdea')}
            </RaisedButton>
          }
        />
      </div>

      {ideas.length > 0 && (
        <div className="shrink-0 flex flex-wrap items-center gap-3 px-4 sm:px-6 md:px-10 pt-5 pb-4">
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
        </div>
      )}

      <div className={ideas.length > 0 ? 'flex-1 min-h-0 overflow-auto px-4 sm:px-6 md:px-10 pb-8' : 'flex-1 min-h-0 overflow-auto px-4 sm:px-6 md:px-10 pt-6 pb-8'}>
        {!loaded ? (
          <BrandedLoading variant="inline" />
        ) : (
          <BacklogView
            only="ideas"
            workspaceId={workspaceId}
            drafts={[]}
            ideas={ideas}
            reloadIdeas={reload}
            query={query}
            accountFiltered={false}
            socialAccounts={socialAccounts}
            onEditPost={(post) => router.push(`/workspace/${workspaceId}/compose?postId=${post.id}`)}
            onDeletePost={() => {}}
            onRefreshPosts={refreshPosts}
            ideaDialog={ideaDialog}
            setIdeaDialog={setIdeaDialog}
          />
        )}
      </div>
    </PageShell>
  )
}
