'use client'

import { Fragment, useState } from 'react'
import { useTranslations } from 'next-intl'
import {
  Calendar,
  ChartColumn,
  CircleHelp,
  CreditCard,
  FileText,
  House,
  Image as ImageIcon,
  KeyRound,
  Menu,
  Plus,
  RectangleHorizontalPlay,
  Settings,
  Share2,
  Webhook,
  type LucideIcon,
} from 'lucide-react'
import { useAuth } from '@/components/auth/auth-context'
import { Link } from '@/i18n/routing'
import { useSafePathname } from '@/hooks/use-safe-pathname'
import { isCurrentPage, useReselectPage } from '@/hooks/use-reselect-page'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { UserMenu } from '@/components/navigation/user-menu'
import { IssueReportModal } from '@/components/navigation/issue-report-modal'
import { RequestFeatureModal } from '@/components/navigation/request-feature-modal'
import { HelpMenu } from '@/components/navigation/help-menu'
import { WorkspaceSwitcher } from '@/components/navigation/app-sidebar'
import { CreateWorkspaceModal } from '@/components/workspace/create-workspace-modal'
import { useWorkspaceAccountCounts } from '@/hooks/use-workspace-account-counts'
import { useSubscriptionContext } from '@/contexts/subscription-context'
import { settingsHref } from '@/lib/settings/sections'
import { cn } from '@/lib/utils'

/**
 * The workspace on a phone (below `md`), from "Workspace — mobile" in
 * antwork.pen (2026-10-10): a bottom tab bar — Home, Posts, Compose on the
 * centre button, Calendar, More. Each page's own header is the top bar (it
 * already carries the title and the page's main action), so there is no
 * second one; the account menu lives in the More sheet. The desktop sidebar
 * is not rendered on a phone at all: the More sheet carries the workspace
 * switcher (the sidebar's own component), workspace settings and plan &
 * billing.
 */

type Section = 'home' | 'posts' | 'compose' | 'calendar' | 'analytics' | 'connections' | 'media' | 'youtube' | 'support' | 'api-keys' | 'webhooks' | 'slack' | 'settings'

const TITLE_KEYS: Record<Section, string> = {
  home: 'home',
  posts: 'posts',
  compose: 'compose',
  calendar: 'calendar',
  analytics: 'analytics',
  connections: 'connections',
  media: 'media',
  youtube: 'youtube',
  support: 'support',
  'api-keys': 'apiKeys',
  webhooks: 'webhooks',
  slack: 'slack',
  settings: 'settings',
}

