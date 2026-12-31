'use client'

import React from 'react'
import Image from 'next/image'
import { useTranslations } from 'next-intl'
import {
  Bookmark,
  ChartNoAxesColumn,
  ChevronDown,
  Ellipsis,
  Forward,
  Globe,
  Heart,
  MessageCircle,
  MessageCircleMore,
  MessageSquare,
  Music2,
  Play,
  Plus,
  Repeat2,
  Send,
  Star,
  ThumbsDown,
  ThumbsUp,
  Upload,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { mediaDisplayUrl, resolveMediaKind, seekToPosterFrame } from '@/lib/media/media-display'
import { useWorkspace } from '@/contexts/workspace-context'
import { tagPostText } from '@/lib/social-utm'
import { DERIVED_TITLE_LIMITS } from '@/lib/platforms/common/text-validations'
import { slackDefaultChannel } from '@/lib/platforms/slack/channels'
import type { Platform } from '@/lib/platforms/common/text-validations'
import type { YouTubePostConfig } from '@/lib/platforms/youtube/config'
import { isYouTubeShortShape } from '@/lib/platforms/youtube/shorts-shape'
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
/** What a preview video reports once its metadata loads. */
type VideoMeta = { width: number; height: number; duration: number }

function PreviewVideo({ src, showPlay = true, onMeta }: { src: string; showPlay?: boolean; onMeta?: (meta: VideoMeta) => void }) {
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
        onLoadedMetadata={(event) => {
          seekToPosterFrame(event)
          const video = event.currentTarget
          onMeta?.({ width: video.videoWidth, height: video.videoHeight, duration: video.duration })
        }}
      />
      {!started && (
        <button
          type="button"
          onClick={start}
          aria-label={t('previewPlayVideo')}
          className="absolute inset-0 flex items-center justify-center bg-black/5 transition-colors hover:bg-black/15"
        >
          {showPlay && (
            <span className="rounded-full bg-black/45 p-2.5">
              <Play className="h-5 w-5 text-white fill-white" />
            </span>
          )}
        </button>
      )}
    </>
  )
}

/**
 * Opens the composer's media viewer on an image in the preview.
 *
 * Context rather than a prop, because every platform card places its own
 * images. The list is the card's own media, so the viewer steps through the
 * same items the card shows.
 */
const OpenPreviewMediaContext = React.createContext<((url: string) => void) | null>(null)

/** One media item, cropped into a box the caller has already shaped. */
function PreviewMedia({
  url,
  className,
  showPlay,
  onMeta,
}: {
  url: string
  className?: string
  showPlay?: boolean
  onMeta?: (meta: VideoMeta) => void
}) {
  const t = useTranslations('compose.sidebar')
  const openMedia = React.useContext(OpenPreviewMediaContext)
  const src = mediaDisplayUrl(url)
  if (!src) return null
  // A video through next/image is a broken-image glyph. Same element and
  // source the media library's thumbnail uses.
  const isVideo = resolveMediaKind({ url }) === 'video'
  const image = <Image src={src} alt="" fill className="object-cover" unoptimized />
  return (
    <div className={cn('relative overflow-hidden bg-[#EFEFEF]', className)}>
      {isVideo ? (
        // A video keeps its own play button: a click plays it in place.
        <PreviewVideo src={src} showPlay={showPlay} onMeta={onMeta} />
      ) : openMedia ? (
        <button
          type="button"
          onClick={() => openMedia(url)}
          aria-label={t('previewOpenImage')}
          className="absolute inset-0 cursor-zoom-in"
        >
          {image}
        </button>
      ) : (
        image
      )}
    </div>
  )
}

/**
 * Roughly where each feed cuts the text and asks for a tap.
 *
 * The platforms cut by lines on the reader's screen, not by a published
 * character count, so these are approximations of a phone feed. They exist so
 * the author can see whether the hook lands before the cut; X, Threads,
 * Bluesky, Mastodon and Discord show the whole post and have none.
 */
const FOLD_AT: Partial<Record<string, number>> = {
  instagram: 125,
  linkedin: 210,
  facebook: 250,
  tiktok: 70,
  youtube: 110,
  pinterest: 120,
}

/**
 * The text as the feed shows it: cut at the fold with the platform's own
 * "more", which expands it here as it does there.
 */
function Folded({
  text,
  at,
  more,
  lead,
  className,
  moreClassName,
}: {
  text: string
  at: number | undefined
  more: string
  lead?: React.ReactNode
  className?: string
  moreClassName?: string
}) {
  const [open, setOpen] = React.useState(false)
  const cut = !open && at !== undefined && text.length > at
  return (
    // whitespace-pre-wrap, because the blank line between paragraphs is
    // something the author typed and will see on the platform.
    <p className={cn('whitespace-pre-wrap break-words', className)}>
      {lead}
      {cut ? `${text.slice(0, at).trimEnd()}… ` : text}
      {cut && (
        <button type="button" onClick={() => setOpen(true)} className={moreClassName}>
          {more}
        </button>
      )}
    </p>
  )
}

