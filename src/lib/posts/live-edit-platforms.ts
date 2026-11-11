/**
 * Which platforms let Antwork change the text of a post that is already live.
 *
 * Checked against each platform's own API on 2026-11-07. Text only: the
 * caption or body the post went out with. Media stays as published.
 *
 *   linkedin         POST /rest/posts/{urn}, X-RestLi-Method PARTIAL_UPDATE, `commentary`
 *   facebook         POST /{post-id} `message`; a video post, POST /{video-id} `description`
 *   mastodon         PUT /api/v1/statuses/:id (Mastodon 3.5+)
 *   telegram         editMessageText, or editMessageCaption on a post with media
 *   discord          PATCH /webhooks/{id}/{token}/messages/{message_id}, the webhook's own
 *   google_business  PATCH v4/{localPost} ?updateMask=summary
 *   pinterest        PATCH /v5/pins/{pin_id} `description`
 *   slack            chat.update on the message's ts
 *
 * Not editable, so a live post there keeps refusing:
 *
 *   x          no edit endpoint for apps (editing is an X Premium app feature)
 *   instagram  the media endpoint only changes `comment_enabled`, never the caption
 *   threads    the Threads API has no edit
 *   tiktok     no edit endpoint
 *   bluesky    the protocol has no edit; rewriting the record breaks replies and likes
 *   youtube    not in this list: its title, description, captions and playlist
 *              change through `edit-published-youtube.ts` (#2766), which needs
 *              youtube.force-ssl, asked only where `youtube-scopes.ts` says
 *              so (`YOUTUBE_REPLIES_LIVE`). The dialog asks the server (`GET .../live-edit`).
 *
 * No imports: the post details dialog reads it in the browser.
 */
export const LIVE_EDIT_PLATFORMS = [
  'linkedin',
  'facebook',
  'mastodon',
  'telegram',
  'discord',
  'google_business',
  'pinterest',
  'slack',
] as const;

export type LiveEditPlatform = (typeof LIVE_EDIT_PLATFORMS)[number];

export function canEditLive(platform: string | null | undefined): platform is LiveEditPlatform {
  return !!platform && (LIVE_EDIT_PLATFORMS as readonly string[]).includes(platform);
}
