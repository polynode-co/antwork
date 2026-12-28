'use client'

import React, { useEffect, useRef, useState } from 'react'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { WorkspaceErrorBoundary } from '@/components/workspace/workspace-error-boundary'
import { useParams, useRouter } from 'next/navigation'
import { useRouter as useLocaleRouter } from '@/i18n/routing'
import { useSafePathname } from '@/hooks/use-safe-pathname'
import { TooltipProvider } from '@/components/ui/tooltip'
import { SidebarProvider, SidebarInset } from '@/components/ui/sidebar'
import { AppSidebar } from '@/components/navigation/app-sidebar'
import { MobileTabBar } from '@/components/navigation/mobile-nav'
import { FailedPostsBanner } from '@/components/posts/failed-posts-banner'
import { CreatorReadsNotice } from '@/components/socials/creator-reads-notice'
import { TrialEndingBanner } from '@/components/billing/trial-ending-banner'
import { PastDueBanner } from '@/components/billing/past-due-banner'
import { whenTrialStatusReady } from '@/lib/billing/trial-status-client'
import { WorkspaceNotFound } from '@/components/workspace/workspace-not-found'

/** The longest the first page of a load waits for what its banners read. */
const FIRST_WAIT_MS = 1500

function WorkspaceLayoutInner({ children }: { children: React.ReactNode }) {
  const [mounted, setMounted] = useState(false)
  const { user, loading: authLoading } = useAuth()
  const {
    workspaces,
    currentWorkspace,
    loading: workspaceLoading,
    setCurrentWorkspace,
    refreshData,
    goneWorkspaceIds,
    postsLoading,
    postsGlance,
  } = useWorkspace()
  const params = useParams()
  const router = useRouter()
  const localeRouter = useLocaleRouter()
  const pathname = useSafePathname()
  const workspaceId = params.workspaceId as string

  // OAuth select renders without workspace chrome (full-page experience).
  const isSelectPage = pathname?.includes('/socials/') && pathname?.includes('/select')

  useEffect(() => {
    setMounted(true)
  }, [])

  const workspace = workspaces.find((w) => w.id === workspaceId)

  // A workspace this tab just deleted, or found gone (`leaveWorkspace`): the
  // context already made another one current, so the page moves there, and
  // nothing under this id mounts to read it again (#3584). `replace`, so Back
  // does not return to the deleted workspace's page.
  const gone = !workspace && goneWorkspaceIds.has(workspaceId)
  const nextId = currentWorkspace && currentWorkspace.id !== workspaceId ? currentWorkspace.id : null
  useEffect(() => {
    if (!gone) return
    localeRouter.replace(nextId ? `/workspace/${nextId}/home` : '/home')
  }, [gone, nextId, localeRouter])

  // A workspace missing from the list gets one fresh read (one created a
  // moment ago may not be in it yet) before the page says this account
  // cannot open it. Without that answer the layout spun forever, which is
  // what an AI's edit link did when opened signed in to another account.
  const [checkedMissingId, setCheckedMissingId] = useState<string | null>(null)
  // Started once per workspace id: `refreshData` changes identity whenever it
  // updates the current workspace, and each change re-runs the effect.
  const missingCheckStarted = useRef<string | null>(null)
  const missing = mounted && !authLoading && !workspaceLoading && !!user && !workspace && !gone
  useEffect(() => {
    if (!missing || missingCheckStarted.current === workspaceId) return
    missingCheckStarted.current = workspaceId
    void refreshData().finally(() => setCheckedMissingId(workspaceId))
  }, [missing, workspaceId, refreshData])

  useEffect(() => {
    if (
      mounted &&
      !authLoading &&
      !workspaceLoading &&
      workspace &&
      currentWorkspace?.id !== workspaceId
    ) {
      setCurrentWorkspace(workspace)
    }
  }, [
    mounted,
    authLoading,
    workspaceLoading,
    workspaceId,
    workspace,
    currentWorkspace?.id,
    setCurrentWorkspace,
  ])

  useEffect(() => {
    if (mounted && !authLoading && !user) {
      router.push('/home')
    }
  }, [mounted, authLoading, user, router])

  // The page opens once what the banners above every page read has answered
  // the first time (the workspace's posts, for a failed post; the trial
  // status, for the countdown and the review card), or after FIRST_WAIT_MS,
  // whichever comes first. Those banners used to arrive after the page had
  // drawn and push all of it down. Both reads start with the workspace list
  // (`WorkspaceReadsHeadStart`), so the wait is usually nothing; the cap keeps
  // a very large workspace or a slow answer from holding the page. Latched: a
  // later refresh of the posts never takes the page away again.
  const isCurrent = currentWorkspace?.id === workspaceId
  const [trialReadyFor, setTrialReadyFor] = useState<string | null>(null)
  useEffect(() => {
    if (!user) return
    let live = true
    void whenTrialStatusReady(user.uid).then(() => {
      if (live) setTrialReadyFor(user.uid)
    })
    return () => {
      live = false
    }
  }, [user])
  // Connections lists no posts, so there the glance is enough.
  const postsKnown = !postsLoading || postsGlance?.workspaceId === workspaceId
  const bannersSettled = isCurrent && postsKnown && trialReadyFor === user?.uid
  const [opened, setOpened] = useState(false)
  // Latched during render, React's pattern for state that follows a prop.
  if (bannersSettled && !opened) setOpened(true)
  useEffect(() => {
    if (opened || !isCurrent) return
    const timer = setTimeout(() => setOpened(true), FIRST_WAIT_MS)
    return () => clearTimeout(timer)
  }, [opened, isCurrent])

  if (!mounted || authLoading || workspaceLoading) {
    return <BrandedLoading />
  }

  if (workspace && !opened && !bannersSettled) {
    return <BrandedLoading />
  }

  if (!workspace) {
    if (gone) return <BrandedLoading />
    return checkedMissingId === workspaceId && user ? <WorkspaceNotFound /> : <BrandedLoading />
  }

  if (isSelectPage) {
    return (
      <WorkspaceErrorBoundary>
        <div className="min-h-screen bg-[#FDFCF9]">{children}</div>
      </WorkspaceErrorBoundary>
    )
  }

  return (
    <WorkspaceErrorBoundary>
      {/* `min-h-0` overrides shadcn's SidebarProvider, which hard-codes
          `min-h-svh` — left standing that forces the provider to ≥100svh,
          overflowing AppLayout's (viewport − topbar) flex slot and getting
          clipped by the outer `overflow-hidden`.

          This was `!min-h-0` because tailwind-merge 1.14 predates svh viewport
          units: it did not recognise `min-h-svh` as the same group, kept both
          classes, and `min-h-svh` then won in the generated CSS. `!important`
          was the only way to override it. tailwind-merge 2.6 knows the group
          and drops `min-h-svh` from the merge, so the `!` is redundant. */}
      <SidebarProvider
        className="min-h-0 h-full flex-1 overflow-hidden"
        // Collapsed or not is remembered in the `sidebar_state` cookie
        // SidebarProvider writes on every toggle. Read here, client-side: this
        // branch only renders once `mounted`, so `document` exists.
        defaultOpen={!document.cookie.split('; ').includes('sidebar_state=false')}
      >
        <AppSidebar />
        {/* `overflow-hidden`, not `auto`: every workspace page declares its own
            scroll container at its root — PageShell on media and connections,
            `flex-1 overflow-auto` on analytics, `PageShell bleed` on posts,
            `overflow-hidden` on the calendar and compose. Scrolling here as well gave the media page
            two scrollbars side by side and let the outer one run on past the
            content. SidebarInset is already `flex flex-col`, so a `flex-1`
            child fills it exactly. */}
        <SidebarInset className="bg-paper min-h-0 h-full overflow-hidden">
          <PastDueBanner />
          <TrialEndingBanner />
          <FailedPostsBanner workspaceId={workspaceId} />
          <CreatorReadsNotice workspaceId={workspaceId} />
          {children}
          {/* Phone chrome (below `md`): the bottom tab bar from "Workspace —
              mobile" in antwork.pen. The sidebar is not rendered on a phone;
              the tab bar's More sheet has the workspace switcher, workspace
              settings and plan & billing. */}
          <MobileTabBar workspaceId={workspaceId} />
        </SidebarInset>
      </SidebarProvider>
    </WorkspaceErrorBoundary>
  )
}

export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  return (
    <TooltipProvider delayDuration={0}>
      <WorkspaceLayoutInner>{children}</WorkspaceLayoutInner>
    </TooltipProvider>
  )
}