function PreviewAvatar({ account, size, className }: { account: SocialAccount; size: number; className?: string }) {
  const name = account.accountName || account.accountHandle || ''
  return (
    <span
      className={cn('relative shrink-0 overflow-hidden rounded-full bg-[#D8D3C9] flex items-center justify-center', className)}
      style={{ width: size, height: size }}
    >
      {account.profileImageUrl ? (
        <Image src={account.profileImageUrl} alt="" fill className="object-cover" unoptimized />
      ) : (
        <span className="font-sans font-semibold text-ink" style={{ fontSize: Math.round(size * 0.38) }}>
          {name.charAt(0).toUpperCase()}
        </span>
      )}
    </span>
  )
}

/**
 * The Pinterest board's name, from the boards Options already fetched.
 *
 * ComposeActions caches each account's boards in localStorage when it loads
 * them for the board picker; reading that cache here avoids a second fetch
 * for a label. Read after mount, since the server render has no storage.
 */
function usePinterestBoardName(workspaceId: string | undefined, accountId: string, boardId: string | undefined) {
  const [name, setName] = React.useState<string | null>(null)
  React.useEffect(() => {
    if (!workspaceId || !boardId) {
      setName(null)
      return
    }
    try {
      const stored = JSON.parse(localStorage.getItem(`pinterest-boards-${workspaceId}`) || '{}') as Record<
        string,
        Array<{ id: string; name: string }>
      >
      setName(stored[accountId]?.find((b) => b.id === boardId)?.name ?? null)
    } catch {
      // error-reporting: log-only — an unreadable board cache only drops the
      // board's name from the preview
      setName(null)
    }
  }, [workspaceId, accountId, boardId])
  return name
}

type CardProps = {
  account: SocialAccount
  name: string
  handle: string | null
  text: string
  media: string[]
  t: ReturnType<typeof useTranslations<'compose.sidebar'>>
}

const EmptyText = ({ t, className }: { t: CardProps['t']; className?: string }) => (
  <p className={cn('italic text-[#8C857D]', className)}>{t('previewEmpty')}</p>
)

function InstagramCard({ account, name, handle, text, media, t }: CardProps) {
  const user = handle || name
  return (
    <div className="bg-white text-[#0F1419]">
      <div className="flex items-center gap-2.5 px-3 py-2.5">
        <span className="rounded-full p-[2px] bg-[linear-gradient(45deg,#FEDA75,#FA7E1E,#D62976,#962FBF)]">
          <span className="block rounded-full bg-white p-[2px]">
            <PreviewAvatar account={account} size={28} />
          </span>
        </span>
        <span className="flex-1 min-w-0 truncate font-sans text-[13px] font-semibold">{user}</span>
        <Ellipsis className="w-5 h-5" aria-hidden />
      </div>
      {media.length > 0 && (
        <div className="relative">
          <PreviewMedia url={media[0]} className="aspect-[4/5]" />
          {media.length > 1 && (
            <span className="pointer-events-none absolute top-2.5 right-2.5 rounded-full bg-black/60 px-2 py-0.5 font-sans text-[11px] font-semibold text-white">
              1/{media.length}
            </span>
          )}
        </div>
      )}
      <div className="flex items-center gap-3.5 px-3 pt-2.5 pb-1.5">
        <Heart className="w-6 h-6" aria-hidden />
        <MessageCircle className="w-6 h-6 -scale-x-100" aria-hidden />
        <Send className="w-6 h-6" aria-hidden />
        {media.length > 1 && (
          <span className="flex flex-1 justify-center gap-1" aria-hidden>
            {media.slice(0, 5).map((m, i) => (
              <span key={m} className={cn('w-1.5 h-1.5 rounded-full', i === 0 ? 'bg-[#0095F6]' : 'bg-[#C7C7C7]')} />
            ))}
          </span>
        )}
        <Bookmark className="w-6 h-6 ml-auto" aria-hidden />
      </div>
      <p className="px-3 font-sans text-[12.5px] font-semibold">{t('previewFirstLike')}</p>
      <div className="px-3 pt-1 font-sans text-[12.5px] leading-[18px]">
        {text ? (
          <Folded
            text={text}
            at={FOLD_AT.instagram}
            more={t('previewMore')}
            lead={<span className="font-semibold">{user} </span>}
            moreClassName="text-[#737373]"
          />
        ) : (
          <EmptyText t={t} />
        )}
      </div>
      <p className="px-3 pt-1 pb-3.5 font-sans text-[11px] text-[#737373]">{t('previewJustNow')}</p>
    </div>
  )
}

