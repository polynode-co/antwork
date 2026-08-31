import { redirect } from '@/i18n/routing'

/**
 * The account picker used to live here, as a full route.
 *
 * It is a modal on Connections now — see `AccountPickerModal`. This route
 * survives as a redirect rather than a deletion because a `sessionId` handed
 * out before the deploy is already in someone's browser: the OAuth callback
 * redirected them here, and if the tab sits open through a deploy, or they hit
 * back, or they bookmarked it, the id is still good for the ten minutes its
 * `oauth_sessions` document lives. Sending them on costs one redirect and
 * saves a dead end.
 *
 * Delete once no live session can still point at it — any time after the
 * deploy, in practice, since the TTL is ten minutes.
 */
export default async function SocialAccountSelectRedirect(props: {
  params: Promise<{ locale: string; workspaceId: string; platform: string }>
  searchParams: Promise<{ sessionId?: string }>
}) {
  const { locale, workspaceId, platform } = await props.params
  const { sessionId } = await props.searchParams

  const query = new URLSearchParams({ select: platform })
  if (sessionId) query.set('sessionId', sessionId)

  redirect({
    href: `/workspace/${workspaceId}/connections?${query.toString()}`,
    locale,
  })
}
