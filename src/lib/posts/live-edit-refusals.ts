import { getPlatformDisplayName } from '@/lib/platform-utils';
import { LIVE_EDIT_PLATFORMS } from './live-edit-platforms';
import type { LiveEditRefusal } from './edit-published-post';

/**
 * One wording for every refusal of a live edit, so the dialog, the AI and the
 * REST API say the same thing: an HTTP status, a stable `code` and a sentence.
 */
export interface LiveEditRefusalAnswer {
  status: number;
  code: string;
  message: string;
}

/** "LinkedIn, Facebook, Mastodon, …": where a live post's text can change. */
export function liveEditPlatformNames(): string {
  const names = LIVE_EDIT_PLATFORMS.map(getPlatformDisplayName);
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

export function liveEditRefusalAnswer(refusal: LiveEditRefusal): LiveEditRefusalAnswer {
  switch (refusal.kind) {
    case 'not_found':
      return { status: 404, code: 'post_not_found', message: 'Post not found.' };
    case 'forbidden':
      return { status: 403, code: 'forbidden', message: 'You are not a member of the workspace this post belongs to.' };
    case 'not_published':
      return { status: 409, code: 'post_not_published', message: 'This post is not live yet, so edit it as a draft or scheduled post instead.' };
    case 'unsupported': {
      const name = getPlatformDisplayName(refusal.platform);
      return {
        status: 409,
        code: 'edit_not_supported_on_platform',
        message:
          `${name} does not let apps change a post once it is published. ` +
          'To change it, delete the post and publish the new version, or publish a new one. ' +
          `Live posts can be edited on ${liveEditPlatformNames()}.`,
      };
    }
    case 'no_platform_post':
      return {
        status: 409,
        code: 'live_post_not_found',
        message: `Antwork has no ${getPlatformDisplayName(refusal.platform)} post id for this post, so there is nothing to edit there.`,
      };
    case 'invalid_text':
      return { status: 400, code: 'invalid_text', message: `${refusal.message} Nothing was changed.` };
    case 'approval_required':
      return {
        status: 403,
        code: 'approval_required',
        message: 'This workspace requires approval for what goes out, so only its owner can change a live post.',
      };
    case 'account_unavailable':
      return {
        status: 409,
        code: 'account_unavailable',
        message: `The ${getPlatformDisplayName(refusal.platform)} account this post went out on is no longer connected to this workspace. Reconnect it to edit the post.`,
      };
    case 'invalid_change':
      return { status: 400, code: 'invalid_change', message: `${refusal.message} Nothing was changed.` };
    case 'youtube_manage_unavailable':
      return {
        status: 409,
        code: 'youtube_manage_unavailable',
        message:
          'Changing a published YouTube video\'s title, description, tags, language, captions or playlist from Antwork needs a YouTube permission Antwork does not request for this channel. ' +
          `Change it in YouTube Studio${refusal.studioUrl ? ` (${refusal.studioUrl})` : ''}: the video's Details hold its title, description, playlists and subtitles.` +
          (refusal.thumbnailAlone
            ? ' Nothing was changed. The thumbnail can change from Antwork on its own: send thumbnailUrl by itself.'
            : ''),
      };
    case 'youtube_thumbnail_refused':
      return refusal.reason === 'unverified_channel'
        ? {
            status: 409,
            code: 'youtube_thumbnail_unverified_channel',
            message:
              'YouTube refused the custom thumbnail: it allows them only on channels with a verified phone number. ' +
              'Verify the channel at https://www.youtube.com/verify (signed in as the channel), then send the thumbnail again. Nothing was changed on the video.',
          }
        : {
            status: 429,
            code: 'youtube_thumbnail_rate_limited',
            message: 'YouTube refused the thumbnail because the channel changed too many thumbnails recently. Try again later. Nothing was changed on the video.',
          };
    case 'reconnect_required':
      return {
        status: 409,
        code: 'reconnect_required',
        message:
          `The ${getPlatformDisplayName(refusal.platform)} connection was made before Antwork asked for the permission this change needs. ` +
          'Reconnect the channel in Connections and allow it, then try again. Nothing was changed.',
      };
    case 'platform_error':
      return {
        status: 502,
        code: 'platform_error',
        message: `${getPlatformDisplayName(refusal.platform)} refused the edit, so the post is unchanged: ${refusal.message}`,
      };
    case 'app_access_refused': {
      const name = getPlatformDisplayName(refusal.platform);
      // The #3230 wording: the user's connection is fine, so never ask for a reconnect.
      return {
        status: 409,
        code: 'app_access_refused',
        message:
          `${name} refused Antwork's app access to this account, so the post is unchanged. ` +
          `This is on Antwork's side: your connection is fine, so reconnecting will not help. ` +
          `Change the post directly on ${name} for now.`,
      };
    }
  }
}