function LinkedInCard({ account, name, handle, text, media, t }: CardProps) {
  return (
    <div className="bg-white text-[#191919]">
      <div className="flex items-start gap-2 px-3 pt-3 pb-2">
        <PreviewAvatar account={account} size={44} />
        <div className="flex flex-col flex-1 min-w-0 gap-px">
          <span className="truncate font-sans text-[13px] font-semibold">{name}</span>
          {handle && <span className="truncate font-sans text-[11px] text-[#666666]">{handle}</span>}
          <span className="flex items-center gap-1 font-sans text-[11px] text-[#666666]">
            {t('previewNow')} · <Globe className="w-[11px] h-[11px]" aria-hidden />
          </span>
        </div>
        <Ellipsis className="w-5 h-5 text-[#666666]" aria-hidden />
      </div>
      <div className="px-3 pb-2.5 font-sans text-[12.5px] leading-[18px]">
        {text ? (
          <Folded text={text} at={FOLD_AT.linkedin} more={t('previewSeeMoreEllipsis')} moreClassName="text-[#666666]" />
        ) : (
          <EmptyText t={t} />
        )}
      </div>
      {media.length > 0 && <MediaGrid media={media} single="aspect-[1.91/1]" />}
      <p className="px-3 py-2 font-sans text-[11px] text-[#666666] border-b border-[#E8E8E8]">
        {t('previewFirstReact')}
      </p>
      <ActionRow
        color="text-[#666666]"
        items={[
          [ThumbsUp, t('previewActions.like')],
          [MessageSquare, t('previewActions.comment')],
          [Repeat2, t('previewActions.repost')],
          [Send, t('previewActions.send')],
        ]}
      />
    </div>
  )
}

function FacebookCard({ account, name, text, media, t }: CardProps) {
  return (
    <div className="bg-white text-[#050505]">
      <div className="flex items-center gap-2 px-3 pt-3 pb-2">
        <PreviewAvatar account={account} size={40} />
        <div className="flex flex-col flex-1 min-w-0 gap-0.5">
          <span className="truncate font-sans text-[13.5px] font-semibold">{name}</span>
          <span className="flex items-center gap-1 font-sans text-[11.5px] text-[#65676B]">
            {t('previewJustNow')} · <Globe className="w-[11px] h-[11px]" aria-hidden />
          </span>
        </div>
        <Ellipsis className="w-5 h-5 text-[#65676B]" aria-hidden />
      </div>
      <div className="px-3 pb-2.5 font-sans text-[13.5px] leading-[19px]">
        {text ? (
          <Folded text={text} at={FOLD_AT.facebook} more={t('previewSeeMore')} moreClassName="font-semibold text-[#65676B]" />
        ) : (
          <EmptyText t={t} />
        )}
      </div>
      {media.length > 0 && <MediaGrid media={media} single="aspect-square" />}
      <div className="border-t border-[#E4E6EB] mx-3" />
      <ActionRow
        spread
        color="text-[#65676B]"
        items={[
          [ThumbsUp, t('previewActions.like')],
          [MessageCircle, t('previewActions.comment')],
          [Forward, t('previewActions.share')],
        ]}
      />
    </div>
  )
}

function XCard({ account, name, handle, text, media, t }: CardProps) {
  return (
    <div className="flex gap-2.5 bg-white px-3.5 pt-3 pb-1.5 text-[#0F1419]">
      <PreviewAvatar account={account} size={40} />
      <div className="flex flex-col flex-1 min-w-0 gap-1.5">
        <div className="flex items-center gap-1 min-w-0 font-sans text-[13.5px]">
          <span className="truncate font-bold">{name}</span>
          <span className="truncate text-[#536471]">
            {[handle ? `@${handle.replace(/^@/, '')}` : null, t('previewNow')].filter(Boolean).join(' · ')}
          </span>
          <Ellipsis className="w-4 h-4 ml-auto shrink-0 text-[#536471]" aria-hidden />
        </div>
        {text ? (
          <p className="whitespace-pre-wrap break-words font-sans text-[13.5px] leading-[19px]">{text}</p>
        ) : (
          <EmptyText t={t} className="font-sans text-[13.5px]" />
        )}
        {media.length > 0 && (
          <div className="rounded-[14px] border border-[#CFD9DE] overflow-hidden">
            <MediaGrid media={media} single="aspect-video" gap="gap-0.5" />
          </div>
        )}
        <div className="flex items-center justify-between py-1.5 text-[#536471]" aria-hidden>
          {[MessageCircle, Repeat2, Heart, ChartNoAxesColumn, Bookmark, Upload].map((Icon, i) => (
            <Icon key={i} className="w-4 h-4" />
          ))}
        </div>
      </div>
    </div>
  )
}