function sectionOf(pathname: string | null): Section | null {
  const seg = pathname?.match(/\/workspace\/[^/]+\/([^/?#]+)/)?.[1]
  if (seg === 'socials') return 'connections'
  return seg && seg in TITLE_KEYS ? (seg as Section) : null
}

export function MobileTabBar({ workspaceId }: { workspaceId: string }) {
  const t = useTranslations('navigation')
  const section = sectionOf(useSafePathname())
  const [moreOpen, setMoreOpen] = useState(false)
  const [reportOpen, setReportOpen] = useState(false)
  const [requestOpen, setRequestOpen] = useState(false)
  const base = `/workspace/${workspaceId}`

  // Compose brings its own bottom bar (Schedule / Post), so the tabs step aside.
  if (section === 'compose') return null

  const moreSections: Section[] = ['analytics', 'connections', 'media', 'youtube', 'support', 'api-keys', 'webhooks', 'slack', 'settings']
  const moreActive = section !== null && moreSections.includes(section)

  return (
    <>
      <nav
        aria-label={t('workspace')}
        className="md:hidden shrink-0 flex items-start justify-around px-2 pt-2.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] bg-paper border-t-[1.5px] border-ink"
      >
        <Tab href={`${base}/home`} icon={House} label={t('home')} active={section === 'home'} />
        <Tab href={`${base}/posts`} icon={FileText} label={t('posts')} active={section === 'posts'} />
        <Link
          href={`${base}/compose` as never}
          aria-label={t('compose')}
          className="-mt-1 flex w-[52px] h-[52px] shrink-0 items-center justify-center rounded-full bg-flame border-[1.5px] border-ink shadow-[0_3px_0_0_theme(colors.lift)] text-ink active:translate-y-[1px]"
        >
          <Plus className="w-6 h-6" strokeWidth={2.5} />
        </Link>
        <Tab href={`${base}/calendar`} icon={Calendar} label={t('calendar')} active={section === 'calendar'} />
        <button
          type="button"
          onClick={() => setMoreOpen(true)}
          className={cn('flex w-16 flex-col items-center gap-1 py-1', moreActive ? 'text-ink' : 'text-ink-muted')}
        >
          <Menu className="w-[22px] h-[22px]" />
          <span className="font-sans text-[11px] font-semibold">{t('more')}</span>
        </button>
      </nav>
      <MoreSheet
        open={moreOpen}
        onOpenChange={setMoreOpen}
        base={base}
        workspaceId={workspaceId}
        section={section}
        onReport={() => {
          setMoreOpen(false)
          setReportOpen(true)
        }}
        onRequest={() => {
          setMoreOpen(false)
          setRequestOpen(true)
        }}
      />
      <IssueReportModal open={reportOpen} onOpenChange={setReportOpen} workspaceId={workspaceId} />
      <RequestFeatureModal open={requestOpen} onOpenChange={setRequestOpen} workspaceId={workspaceId} />
    </>
  )
}

function Tab({ href, icon: Icon, label, active }: { href: string; icon: LucideIcon; label: string; active: boolean }) {
  const pathname = useSafePathname()
  const reselect = useReselectPage()
  return (
    <Link
      href={href as never}
      aria-current={active ? 'page' : undefined}
      onClick={isCurrentPage(pathname, href) ? reselect : undefined}
      className={cn('flex w-16 flex-col items-center gap-1 py-1', active ? 'text-ink' : 'text-ink-muted')}
    >
      <Icon className="w-[22px] h-[22px]" />
      <span className="font-sans text-[11px] font-semibold">{label}</span>
    </Link>
  )
}

function MoreSheet({
  open,
  onOpenChange,
  base,
  workspaceId,
  section,
  onReport,
  onRequest,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  base: string
  workspaceId: string
  section: Section | null
  onReport: () => void
  onRequest: () => void
}) {
  const t = useTranslations('navigation')
  const ts = useTranslations('sidebar')
  const { counts: accountCounts } = useWorkspaceAccountCounts()
  const { subscription } = useSubscriptionContext()
  const { access: flags } = useAuth()
  const [createOpen, setCreateOpen] = useState(false)
  const items: Array<{ key: Section; icon: LucideIcon }> = [
    { key: 'analytics', icon: ChartColumn },
    { key: 'connections', icon: Share2 },
    { key: 'media', icon: ImageIcon },
    ...(flags.youtubePage ? [{ key: 'youtube' as const, icon: RectangleHorizontalPlay }] : []),
    { key: 'api-keys', icon: KeyRound },
    { key: 'webhooks', icon: Webhook },
  ]
  // Both land on the one Settings page; `?section=` picks the group.
  const settingsRows = [
    { key: 'workspace', label: t('workspaceSettings'), icon: Settings, href: settingsHref(workspaceId, 'workspace') },
    // Not with billing off (`billing-off.ts`): there is no plan page.
    ...(subscription?.billingOff
      ? []
      : [{ key: 'billing', label: t('planAndBilling'), icon: CreditCard, href: settingsHref(workspaceId, 'billing') }]),
  ]

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="bottom"
          className="p-0 pb-[max(1.5rem,env(safe-area-inset-bottom))] bg-paper border-t-[1.5px] border-ink rounded-t-[20px] [&>button]:hidden"
        >
          <SheetTitle className="sr-only">{t('more')}</SheetTitle>
          <SheetDescription className="sr-only">{t('workspace')}</SheetDescription>
          <div className="flex justify-center pt-2.5 pb-2">
            <span className="w-10 h-[5px] rounded-full bg-[#D8D3C9]" aria-hidden />
          </div>
          <div className="flex flex-col gap-1.5 px-4">
            {/* The sidebar's own switcher, so the list, its order and create
                workspace behave exactly as on desktop. */}
            <div className="flex items-center px-1.5 py-1.5 rounded-[6px] bg-band border border-rule">
              <WorkspaceSwitcher
                accountCounts={accountCounts}
                onCreateWorkspace={() => {
                  onOpenChange(false)
                  setCreateOpen(true)
                }}
                onSwitched={() => onOpenChange(false)}
              />
            </div>
            {/* The whole row opens the account menu, not just its avatar. */}
            <UserMenu variant="sheet" label={t('account')} />
            <ul className="flex flex-col">
              {items.map(({ key, icon: Icon }) => (
                <Fragment key={key}>
                  {/* After Media, where Support was: the desktop sidebar's one
                      Help row and its menu (Docs, Support, Report a problem,
                      Request a feature), opening above the row. */}
                  {key === 'api-keys' && (
                    <li>
                      <HelpMenu
                        workspaceId={workspaceId}
                        surface="mobile"
                        align="start"
                        onReport={onReport}
                        onRequest={onRequest}
                        onNavigate={() => onOpenChange(false)}
                      >
                        <button
                          type="button"
                          className={cn(
                            'flex w-full items-center gap-3 px-1.5 py-3 border-b border-rule font-sans text-[15px] font-semibold text-left',
                            section === 'support' ? 'text-flame' : 'text-ink'
                          )}
                        >
                          <CircleHelp className="w-[19px] h-[19px]" />
                          {ts('help.button')}
                        </button>
                      </HelpMenu>
                    </li>
                  )}
                <li>
                  <Link
                    href={`${base}/${key}` as never}
                    onClick={() => onOpenChange(false)}
                    aria-current={section === key ? 'page' : undefined}
                    className={cn(
                      'flex items-center gap-3 px-1.5 py-3 border-b border-rule font-sans text-[15px] font-semibold',
                      section === key ? 'text-flame' : 'text-ink'
                    )}
                  >
                    <Icon className="w-[19px] h-[19px]" />
                    {t(TITLE_KEYS[key])}
                  </Link>
                </li>
                </Fragment>
              ))}
              {settingsRows.map(({ key, label, icon: Icon, href }) => (
                <li key={key}>
                  <Link
                    href={href as never}
                    onClick={() => onOpenChange(false)}
                    className="flex items-center gap-3 px-1.5 py-3 border-b border-rule last:border-b-0 font-sans text-[15px] font-semibold text-ink"
                  >
                    <Icon className="w-[19px] h-[19px]" />
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </SheetContent>
      </Sheet>
      <CreateWorkspaceModal open={createOpen} onOpenChange={setCreateOpen} />
    </>
  )
}
