'use client'

import React from 'react'
import { useTranslations } from 'next-intl'
import { Heart, MessageCircle, Eye, Repeat2, Sparkles, ExternalLink } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context'
import { useConnectedClientsPolling } from '@/components/onboarding/install-panel'
import { AccountAvatar, accountDisplayName } from '@/components/workspace/account-avatar'
import { PLATFORM_BRAND } from '@/components/socials/platform-brand'
import { homeCard, homeCardHead, homeCardTitle } from '@/components/home/card'
import { trackEvent } from '@/lib/analytics'
import { EVENTS } from '@/lib/events'
import {
  draftPromptUrl,
  pickDraftTarget,
  promptExcerpt,
  type RankedRecentPost,
} from '@/lib/home/recent-posts'
import type { SocialAccount } from '@/types/database'

/**
 * "Your recent posts" on Home: the best of what the connected accounts already
 * published, each with "Draft one like this". Renders nothing until there is
 * something to show, so an account with no posts leaves Home as it was.
 */
export function RecentPostsPanel({
  workspaceId,
  accounts,
  base,
  locale,
}: {
  workspaceId: string
  accounts: SocialAccount[]
  base: string
  locale: string
}) {
  const t = useTranslations('home.recentPosts')
  const { user } = useAuth()
  const [posts, setPosts] = React.useState<RankedRecentPost[] | null>(null)
  const clients = useConnectedClientsPolling('authenticated', accounts.length > 0)
  const target = pickDraftTarget(clients)
  const accountKey = accounts.map(a => a.id).sort().join(',')

  React.useEffect(() => {
    if (!user || !accountKey) return
    let cancelled = false
    ;(async () => {
      try {
        const token = await user.getIdToken()
        const res = await fetch(`/api/workspace/${workspaceId}/recent-posts`, {
          headers: { Authorization: `Bearer ${token}` },
        })
        if (!res.ok) throw new Error(`recent-posts ${res.status}`)
        const body = (await res.json()) as { posts?: RankedRecentPost[] }
        if (!cancelled) setPosts(body.posts ?? [])
      } catch {
        // error-reporting: log-only — the route reports its own failures, and
        // what is left is the network leg. Either way the section stays hidden.
        if (!cancelled) setPosts([])
      }
    })()
    return () => {
      cancelled = true
    }
  }, [user, workspaceId, accountKey])

  if (!posts?.length) return null

  const byId = new Map(accounts.map(a => [a.id, a]))

  return (
    <section aria-labelledby="recent-posts-title" className={homeCard}>
      <div className={homeCardHead}>
        <h2 id="recent-posts-title" className={homeCardTitle}>
          {t('title')}
        </h2>
        <span className="font-sans text-[12px] text-ink-soft">{t('subtitle')}</span>
      </div>
      <ul className="grid md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-rule">
        {posts.map((post, i) => {
          const account = byId.get(post.accountId)
          const platformName = PLATFORM_BRAND[post.platform as keyof typeof PLATFORM_BRAND]?.name ?? post.platform
          const name = account ? accountDisplayName(account) : post.accountName
          const prompt = t('prompt', { platform: platformName, account: name, excerpt: promptExcerpt(post.text) })
          const url = draftPromptUrl(target, prompt)
          const onDraft = () =>
            trackEvent(EVENTS.RECENT_POST_DRAFT_CLICKED, { platform: post.platform, target, rank: i + 1 })
          const actionClass =
            'mt-auto inline-flex items-center gap-1.5 self-start font-sans text-[12px] font-semibold text-ink hover:text-flame'
          return (
            <li key={`${post.accountId}-${post.platformPostId}`} className="flex flex-col gap-3 px-[18px] py-4 min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                {account && <AccountAvatar account={account} size={20} />}
                <span className="font-sans text-[12px] font-semibold text-ink truncate">{name}</span>
                <span className="font-sans text-[11px] text-ink-muted shrink-0">
                  {new Date(post.publishedAt).toLocaleDateString(locale, { month: 'short', day: 'numeric' })}
                </span>
                {post.permalink && (
                  <a
                    href={post.permalink}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={t('open')}
                    className="ml-auto text-ink-muted hover:text-ink shrink-0"
                  >
                    <ExternalLink className="w-[12px] h-[12px]" aria-hidden />
                  </a>
                )}
              </div>
              <p className="font-sans text-[13px] leading-[1.5] text-ink line-clamp-4 break-words">{post.text}</p>
              <Metrics post={post} locale={locale} />
              {url ? (
                <a href={url} target="_blank" rel="noopener noreferrer" onClick={onDraft} className={actionClass}>
                  <Sparkles className="w-[13px] h-[13px] text-flame" aria-hidden />
                  {t('draftLikeThis')}
                </a>
              ) : (
                <Link href={`${base}/compose` as never} onClick={onDraft} className={actionClass}>
                  <Sparkles className="w-[13px] h-[13px] text-flame" aria-hidden />
                  {t('draftLikeThis')}
                </Link>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function Metrics({ post, locale }: { post: RankedRecentPost; locale: string }) {
  const fmt = new Intl.NumberFormat(locale, { notation: 'compact' })
  const items: Array<[typeof Heart, number | undefined]> = [
    [Heart, post.likes],
    [MessageCircle, post.comments],
    [Repeat2, post.shares],
    [Eye, post.views],
  ]
  const shown = items.filter(([, n]) => typeof n === 'number' && n > 0)
  if (!shown.length) return null
  return (
    <div className="flex items-center gap-3 font-mono text-[11px] text-ink-soft">
      {shown.map(([Icon, n], i) => (
        <span key={i} className="inline-flex items-center gap-1">
          <Icon className="w-[12px] h-[12px]" aria-hidden />
          {fmt.format(n as number)}
        </span>
      ))}
    </div>
  )
}