function ThreadsCard({ account, name, handle, text, media, t }: CardProps) {
  return (
    <div className="flex gap-2.5 bg-white px-3.5 pt-3.5 pb-2.5 text-black">
      <PreviewAvatar account={account} size={36} />
      <div className="flex flex-col flex-1 min-w-0 gap-1">
        <div className="flex items-center gap-1.5 font-sans text-[13.5px]">
          <span className="truncate font-semibold">{handle || name}</span>
          <span className="text-[#999999]">{t('previewNow')}</span>
          <Ellipsis className="w-4 h-4 ml-auto shrink-0" aria-hidden />
        </div>
        {text ? (
          <p className="whitespace-pre-wrap break-words font-sans text-[13.5px] leading-[19px]">{text}</p>
        ) : (
          <EmptyText t={t} className="font-sans text-[13.5px]" />
        )}
        {media.length > 0 && (
          <div className="flex gap-1.5 pt-1.5 overflow-hidden">
            {media.slice(0, 2).map((url) => (
              <PreviewMedia key={url} url={url} className="aspect-[4/5] w-[62%] shrink-0 rounded-[8px]" />
            ))}
          </div>
        )}
        <div className="flex items-center gap-[18px] pt-2" aria-hidden>
          <Heart className="w-[18px] h-[18px]" />
          <MessageCircle className="w-[18px] h-[18px] -scale-x-100" />
          <Repeat2 className="w-[18px] h-[18px]" />
          <Send className="w-[18px] h-[18px]" />
        </div>
      </div>
    </div>
  )
}

function BlueskyCard({ account, name, handle, text, media, t }: CardProps) {
  return (
    <div className="flex gap-2.5 bg-white px-3.5 pt-3 pb-1.5 text-[#0B0F14]">
      <PreviewAvatar account={account} size={40} />
      <div className="flex flex-col flex-1 min-w-0 gap-1.5">
        <div className="flex items-center gap-1 min-w-0 font-sans text-[13.5px]">
          <span className="truncate font-semibold">{name}</span>
          <span className="truncate text-[#6F869F]">
            {[handle ? `@${handle.replace(/^@/, '')}` : null, t('previewNow')].filter(Boolean).join(' · ')}
          </span>
          <Ellipsis className="w-4 h-4 ml-auto shrink-0 text-[#6F869F]" aria-hidden />
        </div>
        {text ? (
          <p className="whitespace-pre-wrap break-words font-sans text-[13.5px] leading-[19px]">{text}</p>
        ) : (
          <EmptyText t={t} className="font-sans text-[13.5px]" />
        )}
        {media.length > 0 && (
          <div className="rounded-[8px] overflow-hidden">
            <MediaGrid media={media} single="aspect-[4/3]" gap="gap-1" />
          </div>
        )}
        <div className="flex items-center justify-between max-w-[260px] py-1.5 text-[#6F869F]" aria-hidden>
          {[MessageCircle, Repeat2, Heart, Ellipsis].map((Icon, i) => (
            <Icon key={i} className="w-4 h-4" />
          ))}
        </div>
      </div>
    </div>
  )
}

/**
 * A webhook message in a channel: the webhook's name and avatar, Discord's APP
 * tag, the text, then the attachments. Discord shows the whole message, so
 * there is no fold.
 */
function DiscordCard({ account, name, text, media, t }: CardProps) {
  return (
    <div className="flex gap-3 bg-[#313338] px-3.5 py-3 text-[#DBDEE1]">
      <PreviewAvatar account={account} size={40} />
      <div className="flex flex-col flex-1 min-w-0 gap-1">
        <div className="flex items-center gap-1.5 min-w-0 font-sans text-[14px]">
          <span className="truncate font-medium text-white">{name}</span>
          <span className="shrink-0 rounded-[3px] bg-[#5865F2] px-1 text-[10px] font-semibold leading-[15px] text-white">APP</span>
          <span className="truncate text-[12px] text-[#949BA4]">{t('previewNow')}</span>
        </div>
        {text ? (
          <p className="whitespace-pre-wrap break-words font-sans text-[14px] leading-[20px]">{text}</p>
        ) : (
          <EmptyText t={t} className="font-sans text-[14px] text-[#949BA4]" />
        )}
        {media.length > 0 && (
          <div className="max-w-[320px] rounded-[8px] overflow-hidden pt-1">
            <MediaGrid media={media} single="aspect-[4/3]" gap="gap-1" />
          </div>
        )}
      </div>
    </div>
  )
}

function MastodonCard({ account, name, handle, text, media, t }: CardProps) {
  return (
    <div className="flex gap-2.5 bg-white px-3.5 pt-3 pb-1.5 text-[#282C37]">
      <PreviewAvatar account={account} size={40} />
      <div className="flex flex-col flex-1 min-w-0 gap-1.5">
        <div className="flex items-center gap-1 min-w-0 font-sans text-[13.5px]">
          <span className="truncate font-semibold">{name}</span>
          <span className="truncate text-[#606984]">
            {[handle ? `@${handle.replace(/^@/, '')}` : null, t('previewNow')].filter(Boolean).join(' · ')}
          </span>
          <Globe className="w-3.5 h-3.5 ml-auto shrink-0 text-[#606984]" aria-hidden />
        </div>
        {text ? (
          <p className="whitespace-pre-wrap break-words font-sans text-[13.5px] leading-[19px]">{text}</p>
        ) : (
          <EmptyText t={t} className="font-sans text-[13.5px]" />
        )}
        {media.length > 0 && (
          <div className="rounded-[8px] overflow-hidden">
            <MediaGrid media={media} single="aspect-video" gap="gap-1" />
          </div>
        )}
        <div className="flex items-center justify-between max-w-[260px] py-1.5 text-[#606984]" aria-hidden>
          {[MessageCircle, Repeat2, Star, Bookmark, Ellipsis].map((Icon, i) => (
            <Icon key={i} className="w-4 h-4" />
          ))}
        </div>
      </div>
    </div>
  )
}

