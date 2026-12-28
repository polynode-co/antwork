/**
 * The words the AI relays with `youtube_consent_needed` (`consent.ts`). Its
 * own module so the posting guards can word the refusal without loading the
 * consent store.
 */
export const YOUTUBE_CONSENT_MESSAGE =
  'Uploading to YouTube needs the channel owner\'s yes for each video. ' +
  'Show the user the summary in `youtubeConsentNeeded` (the video, title, description start, visibility, ' +
  'made for kids, altered or synthetic content, playlist and time) and ask whether to upload it as shown. ' +
  'Once the user says yes in this conversation, schedule_post and publish_post take that yes as ' +
  'youtube_consent={"userConsented": true, "postIds": [...]}, naming the posts they said yes to. ' +
  'Or the owner approves it in Antwork at `approveUrl`, which works in every AI app, also one whose tools have no ' +
  '`youtube_consent`; approving there sends the post at the time saved on it, or right away when none is still ahead. ' +
  'A yes is never inferred or given for the user.';
