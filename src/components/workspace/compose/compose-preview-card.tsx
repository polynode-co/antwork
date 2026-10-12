'use client'

import React from 'react'
import Image from 'next/image'
import { useTranslations } from 'next-intl'
import { ThumbsUp, MessageSquare, MessageCircle, Repeat2, Send, Play, Heart, Share2, Bookmark } from 'lucide-react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { raisedCardClass } from '@/components/ui/raised-button'
import { mediaDisplayUrl, resolveMediaKind, seekToPosterFrame } from '@/lib/media/media-display'
import { useWorkspace } from '@/contexts/workspace-context'
import { tagPostText } from '@/lib/social-utm'
import type { Platform } from '@/lib/platforms/common/text-validations'
import type { ScheduledPost, SocialAccount } from '@/types/database'
import { displayHandle } from '@/lib/platforms/display-handle'

/**
 * A video in the preview, playable.
 *
 * The still is a poster frame, not a picture of a video: without something to
 * press, the only way to tell a paused video from a broken image was to notice
 * it never moved. Clicking starts it from the top with sound and hands over the
 * native controls, so the author can check the cut they are about to publish
 * without leaving the composer.
 */
function PreviewVideo({ src }: { src: string }) {
  const t = useTranslations('compose.sidebar')
  const videoRef = React.useRef<HTMLVideoElement>(null)
  const [started, setStarted] = React.useState(false)

  const start = () => {
    const video = videoRef.current
    if (!video) return
    // The poster frame sits seconds in. Nobody pressing play means "resume from
    // the thumbnail".
    video.currentTime = 0
    video.muted = false
    setStarted(true)
    // error-reporting: log-only — a refused play leaves the native controls
    // on screen, which is the recovery
    video.play().catch(() => {})
  }

  return (
    <>
      <video
        ref={videoRef}
        src={src}
        // Cropped like the platform crops it while it is a thumbnail; whole
        // frame once it is playing, since that is the cut being reviewed.
        className={`absolute inset-0 w-full h-full ${started ? 'object-contain bg-black' : 'object-cover'}`}
        preload="metadata"
        muted={!started}
        playsInline
        // Handed over on the first press and kept: pausing with the native
        // control should let the author resume, not throw them back to the
        // poster frame and the start of the video.
        controls={started}
        onLoadedMetadata={seekToPosterFrame}
      />
      {!started && (
        <button
          type="button"
          onClick={start}
          aria-label={t('previewPlayVideo')}
          className="absolute inset-0 flex items-center justify-center bg-black/5 transition-colors hover:bg-black/15"
        >
          <span className="rounded-full bg-black/45 p-2.5">
            <Play className="h-5 w-5 text-white fill-white" />
          </span>
        </button>
      )}
    </>
  )
}

type PreviewAction = { key: 'like' | 'comment' | 'reply' | 'repost' | 'send' | 'share' | 'save'; Icon: typeof Heart }

/**
 * The action row under the card, per platform. The card is otherwise
 * platform-agnostic, but one row for all of them put LinkedIn's
 * Like / Comment / Repost / Send under an Instagram post.
 */
const PREVIEW_ACTIONS: Record<string, readonly PreviewAction[]> = {
  linkedin: [
    { key: 'like', Icon: ThumbsUp },
    { key: 'comment', Icon: MessageSquare },
    { key: 'repost', Icon: Repeat2 },
    { key: 'send', Icon: Send },
  ],
  instagram: [
    { key: 'like', Icon: Heart },
    { key: 'comment', Icon: MessageCircle },
    { key: 'share', Icon: Send },
    { key: 'save', Icon: Bookmark },
  ],
  facebook: [
    { key: 'like', Icon: ThumbsUp },
    { key: 'comment', Icon: MessageSquare },
    { key: 'share', Icon: Share2 },
  ],
  x: [
    { key: 'reply', Icon: MessageCircle },
    { key: 'repost', Icon: Repeat2 },
    { key: 'like', Icon: Heart },
    { key: 'save', Icon: Bookmark },
  ],
  threads: [
    { key: 'like', Icon: Heart },
    { key: 'reply', Icon: MessageCircle },
    { key: 'repost', Icon: Repeat2 },
    { key: 'share', Icon: Send },
  ],
  youtube: [
    { key: 'like', Icon: ThumbsUp },
    { key: 'comment', Icon: MessageSquare },
    { key: 'share', Icon: Share2 },
  ],
  tiktok: [
    { key: 'like', Icon: Heart },
    { key: 'comment', Icon: MessageCircle },
    { key: 'save', Icon: Bookmark },
    { key: 'share', Icon: Share2 },
  ],
  pinterest: [
    { key: 'save', Icon: Bookmark },
    { key: 'comment', Icon: MessageCircle },
    { key: 'share', Icon: Share2 },
  ],
}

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
  threadParts,
}: {
  post: ScheduledPost
  account: SocialAccount
  /** X / Threads: the parts after the first, shown as replies under it. */
  threadParts?: string[]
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
  const shownHandle = displayHandle(account)
  const handle = shownHandle && shownHandle !== name ? shownHandle : null

  const actions = PREVIEW_ACTIONS[account.platform] ?? PREVIEW_ACTIONS.linkedin
  // Blank parts are dropped on save, so they are not previewed either.
  const replies = (threadParts ?? []).map(p => p.trim()).filter(Boolean)
  const tagForPreview = (value: string) =>
    currentWorkspace?.settings?.tagOutboundLinks && currentWorkspace.website
      ? tagPostText(value, {
          platform: account.platform as Platform,
          website: currentWorkspace.website,
          campaignId: post.campaignId,
        })
      : value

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
                  <PreviewVideo src={src} />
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

      {/* The rest of the thread, each part a reply to the one above it, with
          the rail on the left that both platforms draw between them. */}
      {replies.length > 0 && (
        <div className="flex flex-col gap-3 pt-1">
          {replies.map((reply, index) => (
            <div key={index} className="flex gap-2.5">
              <div className="flex flex-col items-center w-9 shrink-0">
                <div className="w-px flex-1 bg-rule" />
              </div>
              <div className="flex flex-col gap-1 min-w-0 flex-1">
                <span className="font-sans text-[11px] text-ink-muted">
                  {t('previewThreadPart', { number: index + 2, total: replies.length + 1 })}
                </span>
                <p className="font-sans text-[13px] leading-[21px] text-ink whitespace-pre-wrap break-words">
                  {tagForPreview(reply)}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