/**
 * A Telegram channel post: the channel speaks, not a person, so there is no
 * handle line; media above the caption, an album as a grid, and the view
 * count Telegram shows under every channel post.
 */
function TelegramCard({ account, name, text, media, t }: CardProps) {
  return (
    <div className="flex gap-2 bg-[#DCE7EF] px-3 py-3">
      <PreviewAvatar account={account} size={34} className="self-end" />
      <div className="flex flex-col min-w-0 max-w-[88%] rounded-[12px] rounded-bl-[4px] bg-white overflow-hidden text-[#000000]">
        {media.length > 0 && <MediaGrid media={media} single="aspect-[4/3]" gap="gap-[2px]" />}
        <div className="flex flex-col gap-1 px-2.5 pt-1.5 pb-1.5">
          <span className="truncate font-sans text-[13px] font-semibold text-[#3390EC]">{name}</span>
          {text ? (
            <p className="whitespace-pre-wrap break-words font-sans text-[13.5px] leading-[18px]">{text}</p>
          ) : (
            <EmptyText t={t} className="font-sans text-[13.5px]" />
          )}
          <span className="self-end font-sans text-[11px] text-[#8E9AA6]">{t('previewNow')}</span>
        </div>
      </div>
    </div>
  )
}

/**
 * A Slack message in the connected channel. It is posted as the person who
 * connected the channel, whose Slack name Antwork does not read, so the
 * author is "You"; the channel and its Slack workspace head the card. Files
 * sit under the text, as one message.
 */
