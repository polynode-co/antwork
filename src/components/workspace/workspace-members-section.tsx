'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import { Loader2, Mail, Send } from 'lucide-react'
import { toast } from 'sonner'
import { useLocale, useTranslations } from 'next-intl'
import { useRouter } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { flatButtonClass } from '@/components/ui/flat-button'
import { SettingsSection } from '@/components/settings/settings-ui'
import { reportHandledError } from '@/lib/error-reporting'
import { ApiResponseError, apiResponseError, reportClientFailure } from '@/lib/client-failure'
import { MAX_WORKSPACE_SEATS } from '@/lib/workspaces/seat-limit'
import { cn, getInitials } from '@/lib/utils'
import { can, type MemberRole, type WorkspaceRole } from '@/lib/workspace-roles'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'

interface Member {
  uid: string
  name: string | null
  email: string | null
  photoUrl: string | null
  isOwner: boolean
  role?: WorkspaceRole
  joinedAt?: string | null
}

interface PendingInvite {
  id: string
  email: string
  role?: MemberRole
  /** When the email last went out: creation or the latest resend. */
  sentAt?: string | null
}

export interface WorkspaceMembersView {
  members: Member[] | null
  invites: PendingInvite[]
  rolesOn: boolean
  viewerRole: WorkspaceRole | null
  reload: () => Promise<void>
}

const INVITE_ERRORS = [
  'invalid_email',
  'already_member',
  'seats_full',
  'rate_limited',
  'email_failed',
  'teammates_require_upgrade',
  'forbidden',
  'invalid_role',
] as const
const ROLE_ERRORS = ['forbidden', 'invalid_role', 'roles_require_agency'] as const

const SELECT_CLASS =
  'h-7 px-2 bg-white border border-rule-strong rounded-[6px] font-sans text-[12px] font-medium text-ink-soft focus:outline-none focus:border-ink transition-colors disabled:opacity-50'

const dangerButton = flatButtonClass('neutral', 'xs', 'text-danger hover:border-danger hover:bg-[#FDF2F2]')

/**
 * The workspace's members and live invites, read once for the Settings page:
 * the sub-nav shows the count and the section lists them.
 */
export function useWorkspaceMembers(): WorkspaceMembersView {
  const t = useTranslations('settings.workspace.members')
  const { user } = useAuth()
  const { currentWorkspace } = useWorkspace()
  const workspaceId = currentWorkspace?.id
  const [data, setData] = useState<{
    workspaceId: string
    members: Member[]
    invites: PendingInvite[]
    rolesOn: boolean
    viewerRole: WorkspaceRole | null
  } | null>(null)

  const reload = useCallback(async () => {
    if (!workspaceId || !user) return
    try {
      const res = await fetch(`/api/workspace/${workspaceId}/members`, {
        headers: { Authorization: `Bearer ${await user.getIdToken()}` },
      })
      if (!res.ok) throw await apiResponseError(res, `members ${res.status}`)
      const body = (await res.json()) as {
        members: Member[]
        invites: PendingInvite[]
        rolesOn?: boolean
        viewerRole?: WorkspaceRole
      }
      setData({
        workspaceId,
        members: body.members,
        invites: body.invites,
        rolesOn: body.rolesOn === true,
        viewerRole: body.viewerRole ?? null,
      })
    } catch (error) {
      // A 404 is the workspace deleted under this open page: not ours to fix.
      reportClientFailure(error, 'workspace_members.load')
      if (!(error instanceof ApiResponseError && error.status === 404)) toast.error(t('loadError'))
    }
  }, [workspaceId, user, t])

  useEffect(() => {
    void reload()
  }, [reload])

  // A switch of workspace shows nothing until its own list arrives.
  const current = data && data.workspaceId === workspaceId ? data : null
  return {
    members: current?.members ?? null,
    invites: current?.invites ?? [],
    rolesOn: current?.rolesOn ?? false,
    viewerRole: current?.viewerRole ?? null,
    reload,
  }
}

/** "3 Mar 2026" from an ISO date, or null. */
function day(iso: string | null | undefined, locale: string): string | null {
  if (!iso) return null
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? null : new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(d)
}

/** "2 days ago", in the reader's language. */
function ago(iso: string, locale: string, now: number): string {
  const seconds = Math.round((Date.parse(iso) - now) / 1000)
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  const abs = Math.abs(seconds)
  if (abs < 3600) return rtf.format(Math.round(seconds / 60), 'minute')
  if (abs < 86_400) return rtf.format(Math.round(seconds / 3600), 'hour')
  return rtf.format(Math.round(seconds / 86_400), 'day')
}

