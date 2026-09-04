'use client'

import React from 'react'
import Image from 'next/image'
import { useTranslations } from 'next-intl'
import { ThumbsUp, MessageSquare, Repeat2, Send } from 'lucide-react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { raisedCardClass } from '@/components/ui/raised-button'
import { mediaDisplayUrl, resolveMediaKind, seekToPosterFrame } from '@/lib/media/media-display'
import { useWorkspace } from '@/contexts/workspace-context'
import { tagPostText } from '@/lib/social-utm'
import type { Platform } from '@/lib/platforms/common/text-validations'
import type { ScheduledPost, SocialAccount } from '@/types/database'

/**
 * The post, as a card.
 *
 * The rail used to render the full platform simulations — a handset bezel, a
 * fake status bar, a search header, a mocked feed of other people's posts and a
 * bottom nav — inside 448px. Almost none of that is the post being written, and
 * the canvas design shows the card alone.
 *
 * Those simulations are untouched and still used where the chrome earns its
 * space: the posts page opens them in a phone frame, at a size that fits one.
 * This is deliberately platform-agnostic — the platform is already named in the
 * rail header directly above it, so repeating its furniture here would be
 * saying the same thing twice at the cost of the text.
 */
export function ComposePreviewCard({
  post,
  account,
}: {
  post: ScheduledPost
  account: SocialAccount
}) {
  const t = useTranslations('compose.sidebar')
  const { currentWorkspace } = useWorkspace()
  const draftText = post.content?.text?.trim() ?? ''

  // Show what will actually be published, not what was typed.
  //
  // `tagOutboundLinks` rewrites own-domain links at publish time, in the
  // publish route. The stored draft is deliberately left alone, which is right
  // — but it meant the preview and the published post disagreed, on a feature
  // whose whole risk is that it silently edits your words. Running the same
  // function the publisher runs is the only way this stays honest as the rules
  // change.
  //
  // `tagPostText`, not `tagOwnLinks`: it carries the fail-open too, so a post
  // that is too long to tag previews untagged exactly as it will ship.
  const text =
    currentWorkspace?.settings?.tagOutboundLinks && currentWorkspace.website
      ? tagPostText(draftText, {
          platform: account.platform as Platform,
          website: currentWorkspace.website,
          campaignId: post.campaignId,
        })
      : draftText
  const media = post.content?.mediaUrls ?? []
  const name = account.accountName || account.accountHandle || ''
  // LinkedIn personal accounts store the same string in both fields, so the
  // subtitle was repeating the line directly above it: "Iker Gonzalez" over
  // "Iker Gonzalez · now".
  const handle = account.accountHandle && account.accountHandle !== name ? account.accountHandle : null

  const actions = [
    { key: 'like', Icon: ThumbsUp },
    { key: 'comment', Icon: MessageSquare },
    { key: 'repost', Icon: Repeat2 },
    { key: 'send', Icon: Send },
  ] as const

  return (
    <div className={raisedCardClass('flex flex-col gap-3 rounded-[4px] bg-paper p-[18px]')}>
      <div className="flex items-center gap-2.5">
        <Avatar className="w-9 h-9 shrink-0">
          <AvatarImage src={account.profileImageUrl} alt="" />
          <AvatarFallback className="bg-[#D8D3C9] text-ink text-[12px] font-semibold">
            {name.charAt(0).toUpperCase()}
          </AvatarFallback>
        </Avatar>
        <div className="flex flex-col gap-0.5 min-w-0">
          <span className="font-sans text-[13px] font-semibold text-ink truncate">{name}</span>
          <span className="font-sans text-[11px] text-ink-muted truncate">
            {[handle, t('previewNow')].filter(Boolean).join(' · ')}
          </span>
        </div>
      </div>

      {/* whitespace-pre-wrap, because the blank line between paragraphs is
          something the author typed and will see on the platform. */}
      <p className="font-sans text-[13px] leading-[21px] text-ink whitespace-pre-wrap break-words">
        {text || t('previewEmpty')}
      </p>

      {media.length > 0 && (
        <div className={`grid gap-1.5 ${media.length === 1 ? 'grid-cols-1' : 'grid-cols-2'}`}>
          {media.slice(0, 4).map((url) => {
            const src = mediaDisplayUrl(url)
            if (!src) return null
            // A video through next/image is a broken-image glyph — which is
            // what this card showed for every video draft. Same element and
            // source the media library's thumbnail uses.
            const isVideo = resolveMediaKind({ url }) === 'video'
            return (
              <div key={url} className="relative aspect-video rounded-[3px] overflow-hidden bg-band">
                {isVideo ? (
                  <video
                    src={src}
                    className="absolute inset-0 w-full h-full object-cover"
                    preload="metadata"
                    muted
                    playsInline
                    onLoadedMetadata={seekToPosterFrame}
                  />
                ) : (
                  <Image src={src} alt="" fill className="object-cover" unoptimized />
                )}
              </div>
            )
          })}
        </div>
      )}

      <div className="h-px bg-rule" />

      {/* Left-aligned with real gaps, not `justify-between`. Spreading four
          labelled icons across the card's width left no space between one
          label and the next icon, so the row read as "LikeComment RepostSend".
          It wraps rather than crushes when the rail is narrow. */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        {actions.map(({ key, Icon }) => (
          <span key={key} className="flex items-center gap-1.5">
            <Icon className="w-3.5 h-3.5 shrink-0 text-[#8C857D]" />
            <span className="font-sans text-[11px] text-ink-muted">{t(`previewActions.${key}`)}</span>
          </span>
        ))}
      </div>
    </div>
  )
}