function SlackCard({ account, text, media, t, channelName }: CardProps & { channelName?: string }) {
  // The post's channel, else the account's default; the account is the Slack workspace.
  const name = channelName || slackDefaultChannel(account)?.name
  const channel = name ? `#${name}` : null
  return (
    <div className="flex flex-col bg-white text-[#1D1C1D]">
      <div className="flex items-center gap-1.5 border-b border-[#E8E8E8] px-3.5 py-2 font-sans text-[13px]">
        {channel && <span className="truncate font-bold">{channel}</span>}
        <span className="truncate text-[#616061]">{account.slackTeamName || account.accountName}</span>
      </div>
      <div className="flex gap-2.5 px-3.5 py-3">
        <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-[6px] bg-[#F4EDE4]">
          <Image src="/slack-logo.svg" alt="" width={18} height={18} unoptimized />
        </span>
        <div className="flex flex-col flex-1 min-w-0 gap-0.5">
          <div className="flex items-baseline gap-1.5 font-sans">
            <span className="text-[14px] font-bold">{t('previewYou')}</span>
            <span className="text-[11.5px] text-[#616061]">{t('previewNow')}</span>
          </div>
          {text ? (
            <p className="whitespace-pre-wrap break-words font-sans text-[14px] leading-[21px]">{text}</p>
          ) : (
            <EmptyText t={t} className="font-sans text-[14px]" />
          )}
          {media.length > 0 && (
            <div className="max-w-[320px] overflow-hidden rounded-[8px] pt-1">
              <MediaGrid media={media} single="aspect-[4/3]" gap="gap-1" />
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/**
 * A Google Business Profile update as it shows on the business's profile in
 * Search and Maps: the business name over the post, the one photo first, then
 * the text. Only standard updates are published, so there is no event or offer
 * header and no button.
 */
function GoogleBusinessCard({ account, name, text, media, t }: CardProps) {
  return (
    <div className="flex flex-col bg-white text-[#202124]">
      <div className="flex items-center gap-2.5 px-3.5 pt-3 pb-2.5">
        <PreviewAvatar account={account} size={32} />
        <div className="flex flex-col min-w-0">
          <span className="truncate font-sans text-[13.5px] font-medium leading-[18px]">{name}</span>
          <span className="font-sans text-[11.5px] text-[#70757A]">{t('previewNow')}</span>
        </div>
      </div>
      {media.length > 0 && <MediaGrid media={media.slice(0, 1)} single="aspect-[4/3]" />}
      <div className="px-3.5 pt-2.5 pb-3.5">
        {text ? (
          <p className="whitespace-pre-wrap break-words font-sans text-[13.5px] leading-[20px]">{text}</p>
        ) : (
          <EmptyText t={t} className="font-sans text-[13.5px]" />
        )}
      </div>
    </div>
  )
}

function TikTokCard({ account, name, handle, text, media, t }: CardProps) {
  return (
    // 9:16 is the frame the video, or the first photo, fills. Without one there
    // is nothing to fill it with, and a full-height black box would push
    // everything else out of the rail.
    <div className={cn('relative bg-black overflow-hidden', media[0] ? 'aspect-[9/16]' : 'aspect-[4/5]')}>
      {media[0] ? (
        <PreviewMedia url={media[0]} className="absolute inset-0 bg-black" showPlay={false} />
      ) : (
        <p className="absolute inset-x-0 top-1/2 -translate-y-1/2 px-8 text-center font-sans text-[12px] text-white/60">
          {t('previewVideoOrPhotosRequired')}
        </p>
      )}
      {media.length > 1 && (
        <span className="absolute left-3 top-3 rounded-full bg-black/60 px-2.5 py-1 font-sans text-[12px] text-white">
          1/{media.length}
        </span>
      )}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[40%] bg-gradient-to-b from-transparent to-black/70" />
      <div className="pointer-events-none absolute inset-x-0 top-3.5 flex justify-center gap-4 font-sans text-[14px]">
        <span className="font-semibold text-white/70">{t('previewFollowing')}</span>
        <span className="font-bold text-white">{t('previewForYou')}</span>
      </div>
      <div className="pointer-events-none absolute right-2 bottom-[22%] flex flex-col items-center gap-4 text-white" aria-hidden>
        <span className="relative mb-1.5">
          <PreviewAvatar account={account} size={42} className="ring-[1.5px] ring-white" />
          <span className="absolute -bottom-2 left-1/2 -translate-x-1/2 w-[18px] h-[18px] rounded-full bg-[#FE2C55] flex items-center justify-center">
            <Plus className="w-3 h-3" strokeWidth={3} />
          </span>
        </span>
        {[Heart, MessageCircleMore, Bookmark, Forward].map((Icon, i) => (
          <span key={i} className="flex flex-col items-center gap-0.5">
            <Icon className="w-7 h-7 fill-white" />
            <span className="font-sans text-[11px] font-semibold">{i === 3 ? t('previewActions.share') : '0'}</span>
          </span>
        ))}
      </div>
      {/* Clicks fall through to the video: its play button before playback,
          its native controls (along this same bottom edge) during it. Only
          "more" takes a click. */}
      <div className="pointer-events-none absolute left-3 right-16 bottom-3.5 flex flex-col gap-1.5 text-white">
        <span className="font-sans text-[14px] font-bold">{name}</span>
        {text ? (
          <Folded
            text={text}
            at={FOLD_AT.tiktok}
            more={t('previewMore')}
            className="font-sans text-[13px] leading-[18px]"
            moreClassName="pointer-events-auto font-semibold"
          />
        ) : (
          <EmptyText t={t} className="font-sans text-[13px] text-white/60" />
        )}
        <span className="flex items-center gap-1.5 font-sans text-[12px]">
          <Music2 className="w-3.5 h-3.5 shrink-0" aria-hidden />
          <span className="truncate">{t('previewOriginalSound', { name: handle || name })}</span>
        </span>
      </div>
    </div>
  )
}

/** The Shorts player: the video fills a 9:16 frame, with the title and channel over it. */
function YouTubeShortCard({
  account,
  name,
  title,
  media,
  t,
  onMeta,
}: Pick<CardProps, 'account' | 'name' | 'media' | 't'> & { title: string; onMeta: (meta: VideoMeta) => void }) {
  return (
    <div className="relative aspect-[9/16] bg-black overflow-hidden">
      <PreviewMedia url={media[0]} className="absolute inset-0 bg-black" showPlay={false} onMeta={onMeta} />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[40%] bg-gradient-to-b from-transparent to-black/70" />
      <div className="pointer-events-none absolute right-2 bottom-[18%] flex flex-col items-center gap-4 text-white" aria-hidden>
        {[ThumbsUp, ThumbsDown, MessageSquare, Forward].map((Icon, i) => (
          <span key={i} className="flex flex-col items-center gap-0.5">
            <span className="rounded-full bg-white/15 p-2">
              <Icon className="w-5 h-5" />
            </span>
            <span className="font-sans text-[11px] font-semibold">
              {i === 0 ? t('previewActions.like') : i === 2 ? '0' : i === 3 ? t('previewActions.share') : ''}
            </span>
          </span>
        ))}
      </div>
      {/* Click-through, like the TikTok caption: the native controls sit under it. */}
      <div className="pointer-events-none absolute left-3 right-16 bottom-3.5 flex flex-col gap-2 text-white">
        <div className="flex items-center gap-2">
          <PreviewAvatar account={account} size={28} />
          <span className="min-w-0 truncate font-sans text-[13px] font-semibold">{name}</span>
          <span className="shrink-0 rounded-full bg-white px-3 py-[5px] font-sans text-[11.5px] font-semibold text-[#0F0F0F]">
            {t('previewSubscribe')}
          </span>
        </div>
        <p className={cn('font-sans text-[13px] leading-[18px] break-words line-clamp-2', !title && 'italic text-white/60')}>
          {title || t('previewYoutubeTitle')}
        </p>
      </div>
    </div>
  )
}

function YouTubeCard({ account, name, text, media, t, config }: CardProps & { config?: YouTubePostConfig }) {
  // What the publisher sends: the title field, else the first 100 characters
  // of the body; the description field, else the whole body.
  const titleLimit = DERIVED_TITLE_LIMITS.youtube ?? 100
  const title = config?.title?.trim() || text.slice(0, titleLimit)
  const description = config?.description?.trim() || text
  // YouTube shows a vertical or square video of three minutes or less as a
  // Short, so the preview does too once the video's shape is known.
  const video = media[0]
  // Keyed by URL, so swapping the video forgets the old one's shape.
  const [measured, setMeasured] = React.useState<{ url: string; meta: VideoMeta } | null>(null)
  const meta = measured && measured.url === video ? measured.meta : null
  const setMeta = React.useCallback((m: VideoMeta) => video && setMeasured({ url: video, meta: m }), [video])
  if (video && isYouTubeShortShape(meta)) {
    return <YouTubeShortCard account={account} name={name} title={title} media={media} t={t} onMeta={setMeta} />
  }
  return (
    <div className="bg-white text-[#0F0F0F]">
      {media[0] ? (
        <PreviewMedia url={media[0]} className="aspect-video bg-black" onMeta={setMeta} />
      ) : (
        <div className="aspect-video bg-[#0F0F0F] flex items-center justify-center px-8">
          <p className="text-center font-sans text-[12px] text-white/60">{t('previewVideoRequired')}</p>
        </div>
      )}
      <div className="flex flex-col gap-2.5 px-3 pt-3 pb-3">
        <p className={cn('font-sans text-[16px] font-bold leading-[21px] break-words', !title && 'italic font-normal text-[#8C857D]')}>
          {title || t('previewYoutubeTitle')}
        </p>
        <div className="flex items-center gap-2.5">
          <PreviewAvatar account={account} size={32} />
          <span className="flex-1 min-w-0 truncate font-sans text-[13px] font-semibold">{name}</span>
          <span className="rounded-full bg-[#0F0F0F] px-3.5 py-[7px] font-sans text-[12px] font-semibold text-white">
            {t('previewSubscribe')}
          </span>
        </div>
        <div className="flex flex-col gap-1 rounded-[10px] bg-[#F2F2F2] p-2.5 font-sans text-[12.5px] leading-[18px]">
          <span className="flex gap-2 font-semibold">
            <span>{t('previewNoViews')}</span>
            <span>{t('previewJustNow')}</span>
          </span>
          {description ? (
            <Folded text={description} at={FOLD_AT.youtube} more={t('previewMore')} moreClassName="font-semibold" />
          ) : (
            <EmptyText t={t} />
          )}
        </div>
      </div>
    </div>
  )
}

function PinterestCard({
  account,
  name,
  text,
  media,
  t,
  pinTitle,
  boardName,
}: CardProps & { pinTitle?: string; boardName: string | null }) {
  return (
    <div className="flex flex-col gap-2.5 bg-white p-3 text-[#111111]">
      <div className="relative">
        {media[0] ? (
          <PreviewMedia url={media[0]} className="aspect-[2/3] rounded-[16px]" />
        ) : (
          <div className="aspect-[4/3] rounded-[16px] bg-[#EFEFEF] flex items-center justify-center px-8">
            <p className="text-center font-sans text-[12px] text-[#767676]">{t('previewImageRequired')}</p>
          </div>
        )}
        <div className="pointer-events-none absolute inset-x-3 top-3 flex items-center gap-2">
          {boardName && (
            <span className="flex items-center gap-1 min-w-0 rounded-full bg-white/90 px-3 py-2 font-sans text-[12.5px] font-semibold">
              <span className="truncate">{boardName}</span>
              <ChevronDown className="w-3 h-3 shrink-0" aria-hidden />
            </span>
          )}
          <span className="ml-auto rounded-full bg-[#E60023] px-4 py-2.5 font-sans text-[13px] font-bold text-white">
            {t('previewActions.save')}
          </span>
        </div>
      </div>
      <p className={cn('font-sans text-[15px] font-bold leading-[20px] break-words', !pinTitle && 'italic font-normal text-[#8C857D]')}>
        {pinTitle || t('previewPinTitle')}
      </p>
      {text ? (
        <Folded
          text={text}
          at={FOLD_AT.pinterest}
          more={t('previewMore')}
          className="font-sans text-[12.5px] leading-[18px] text-[#5F5F5F]"
          moreClassName="font-semibold text-[#111111]"
        />
      ) : (
        <EmptyText t={t} className="font-sans text-[12.5px]" />
      )}
      <span className="flex items-center gap-2 font-sans text-[12.5px] font-semibold">
        <PreviewAvatar account={account} size={24} />
        <span className="truncate">{name}</span>
      </span>
    </div>
  )
}

/** One image full width; two to four as the 2×2 grid LinkedIn, Facebook and X use. */
function MediaGrid({ media, single, gap = 'gap-[2px]' }: { media: string[]; single: string; gap?: string }) {
  if (media.length === 1) return <PreviewMedia url={media[0]} className={single} />
  const shown = media.slice(0, 4)
  return (
    <div className={cn('grid grid-cols-2', gap)}>
      {shown.map((url, i) => (
        <div key={url} className={cn('relative', shown.length === 3 && i === 0 && 'row-span-2')}>
          <PreviewMedia url={url} className={shown.length === 3 && i === 0 ? 'h-full' : 'aspect-square'} />
          {i === 3 && media.length > 4 && (
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/50 font-sans text-[20px] font-semibold text-white">
              +{media.length - 4}
            </span>
          )}
        </div>
      ))}
    </div>
  )
}

function ActionRow({
  items,
  color,
  spread,
}: {
  items: Array<[typeof Heart, string]>
  color: string
  spread?: boolean
}) {
  return (
    <div className={cn('flex items-center px-2 py-1', spread ? 'justify-around' : 'justify-between', color)}>
      {items.map(([Icon, label]) => (
        <span key={label} className="flex items-center gap-1.5 px-1.5 py-2">
          <Icon className="w-4 h-4 shrink-0" aria-hidden />
          <span className="font-sans text-[12px] font-semibold">{label}</span>
        </span>
      ))}
    </div>
  )
}

/**
 * The post, as the account's feed will show it.
 *
 * One card per platform in that platform's own furniture: where it puts the
 * name, where it cuts the text with its "more", how it crops the media, and
 * the fields only it has (a YouTube title, a Pinterest board). The card alone,
 * as in "Compose · Per-platform previews" in antwork.pen: no handset bezel,
 * status bar or mocked feed of other people's posts around it. Those full
 * simulations still exist for the posts page, which opens them in a phone
 * frame at a size that fits one.
 *
 * The card only: the character count lives under the editor, and notes on
 * how each platform delivers the post were noise beside it.
 */
export function ComposePreviewCard({
  post,
  account,
  youtubeConfig,
  pinterestPinTitle,
  pinterestBoardId,
  slackChannelName,
  onMediaClick,
}: {
  post: ScheduledPost
  account: SocialAccount
  youtubeConfig?: YouTubePostConfig
  pinterestPinTitle?: string
  pinterestBoardId?: string
  /** Slack: the channel picked for this post; unset shows the account's default. */
  slackChannelName?: string
  /** Opens the media viewer on a clicked image: the card's media and its index. */
  onMediaClick?: (urls: string[], index: number) => void
}) {
  const t = useTranslations('compose.sidebar')
  const { currentWorkspace } = useWorkspace()
  const platform = account.platform as Platform
  const boardName = usePinterestBoardName(currentWorkspace?.id, account.id, pinterestBoardId)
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
          platform,
          website: currentWorkspace.website,
          campaignId: post.campaignId,
        })
      : draftText
  const media = (post.content?.mediaUrls ?? []).filter((url) => Boolean(mediaDisplayUrl(url)))
  const name = account.accountName || account.accountHandle || ''
  // LinkedIn personal accounts store the same string in both fields, so the
  // subtitle was repeating the line directly above it.
  const shownHandle = displayHandle(account)
  const handle = shownHandle && shownHandle !== name ? shownHandle : null

  const props: CardProps = { account, name, handle, text, media, t }

  let card: React.ReactNode
  switch (platform) {
    case 'instagram':
      card = <InstagramCard {...props} />
      break
    case 'facebook':
      card = <FacebookCard {...props} />
      break
    case 'x':
      card = <XCard {...props} />
      break
    case 'threads':
      card = <ThreadsCard {...props} />
      break
    case 'tiktok':
      card = <TikTokCard {...props} />
      break
    case 'youtube':
      card = <YouTubeCard {...props} config={youtubeConfig} />
      break
    case 'pinterest':
      card = <PinterestCard {...props} pinTitle={pinterestPinTitle?.trim()} boardName={boardName} />
      break
    case 'bluesky':
      card = <BlueskyCard {...props} />
      break
    case 'discord':
      card = <DiscordCard {...props} />
      break
    case 'mastodon':
      card = <MastodonCard {...props} />
      break
    case 'telegram':
      card = <TelegramCard {...props} />
      break
    case 'google_business':
      card = <GoogleBusinessCard {...props} />
      break
    case 'slack':
      card = <SlackCard {...props} channelName={slackChannelName} />
      break
    default:
      card = <LinkedInCard {...props} />
  }

  const openMedia = onMediaClick
    ? (url: string) => onMediaClick(media, Math.max(0, media.indexOf(url)))
    : null

  return (
    <OpenPreviewMediaContext.Provider value={openMedia}>
      <div className="rounded-[4px] border border-rule overflow-hidden shadow-[0_1px_2px_rgba(0,0,0,0.04)]">{card}</div>
    </OpenPreviewMediaContext.Provider>
  )
}
