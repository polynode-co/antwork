'use client'

import { useEffect, useRef, useState } from 'react'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { PlanBillingSection } from '@/components/billing/plan-billing-section'
import { InvoicesSection } from '@/components/billing/invoices-section'
import Image from 'next/image'
import {
  ArrowLeft,
  ArrowUpRight,
  Bell,
  ChevronRight,
  CircleCheck,
  Cookie,
  CreditCard,
  FileText,
  Globe,
  LockKeyhole,
  LogOut,
  Plug,
  Shield,
  User,
  Users,
  type LucideIcon,
} from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { Link, useRouter } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { useSubscriptionContext } from '@/contexts/subscription-context'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { useWorkspaceAccess } from '@/hooks/use-workspace-access'
import { usePlanName } from '@/hooks/use-plan-name'
import { localeConfig } from '@/i18n/config'
import { hasBillingToManage, hasPlanPage, shouldLeavePlanSection } from '@/lib/billing/billing-portal-access'
import { reopenCookieSettings } from '@/lib/cookie-consent'
import { MAX_WORKSPACE_SEATS } from '@/lib/workspaces/seat-limit'
import { resolveLocalZone } from '@/lib/timezones'
import {
  YOU_SECTIONS,
  groupOf,
  settingsHref,
  type SettingsGroup,
  type SettingsSection,
} from '@/lib/settings/sections'
import { cn, getInitials } from '@/lib/utils'
import { WorkspaceMembersSection, useWorkspaceMembers } from '@/components/workspace/workspace-members-section'
import { WorkspaceApprovalsSection } from '@/components/workspace/workspace-approvals-section'
import { GroupLabel, InitialsDisc } from './settings-ui'
import { ConnectedAppsSection } from './connected-apps-section'
import { SecuritySection } from './security-section'
import {
  DeleteAccountSection,
  LanguageSection,
  NotificationsSection,
  PrivacySection,
  ProfileSection,
  useNotificationPreferences,
  useSignsInWithGoogle,
} from './you-sections'
import {
  DeleteWorkspaceSection,
  WorkspaceIdentitySection,
  WorkspaceLogo,
  WorkspaceStatsSection,
  formatCreated,
} from './workspace-sections'

/**
 * The Settings page (antwork.pen cEn6N "Settings · Account", j7zyel
 * "Settings · Workspace", zvOfg mobile). It replaces three dialogs: account
 * settings, its notifications panel, and workspace settings.
 *
 * One page, three groups. `?section=` picks the group and the sub-nav row;
 * the group's sections stack, and picking a row scrolls to its section. With
 * no section a phone shows the list of rows (zvOfg) and a desktop shows
 * Profile. `?section=billing` is Plan & billing (dGxDU), where `/billing`
 * and every upgrade link land.
 */