/**
 * Settings · Members (antwork.pen j7zyel): a table of who is in the workspace
 * and who is invited, with the invite field as its last row. Members are free
 * and the owner pays (`lib/workspaces/invites.ts`), so only the owner removes
 * someone; anyone can leave. On Agency (`rolesOn`) members are admins or
 * editors (`lib/workspace-roles.ts`): the owner and admins invite, revoke and
 * pick roles, and editors see the list only. Elsewhere anyone can invite.
 *
 * `focusInvite` is the switcher's "Invite members": the email field takes
 * focus once the list has loaded.
 */
export function WorkspaceMembersSection({ data, focusInvite = false }: { data: WorkspaceMembersView; focusInvite?: boolean }) {
  const t = useTranslations('settings.workspace.members')
  const tp = useTranslations('settings.page.members')
  const locale = useLocale()
  const router = useRouter()
  const { user } = useAuth()
  const { currentWorkspace, workspaces, setCurrentWorkspace, refreshData } = useWorkspace()
  const workspaceId = currentWorkspace?.id
  const { members, invites, rolesOn, viewerRole, reload } = data

  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<Member | null>(null)
  const [inviteRole, setInviteRole] = useState<MemberRole>('editor')
  const [now] = useState(() => Date.now())
  const inputRef = useRef<HTMLInputElement>(null)

  const canInvite = !!viewerRole && can(viewerRole, 'invite', rolesOn)
  useEffect(() => {
    if (focusInvite && canInvite) inputRef.current?.focus()
  }, [focusInvite, canInvite])

  const call = useCallback(
    async (path: string, init?: RequestInit) => {
      if (!user) throw new Error('signed out')
      return fetch(path, {
        ...init,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
      })
    },
    [user],
  )

  const viewerIsOwner = !!members?.some((m) => m.uid === user?.uid && m.isOwner)
  const owner = members?.find((m) => m.isOwner)
  const canSetRoles = rolesOn && !!viewerRole && can(viewerRole, 'set_role', rolesOn)
  const roleName = (role: WorkspaceRole | undefined) => (role === 'admin' ? t('roleAdmin') : t('roleEditor'))

  const sendInvite = async (address: string, resend = false) => {
    if (!workspaceId || !address.trim()) return
    setBusy(resend ? `resend:${address}` : 'invite')
    try {
      const res = await call(`/api/workspace/${workspaceId}/invites`, {
        method: 'POST',
        body: JSON.stringify({ email: address.trim(), locale, ...(canSetRoles && !resend ? { role: inviteRole } : {}) }),
      })
      if (!res.ok) {
        const code = ((await res.json().catch(() => {
          // error-reporting: log-only — an unreadable refusal is worded generically
          return {}
        })) as { code?: string }).code
        toast.error(t(`errors.${INVITE_ERRORS.includes(code as never) ? code : 'generic'}`))
        return
      }
      toast.success(resend ? t('resent', { email: address.trim() }) : t('inviteSent', { email: address.trim() }))
      if (!resend) {
        setEmail('')
        setInviteRole('editor')
      }
      await reload()
    } catch (error) {
      reportHandledError(error, 'workspace_members.invite')
      toast.error(t('errors.generic'))
    } finally {
      setBusy(null)
    }
  }

  const revoke = async (invite: PendingInvite) => {
    if (!workspaceId) return
    setBusy(`revoke:${invite.id}`)
    try {
      const res = await call(`/api/workspace/${workspaceId}/invites/${invite.id}`, { method: 'DELETE' })
      if (!res.ok) throw new Error(`revoke ${res.status}`)
      toast.success(t('revoked'))
      await reload()
    } catch (error) {
      reportHandledError(error, 'workspace_members.revoke')
      toast.error(t('errors.generic'))
    } finally {
      setBusy(null)
    }
  }

  const remove = async (member: Member) => {
    if (!workspaceId || !currentWorkspace) return
    const leaving = member.uid === user?.uid
    setBusy(`remove:${member.uid}`)
    try {
      const res = await call(`/api/workspace/${workspaceId}/members/${member.uid}`, { method: 'DELETE' })
      if (!res.ok) throw new Error(`remove ${res.status}`)
      setConfirm(null)
      if (leaving) {
        toast.success(t('left', { workspace: currentWorkspace.name }))
        const next = workspaces.find((ws) => ws.id !== workspaceId) ?? null
        await setCurrentWorkspace(next)
        await refreshData()
        router.push(next ? `/workspace/${next.id}/home` : '/home')
        return
      }
      toast.success(t('removed', { name: member.name || member.email || '' }))
      await reload()
    } catch (error) {
      reportHandledError(error, 'workspace_members.remove')
      toast.error(t('errors.generic'))
    } finally {
      setBusy(null)
    }
  }

  const changeRole = async (member: Member, role: MemberRole) => {
    if (!workspaceId || role === member.role) return
    setBusy(`role:${member.uid}`)
    try {
      const res = await call(`/api/workspace/${workspaceId}/members/${member.uid}`, {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      })
      if (!res.ok) {
        const code = ((await res.json().catch(() => {
          // error-reporting: log-only — an unreadable refusal is worded generically
          return {}
        })) as { code?: string }).code
        toast.error(t(`errors.${ROLE_ERRORS.includes(code as never) ? code : 'generic'}`))
        return
      }
      toast.success(t('roleChanged', { name: member.name || member.email || '' }))
      await reload()
    } catch (error) {
      reportHandledError(error, 'workspace_members.set_role')
      toast.error(t('errors.generic'))
    } finally {
      setBusy(null)
    }
  }

  if (!currentWorkspace) return null

  const seatsUsed = (members?.length ?? 0) + invites.length
  const help =
    viewerIsOwner || !owner
      ? t('helpOwner')
      : rolesOn && viewerRole === 'editor'
        ? t('helpEditor', { owner: owner.name || owner.email || '' })
        : t('helpMember', { owner: owner.name || owner.email || '' })

  return (
    <SettingsSection
      id="members"
      title={t('heading')}
      tag={members ? tp('seats', { used: seatsUsed, max: MAX_WORKSPACE_SEATS }) : undefined}
      description={help}
    >
      <div className="flex flex-col bg-white border border-rule rounded-[6px] overflow-hidden">
        <div className="hidden md:grid grid-cols-[minmax(0,1fr)_150px_110px_150px] items-center gap-3 px-4 h-9 bg-band border-b border-rule font-mono text-[9.5px] uppercase tracking-[0.14em] text-ink-warm">
          <span>{tp('colMember')}</span>
          <span>{tp('colStatus')}</span>
          <span>{tp('colSince')}</span>
          <span />
        </div>
        <ul className="flex flex-col divide-y divide-rule">
          {members === null && (
            <li className="flex items-center justify-center py-5">
              <Loader2 className="w-4 h-4 animate-spin text-ink-muted" aria-hidden />
            </li>
          )}
          {members?.map((member) => {
            const isYou = member.uid === user?.uid
            const label = member.name || member.email || member.uid
            const since = day(member.isOwner ? member.joinedAt ?? toIso(currentWorkspace.createdAt) : member.joinedAt, locale)
            return (
              <li
                key={member.uid}
                className="grid grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,1fr)_150px_110px_150px] items-center gap-x-3 gap-y-1.5 px-4 py-2.5"
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  {member.photoUrl ? (
                    <Image src={member.photoUrl} alt="" width={26} height={26} unoptimized className="w-[26px] h-[26px] rounded-full object-cover shrink-0" />
                  ) : (
                    <span className="w-[26px] h-[26px] shrink-0 inline-flex items-center justify-center rounded-full bg-flame-tint border border-flame/20 font-mono text-[9px] font-semibold text-flame">
                      {getInitials(label)}
                    </span>
                  )}
                  <span className="min-w-0 flex flex-col">
                    <span className="font-sans text-[13.5px] font-medium text-ink truncate">{label}</span>
                    {member.name && member.email && (
                      <span className="font-sans text-[12px] text-ink-muted truncate">{member.email}</span>
                    )}
                  </span>
                </span>
                <span className="flex items-center gap-1.5 min-w-0 font-sans text-[12.5px]">
                  {member.isOwner ? (
                    <span className="inline-flex items-center gap-1.5 text-ink">
                      <span className="w-[5px] h-[5px] rounded-full bg-ink shrink-0" aria-hidden />
                      {isYou ? `${t('owner')} · ${t('you').toLowerCase()}` : t('owner')}
                    </span>
                  ) : rolesOn && canSetRoles && !isYou ? (
                    <select
                      value={member.role === 'admin' ? 'admin' : 'editor'}
                      onChange={(e) => void changeRole(member, e.target.value as MemberRole)}
                      disabled={!!busy}
                      aria-label={t('roleLabel')}
                      className={SELECT_CLASS}
                    >
                      <option value="admin">{t('roleAdmin')}</option>
                      <option value="editor">{t('roleEditor')}</option>
                    </select>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-ok">
                      <span className="w-[5px] h-[5px] rounded-full bg-ok shrink-0" aria-hidden />
                      {rolesOn ? roleName(member.role) : tp('statusMember')}
                      {isYou && <span className="text-ink-muted"> · {t('you').toLowerCase()}</span>}
                    </span>
                  )}
                </span>
                <span className="hidden md:block font-mono text-[11.5px] text-ink-soft tabular-nums">{since ?? '–'}</span>
                <span className="col-span-2 md:col-span-1 flex md:justify-end gap-1.5">
                  {!member.isOwner && (viewerIsOwner || isYou) && (
                    <button type="button" onClick={() => setConfirm(member)} disabled={!!busy} className={dangerButton}>
                      {isYou ? t('leave') : t('remove')}
                    </button>
                  )}
                </span>
              </li>
            )
          })}
          {invites.map((invite) => (
            <li
              key={invite.id}
              className="grid grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,1fr)_150px_110px_150px] items-center gap-x-3 gap-y-1.5 px-4 py-2.5"
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <span className="w-[26px] h-[26px] shrink-0 inline-flex items-center justify-center rounded-full border border-dashed border-rule-strong font-mono text-[9px] text-ink-muted">
                  {getInitials(invite.email.split('@')[0] || invite.email)}
                </span>
                <span className="min-w-0 flex flex-col">
                  <span className="font-sans text-[13.5px] font-medium text-ink truncate">{invite.email}</span>
                  {invite.sentAt && (
                    <span className="font-sans text-[12px] text-ink-muted truncate">
                      {tp('inviteSentAgo', { ago: ago(invite.sentAt, locale, now) })}
                    </span>
                  )}
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5 font-sans text-[12.5px] text-ink">
                <span className="w-[5px] h-[5px] rounded-full bg-ink-warm shrink-0" aria-hidden />
                {rolesOn ? `${t('invited')} · ${roleName(invite.role)}` : t('invited')}
              </span>
              <span className="hidden md:block font-mono text-[11.5px] text-ink-soft">–</span>
              <span className="col-span-2 md:col-span-1 flex md:justify-end gap-1.5">
                {canInvite && (
                  <>
                    <button type="button" onClick={() => void sendInvite(invite.email, true)} disabled={!!busy} className={flatButtonClass('neutral', 'xs')}>
                      {t('resend')}
                    </button>
                    <button type="button" onClick={() => void revoke(invite)} disabled={!!busy} className={dangerButton}>
                      {t('revoke')}
                    </button>
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
        {canInvite && (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void sendInvite(email)
            }}
            className="flex items-center gap-2 px-4 py-3 border-t border-rule"
          >
            <span
              className={cn(
                'flex-1 min-w-0 h-[34px] flex items-center gap-2 px-3 bg-white border border-rule-strong rounded-[6px] focus-within:border-ink transition-colors',
                busy && 'opacity-50',
              )}
            >
              <Mail className="w-3.5 h-3.5 shrink-0 text-ink-warm" aria-hidden />
              <input
                ref={inputRef}
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={t('invitePlaceholder')}
                aria-label={t('invitePlaceholder')}
                disabled={!!busy}
                className="flex-1 min-w-0 bg-transparent font-sans text-[13.5px] text-ink placeholder:text-ink-faint outline-none"
              />
            </span>
            {canSetRoles && (
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value === 'admin' ? 'admin' : 'editor')}
                disabled={!!busy}
                aria-label={t('inviteRoleLabel')}
                className={cn(SELECT_CLASS, 'h-[34px]')}
              >
                <option value="editor">{t('roleEditor')}</option>
                <option value="admin">{t('roleAdmin')}</option>
              </select>
            )}
            <button type="submit" disabled={!!busy || !email.trim()} className={flatButtonClass('neutral', 'sm', 'h-[34px]')}>
              {busy === 'invite' ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden /> : <Send className="w-3.5 h-3.5" aria-hidden />}
              {busy === 'invite' ? t('inviting') : t('inviteButton')}
            </button>
          </form>
        )}
      </div>

      <AlertDialog open={!!confirm} onOpenChange={(open) => !busy && !open && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirm?.uid === user?.uid
                ? t('leaveTitle', { workspace: currentWorkspace.name })
                : t('removeTitle', { name: confirm?.name || confirm?.email || '' })}
            </AlertDialogTitle>
            <AlertDialogDescription>{confirm?.uid === user?.uid ? t('leaveBody') : t('removeBody')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={!!busy}>{t('cancel')}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={(e) => {
                e.preventDefault()
                if (confirm) void remove(confirm)
              }}
              disabled={!!busy}
            >
              {confirm?.uid === user?.uid ? t('leave') : t('remove')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsSection>
  )
}

function toIso(value: unknown): string | null {
  if (!value) return null
  const d = value instanceof Date ? value : new Date(value as string)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}
