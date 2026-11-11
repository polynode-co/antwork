import { redirect } from '@/i18n/routing'

/**
 * Ideas was its own page for a few hours (#2718, never in prd); it is the first
 * tab of Posts (idea → draft → scheduled → published). Kept as a redirect so a
 * link copied in that window, or one an AI handed out, still lands there.
 */
export default async function IdeasPage(props: {
  params: Promise<{ locale: string; workspaceId: string }>
}) {
  const { locale, workspaceId } = await props.params
  redirect({ href: `/workspace/${workspaceId}/posts?status=idea`, locale })
}
