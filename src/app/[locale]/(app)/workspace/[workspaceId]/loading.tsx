import { BrandedLoading } from '@/components/ui/branded-loading'

/**
 * The instant fallback for every page in a workspace.
 *
 * Every route under here is dynamic (`[workspaceId]`), and a dynamic route
 * with no `loading.tsx` cannot be prefetched: a click waits on the server
 * before anything moves. On 2026-10-06 a new user clicked the activation
 * checklist's "Draft" link four times in 1.5s (a rage click) before compose
 * appeared. With this file the sidebar stays put, the page area swaps to the
 * loader on the click itself, and Next can prefetch the fallback ahead of time.
 */
export default function WorkspaceLoading() {
  return <BrandedLoading variant="inline" className="flex-1 min-h-[60vh]" />
}
