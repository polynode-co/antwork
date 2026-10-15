import type { SocialAccount } from '@/types/database';

/**
 * Instagram media can be deleted only through "Instagram API with Facebook
 * Login" (graph.facebook.com, a Facebook user token, instagram_manage_contents).
 * Antwork connects Instagram with Instagram Login, so there is no call to make:
 * an Instagram token sent to graph.facebook.com is refused with "Cannot parse
 * access token".
 *
 * The delete cascade no longer queues Instagram (see platform-deletion.ts);
 * this only answers a task queued before that change. Same shape as TikTok.
 */
export async function deleteFromInstagram(
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  account: SocialAccount,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  platformPostId: string
): Promise<void> {
  throw new Error(
    'Instagram does not let apps connected with Instagram Login delete posts. Please remove the post in the Instagram app.'
  );
}
