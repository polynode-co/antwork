import type { SocialAccount } from '@/types/database';

// TikTok's Content Posting API does not expose a public delete endpoint for published posts.
// The only supported way to remove a TikTok post is via the TikTok app itself.
// This deleter throws an explicit "unsupported" error so the caller can surface it to the user.
export async function deleteFromTikTok(
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  account: SocialAccount,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  platformPostId: string
): Promise<void> {
  throw new Error(
    'TikTok does not support deleting posts via API. Please remove the post directly from the TikTok app.'
  );
}