export function SettingsPage({
  workspaceId,
  section,
  focusInvite,
}: {
  workspaceId: string
  /** From the URL; null when it names no section. */
  section: SettingsSection | null
  focusInvite: boolean
}) {
  const t = useTranslations('settings.page')
  const locale = useLocale()
  const { user, userProfile } = useAuth()
  const { currentWorkspace } = useWorkspace()
  const { socialAccounts } = useSocialAccounts()
  const google = useSignsInWithGoogle()
  const prefs = useNotificationPreferences()
  const members = useWorkspaceMembers()
  const { access, refresh: refreshAccess } = useWorkspaceAccess()
  const active: SettingsSection = section ?? 'profile'
  const group: SettingsGroup = groupOf(active)

  // Picking a row scrolls to its section; the first of a half is the top.
  const scroller = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!section) return
    const first = section === 'profile' || section === 'workspace' || section === 'billing' || section === 'invoices'
    const el = first ? null : document.getElementById(section)
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
    else scroller.current?.scrollTo({ top: 0 })
  }, [section])

  if (!user || !currentWorkspace) return null

  const name = userProfile?.displayName || user.displayName || user.email || ''
  // With no name the email already stands in for it; don't say it twice.
  const email = user.email && user.email !== name ? user.email : null
  const owns = currentWorkspace.ownerId === user.uid
  const created = formatCreated(currentWorkspace.createdAt, locale)
  const subtitle =
    group !== 'workspace'
      ? [name, email, google ? t('signedInGoogle') : t('signedInEmail')].filter(Boolean).join(' · ')
      : [
          currentWorkspace.name,
          owns ? t('youOwnIt') : t('sharedWithYou'),
          t('accounts', { count: socialAccounts.length }),
          created ? t('created', { date: created }) : null,
        ]
          .filter(Boolean)
          .join(' · ')

  const counts: Partial<Record<SettingsSection, number>> = {
    notifications: prefs.state ? prefs.onCount : undefined,
    members: members.members ? members.members.length : undefined,
  }

  return (
    <div ref={scroller} className="flex-1 min-h-0 overflow-auto bg-paper">
      {/* A phone with no section: the list of rows (zvOfg). */}
      {!section && (
        <div className="md:hidden">
          <MobileIndex workspaceId={workspaceId} prefsOn={prefs.state ? prefs.onCount : null} membersCount={counts.members ?? null} />
        </div>
      )}

      {/* Plan & billing carries the five-plan table, so it gets the wider column
          the design gives it (892 instead of 760). */}
      <div className={cn('w-full px-4 md:px-7 pt-5 md:pt-10 pb-16', active === 'billing' ? 'max-w-[1180px]' : 'max-w-[1040px]', !section && 'hidden md:block')}>
        <Link
          href={`/workspace/${workspaceId}/settings` as never}
          className="md:hidden inline-flex items-center gap-1.5 mb-4 font-sans text-[13px] text-ink-soft"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden />
          {t('title')}
        </Link>
        <header className="flex flex-col gap-1.5">
          <h1 className="font-ibm-plex text-[26px] md:text-[28px] font-light tracking-[-0.5px] leading-tight text-ink">
            {group === 'plan' ? (
              <>
                <span className="md:hidden">{t(active === 'invoices' ? 'nav.invoices' : 'nav.billing')}</span>
                <span className="hidden md:inline">{t('title')}</span>
              </>
            ) : (
              t('title')
            )}
          </h1>
          <p className="font-sans text-[13.5px] text-ink-soft truncate">{subtitle}</p>
        </header>

        <div className="mt-7 md:mt-8 flex gap-10">
          <SubNav
            workspaceId={workspaceId}
            active={active}
            counts={counts}
            workspaceName={currentWorkspace.name}
            workspaceLogo={currentWorkspace.logoUrl}
          />

          <div className={cn('flex-1 min-w-0 flex flex-col gap-11', active === 'billing' ? 'max-w-[900px]' : 'max-w-[760px]')}>
            {active === 'invoices' ? (
              <InvoicesSection />
            ) : group === 'plan' ? (
              <BillingPanel />
            ) : group === 'you' ? (
              <>
                <ProfileSection />
                <LanguageSection />
                <NotificationsSection prefs={prefs} />
                <PrivacySection workspaceId={workspaceId} />
                <ConnectedAppsSection workspaceId={workspaceId} />
                <SecuritySection workspaceId={workspaceId} />
                <DeleteAccountSection />
              </>
            ) : (
              <>
                <WorkspaceIdentitySection access={access} />
                <WorkspaceMembersSection data={members} focusInvite={focusInvite} />
                <WorkspaceApprovalsSection access={access} onChanged={refreshAccess} />
                <WorkspaceStatsSection />
                <DeleteWorkspaceSection />
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

const ICONS: Record<SettingsSection, LucideIcon> = {
  profile: User,
  language: Globe,
  notifications: Bell,
  privacy: Shield,
  apps: Plug,
  security: LockKeyhole,
  workspace: User,
  members: Users,
  approvals: CircleCheck,
  billing: CreditCard,
  invoices: FileText,
}

/**
 * The Plan & billing group: the plan section for anyone on the plans, read
 * from the subscription the app shell already holds. Anyone else has no plan
 * page; `/billing` sends them on (the Stripe portal, or Connections), but
 * only once a fresh read agrees: `/billing` reads fresh too, and acting on a
 * stale cached copy sent people back and forth between the two.
 */
function BillingPanel() {
  const router = useRouter()
  const { subscription, loading, refreshSubscription } = useSubscriptionContext()
  const onPlans = hasPlanPage(subscription)
  const checking = useRef(false)
  useEffect(() => {
    if (loading || !subscription || onPlans || checking.current) return
    checking.current = true
    void shouldLeavePlanSection(subscription, refreshSubscription).then((leave) => {
      if (leave) router.replace('/billing')
      else checking.current = false
    })
  }, [loading, subscription, onPlans, refreshSubscription, router])
  if (!onPlans || !subscription?.plans) return <BrandedLoading />
  return <PlanBillingSection initial={subscription.plans} />
}

/** Whether /billing has a page for this person, as the user menu decides it. */
function useShowsBilling(): boolean {
  const { subscription } = useSubscriptionContext()
  return hasBillingToManage(subscription) || hasPlanPage(subscription)
}

/** Invoices (#3321): anyone who has been a Stripe customer, whatever the plan now. */
function useShowsInvoices(): boolean {
  const { subscription } = useSubscriptionContext()
  return Boolean(subscription?.stripeCustomerId)
}

function SubNav({
  workspaceId,
  active,
  counts,
  workspaceName,
  workspaceLogo,
}: {
  workspaceId: string
  active: SettingsSection
  counts: Partial<Record<SettingsSection, number>>
  workspaceName: string
  workspaceLogo?: string
}) {
  const t = useTranslations('settings.page')
  const showsBilling = useShowsBilling()
  const showsInvoices = useShowsInvoices()
  const { subscription } = useSubscriptionContext()
  const planPage = hasPlanPage(subscription)

  const row =(section: SettingsSection, label: string, mark?: React.ReactNode, tag?: string | null) => {
    const isActive = section === active
    const Icon = ICONS[section]
    return (
      <Link
        key={section}
        href={settingsHref(workspaceId, section) as never}
        scroll={false}
        replace
        aria-current={isActive ? 'page' : undefined}
        className={cn(
          'flex items-center gap-2.5 h-8 px-2.5 rounded-[6px] border transition-colors',
          isActive ? 'bg-white border-rule' : 'border-transparent hover:bg-ink/[0.03]',
        )}
      >
        {mark ?? (
          <Icon aria-hidden className={cn('w-[15px] h-[15px] shrink-0', isActive ? 'text-flame' : 'text-ink-muted')} strokeWidth={1.75} />
        )}
        <span className={cn('flex-1 min-w-0 truncate font-sans text-[13.5px]', isActive ? 'font-medium text-ink' : 'text-ink-soft')}>
          {label}
        </span>
        {counts[section] !== undefined && (
          <span className="font-mono text-[11px] text-ink-warm tabular-nums">{counts[section]}</span>
        )}
        {tag && (
          <span className="shrink-0 font-mono text-[9.5px] uppercase tracking-[0.12em] text-ink-warm">{tag}</span>
        )}
      </Link>
    )
  }

  return (
    <nav aria-label={t('title')} className="hidden md:flex w-[212px] shrink-0 sticky top-6 self-start flex-col gap-0.5">
      <GroupLabel className="px-2.5 pb-1.5">{t('groupYou')}</GroupLabel>
      {YOU_SECTIONS.map((s) => row(s, t(`nav.${s}`)))}
      <GroupLabel className="px-2.5 pt-4 pb-1.5">{t('groupWorkspace')}</GroupLabel>
      {row('workspace', workspaceName, <WorkspaceLogo name={workspaceName} logoUrl={workspaceLogo} className="w-4 h-4 rounded-[3px] text-[9px]" />)}
      {row('members', t('nav.members'))}
      {row('approvals', t('nav.approvals'))}
      {(planPage || showsBilling || showsInvoices) && (
        <GroupLabel className="px-2.5 pt-4 pb-1.5">{t('groupPlan')}</GroupLabel>
      )}
      {planPage ? (
        // No plan tag here: it cut "Plan & billing" short, and the section says the plan.
        row('billing', t('nav.billing'))
      ) : showsBilling && (
        // Off the plans: the Stripe portal, through /billing.
        <Link
          href="/billing"
          className="flex items-center gap-2.5 h-8 px-2.5 rounded-[6px] border border-transparent hover:bg-ink/[0.03] transition-colors"
        >
          <CreditCard aria-hidden className="w-[15px] h-[15px] shrink-0 text-ink-muted" strokeWidth={1.75} />
          <span className="flex-1 min-w-0 truncate font-sans text-[13.5px] text-ink-soft">{t('nav.billing')}</span>
          <ArrowUpRight aria-hidden className="w-3.5 h-3.5 text-ink-warm" />
        </Link>
      )}
      {showsInvoices && row('invoices', t('nav.invoices'))}
      <p className="px-2.5 pt-6 font-sans text-[12px] leading-[17px] text-ink-muted">
        {t('navNote', { workspace: workspaceName })}
      </p>
    </nav>
  )
}

/** The phone's Settings: who you are, then one row per section (zvOfg). */
function MobileIndex({
  workspaceId,
  prefsOn,
  membersCount,
}: {
  workspaceId: string
  prefsOn: number | null
  membersCount: number | null
}) {
  const t = useTranslations('settings.page')
  const tNav = useTranslations('navigation')
  const tCookies = useTranslations('cookieConsent')
  const locale = useLocale()
  const router = useRouter()
  const { user, userProfile, logout } = useAuth()
  const { currentWorkspace } = useWorkspace()
  const plan = usePlanName()
  const showsBilling = useShowsBilling()
  const showsInvoices = useShowsInvoices()
  const { subscription } = useSubscriptionContext()
  const [signingOut, setSigningOut] = useState(false)
  if (!user || !currentWorkspace) return null

  const name = userProfile?.displayName || user.displayName || user.email || ''
  const photo = userProfile?.photoURL || user.photoURL || ''
  const zone = currentWorkspace.settings?.defaultPostingSchedule?.timezone || resolveLocalZone()

  const signOut = async () => {
    if (signingOut) return
    setSigningOut(true)
    try {
      await logout()
    } catch {
      // error-reporting: log-only — navigating home regardless; the session is
      // cleared server-side on the next request.
    } finally {
      router.push('/')
    }
  }

  const rowClass = 'flex items-center gap-3 h-[46px] px-4 font-sans text-[14.5px] text-ink'
  const value = (text: string | null | undefined, mono = false) =>
    text ? (
      <span className={cn('shrink-0 truncate max-w-[45%]', mono ? 'font-mono text-[10px] uppercase tracking-[0.12em] text-ink-warm' : 'font-sans text-[13.5px] text-ink-muted')}>
        {text}
      </span>
    ) : null
  const link = (section: SettingsSection, icon: React.ReactNode, label: string, trailing?: React.ReactNode) => (
    <Link key={section} href={settingsHref(workspaceId, section) as never} className={rowClass}>
      {icon}
      <span className="flex-1 min-w-0 truncate">{label}</span>
      {trailing}
      <ChevronRight className="w-4 h-4 shrink-0 text-ink-warm" aria-hidden />
    </Link>
  )
  const iconClass = 'w-[17px] h-[17px] shrink-0 text-ink-soft'

  return (
    <div className="flex flex-col gap-2 px-4 pt-5 pb-10">
      <h1 className="font-ibm-plex text-[24px] font-light tracking-[-0.4px] text-ink">{t('title')}</h1>
      <div className="flex items-center gap-3 pt-1 pb-3">
        {photo ? (
          <Image src={photo} alt="" width={44} height={44} unoptimized className="w-11 h-11 rounded-full object-cover" />
        ) : (
          <InitialsDisc initials={getInitials(name)} className="w-11 h-11 text-[13px]" />
        )}
        <span className="min-w-0 flex flex-col">
          <span className="font-ibm-plex text-[20px] font-light text-ink truncate">{name}</span>
          {user.email && user.email !== name && (
            <span className="font-mono text-[11px] text-ink-warm truncate">{user.email}</span>
          )}
        </span>
      </div>

      <GroupLabel>{t('groupYou')}</GroupLabel>
      <div className="flex flex-col bg-white border border-rule rounded-[8px] divide-y divide-rule">
        {link('profile', <User className={iconClass} aria-hidden />, t('nav.profile'), value(userProfile?.role))}
        {link('language', <Globe className={iconClass} aria-hidden />, t('nav.language'), value(localeConfig[locale as keyof typeof localeConfig]?.label))}
        {link('notifications', <Bell className={iconClass} aria-hidden />, t('nav.notifications'), value(prefsOn === null ? null : t('notifications.onCount', { count: prefsOn }).toLowerCase()))}
        {link('privacy', <Shield className={iconClass} aria-hidden />, t('nav.privacy'))}
        {link('apps', <Plug className={iconClass} aria-hidden />, t('nav.apps'))}
        {link('security', <LockKeyhole className={iconClass} aria-hidden />, t('nav.security'))}
      </div>

      <GroupLabel className="pt-2">{t('groupWorkspace')}</GroupLabel>
      <div className="flex flex-col bg-white border border-rule rounded-[8px] divide-y divide-rule">
        {link(
          'workspace',
          <WorkspaceLogo name={currentWorkspace.name} logoUrl={currentWorkspace.logoUrl} className="w-[18px] h-[18px] rounded-[4px] text-[10px]" />,
          currentWorkspace.name,
          value(zone),
        )}
        {link('members', <Users className={iconClass} aria-hidden />, t('nav.members'), value(membersCount === null ? null : t('seatsShort', { used: membersCount, max: MAX_WORKSPACE_SEATS })))}
        {link('approvals', <CircleCheck className={iconClass} aria-hidden />, t('nav.approvals'), value(t('approvalsTag'), true))}
      </div>

      <GroupLabel className="pt-2">{t('groupPlan')}</GroupLabel>
      <div className="flex flex-col bg-white border border-rule rounded-[8px] divide-y divide-rule">
        {hasPlanPage(subscription) ? (
          link('billing', <CreditCard className={iconClass} aria-hidden />, t('nav.billing'), value(plan, true))
        ) : showsBilling && (
          <Link href="/billing" className={rowClass}>
            <CreditCard className={iconClass} aria-hidden />
            <span className="flex-1 min-w-0 truncate">{t('nav.billing')}</span>
            {value(plan, true)}
            <ArrowUpRight className="w-4 h-4 shrink-0 text-ink-warm" aria-hidden />
          </Link>
        )}
        {showsInvoices && link('invoices', <FileText className={iconClass} aria-hidden />, t('nav.invoices'))}
        <button type="button" onClick={() => reopenCookieSettings()} className={cn(rowClass, 'text-left')}>
          <Cookie className={iconClass} aria-hidden />
          <span className="flex-1 min-w-0 truncate">{tCookies('settings')}</span>
          <ChevronRight className="w-4 h-4 shrink-0 text-ink-warm" aria-hidden />
        </button>
      </div>

      <button
        type="button"
        onClick={() => void signOut()}
        disabled={signingOut}
        className="mt-3 flex items-center justify-center gap-2 h-[46px] bg-white border border-rule rounded-[8px] font-sans text-[14.5px] text-danger disabled:opacity-60"
      >
        <LogOut className="w-4 h-4" aria-hidden />
        {signingOut ? tNav('loggingOut') : tNav('signOut')}
      </button>
    </div>
  )
}
