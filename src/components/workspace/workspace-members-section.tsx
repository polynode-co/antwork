'use client'

import { useCallback, useEffect, useState } from 'react'
import Image from 'next/image'
import { Loader2, Mail, UserPlus } from 'lucide-react'
import { toast } from 'sonner'
import { useLocale, useTranslations } from 'next-intl'
import { useRouter } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { reportHandledError } from '@/lib/error-reporting'
import { ApiResponseError, apiResponseError, reportClientFailure } from '@/lib/client-failure'
import { cn } from '@/lib/utils'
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
}

interface PendingInvite {
  id: string
  email: string
  role?: MemberRole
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
  'shrink-0 px-2 py-[5px] bg-paper border-[1.5px] border-[#D8D3C9] rounded-[4px] font-sans text-[12px] font-semibold text-ink-soft focus:outline-none focus:border-ink transition-colors disabled:opacity-50'

/**
 * Who is in the workspace, and inviting more. Members are free and the owner
 * pays (`lib/workspaces/invites.ts`), so the owner is the only one who can
 * remove someone; anyone can leave. On Agency (`rolesOn`) members are admins
 * or editors (`lib/workspace-roles.ts`): the owner and admins invite, revoke
 * and pick each member's role, and editors see the list only. Elsewhere
 * anyone can invite or revoke, and no role is shown.
 *
 * Part of `WorkspaceIdentityModal`, for every workspace.
 */
export function WorkspaceMembersSection() {
  const t = useTranslations('settings.workspace.members')
  const locale = useLocale()
  const router = useRouter()
  const { user } = useAuth()
  const { currentWorkspace, workspaces, setCurrentWorkspace, refreshData } = useWorkspace()
  const workspaceId = currentWorkspace?.id

  const [members, setMembers] = useState<Member[] | null>(null)
  const [invites, setInvites] = useState<PendingInvite[]>([])
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<Member | null>(null)
  const [rolesOn, setRolesOn] = useState(false)
  const [viewerRole, setViewerRole] = useState<WorkspaceRole | null>(null)
  const [inviteRole, setInviteRole] = useState<MemberRole>('editor')

  const call = useCallback(
    async (path: string, init?: RequestInit) => {
      if (!user) throw new Error('signed out')
      return fetch(path, {
        ...init,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
      })
    },
    [user]
  )

  const load = useCallback(async () => {
    if (!workspaceId) return
    try {
      const res = await call(`/api/workspace/${workspaceId}/members`)
      if (!res.ok) throw await apiResponseError(res, `members ${res.status}`)
      const body = (await res.json()) as {
        members: Member[]
        invites: PendingInvite[]
        rolesOn?: boolean
        viewerRole?: WorkspaceRole
      }
      setMembers(body.members)
      setInvites(body.invites)
      setRolesOn(body.rolesOn === true)
      setViewerRole(body.viewerRole ?? null)
    } catch (error) {
      // A 404 is the workspace deleted under this open page: not ours to fix.
      reportClientFailure(error, 'workspace_members.load')
      if (!(error instanceof ApiResponseError && error.status === 404)) toast.error(t('loadError'))
    }
  }, [call, workspaceId, t])

  useEffect(() => {
    void load()
  }, [load])

  const viewerIsOwner = !!members?.some((m) => m.uid === user?.uid && m.isOwner)
  const owner = members?.find((m) => m.isOwner)
  // Before the list loads nothing is offered; after, the same `can` the routes use.
  const canInvite = !!viewerRole && can(viewerRole, 'invite', rolesOn)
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
      await load()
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
      await load()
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
        router.push(next ? `/workspace/${next.id}/analytics` : '/home')
        return
      }
      toast.success(t('removed', { name: member.name || member.email || '' }))
      await load()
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
      await load()
    } catch (error) {
      reportHandledError(error, 'workspace_members.set_role')
      toast.error(t('errors.generic'))
    } finally {
      setBusy(null)
    }
  }

  if (!currentWorkspace) return null

  return (
    <div className="flex flex-col gap-[11px]">
      <div className="flex flex-col gap-1">
        <span className="font-sans text-[13px] font-semibold text-ink">{t('heading')}</span>
        <span className="font-sans text-[12px] leading-[17px] text-ink-muted">
          {viewerIsOwner || !owner
            ? t('helpOwner')
            : rolesOn && viewerRole === 'editor'
              ? t('helpEditor', { owner: owner.name || owner.email || '' })
              : t('helpMember', { owner: owner.name || owner.email || '' })}
        </span>
      </div>

      <ul className="flex flex-col border-[1.5px] border-[#D8D3C9] rounded-[4px] divide-y divide-rule">
        {members === null && (
          <li className="flex items-center justify-center py-4">
            <Loader2 className="w-4 h-4 animate-spin text-ink-muted" />
          </li>
        )}
        {members?.map((member) => {
          const isYou = member.uid === user?.uid
          const label = member.name || member.email || member.uid
          return (
            <li key={member.uid} className="flex items-center gap-[11px] px-[13px] py-[10px]">
              <span className="w-7 h-7 shrink-0 flex items-center justify-center overflow-hidden rounded-full bg-band">
                {member.photoUrl ? (
                  <Image src={member.photoUrl} alt="" width={28} height={28} className="h-full w-full object-cover" unoptimized />
                ) : (
                  <span className="font-ibm-plex text-[11px] font-bold text-ink-soft">{label.charAt(0).toUpperCase()}</span>
                )}
              </span>
              <span className="flex-1 min-w-0 flex flex-col">
                <span className="font-sans text-[13px] text-ink truncate">
                  {label}
                  {isYou && <span className="text-ink-muted"> · {t('you')}</span>}
                </span>
                {member.name && member.email && (
                  <span className="font-sans text-[11.5px] text-ink-muted truncate">{member.email}</span>
                )}
              </span>
              {!member.isOwner && rolesOn && (
                canSetRoles && !isYou ? (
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
                  <span className="shrink-0 font-mono text-[10px] uppercase tracking-[0.08em] text-ink-muted">
                    {roleName(member.role)}
                  </span>
                )
              )}
              {member.isOwner ? (
                <span className="shrink-0 px-[7px] py-[2px] bg-band rounded-[3px] font-mono text-[10px] uppercase tracking-[0.08em] text-ink-soft">
                  {t('owner')}
                </span>
              ) : (viewerIsOwner || isYou) ? (
                <button
                  type="button"
                  onClick={() => setConfirm(member)}
                  disabled={!!busy}
                  className="shrink-0 px-3 py-[6px] bg-paper border-[1.5px] border-[#D8D3C9] rounded-[4px] font-sans text-[12px] font-semibold text-ink-soft hover:border-danger hover:text-danger transition-colors disabled:opacity-50"
                >
                  {isYou ? t('leave') : t('remove')}
                </button>
              ) : null}
            </li>
          )
        })}
        {invites.map((invite) => (
          <li key={invite.id} className="flex items-center gap-[11px] px-[13px] py-[10px]">
            <span className="w-7 h-7 shrink-0 flex items-center justify-center rounded-full border-[1.5px] border-dashed border-[#D8D3C9]">
              <Mail className="w-3.5 h-3.5 text-ink-muted" />
            </span>
            <span className="flex-1 min-w-0 font-sans text-[13px] text-ink-soft truncate">{invite.email}</span>
            <span className="shrink-0 font-mono text-[10px] uppercase tracking-[0.08em] text-ink-muted">
              {rolesOn ? `${t('invited')} · ${roleName(invite.role)}` : t('invited')}
            </span>
            {canInvite && (
              <>
                <button
                  type="button"
                  onClick={() => sendInvite(invite.email, true)}
                  disabled={!!busy}
                  className="shrink-0 font-sans text-[12px] font-semibold text-ink-soft hover:text-ink disabled:opacity-50"
                >
                  {t('resend')}
                </button>
                <button
                  type="button"
                  onClick={() => revoke(invite)}
                  disabled={!!busy}
                  className="shrink-0 font-sans text-[12px] font-semibold text-ink-soft hover:text-danger disabled:opacity-50"
                >
                  {t('revoke')}
                </button>
              </>
            )}
          </li>
        ))}
      </ul>

      {canInvite && (
        <div className="flex items-center gap-2">
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            onKeyDown={(e) => {
              // The section sits inside the settings form; Enter invites rather
              // than saving the workspace.
              if (e.key === 'Enter') {
                e.preventDefault()
                void sendInvite(email)
              }
            }}
            placeholder={t('invitePlaceholder')}
            aria-label={t('invitePlaceholder')}
            disabled={!!busy}
            className="flex-1 min-w-0 px-[13px] py-[9px] bg-paper border-[1.5px] border-[#D8D3C9] rounded-[4px] font-sans text-[14px] text-ink placeholder:text-ink-faint focus:outline-none focus:border-ink transition-colors disabled:opacity-50"
          />
          {canSetRoles && (
            <select
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value === 'admin' ? 'admin' : 'editor')}
              disabled={!!busy}
              aria-label={t('inviteRoleLabel')}
              className={cn(SELECT_CLASS, 'py-[9px]')}
            >
              <option value="editor">{t('roleEditor')}</option>
              <option value="admin">{t('roleAdmin')}</option>
            </select>
          )}
          <button
            type="button"
            onClick={() => sendInvite(email)}
            disabled={!!busy || !email.trim()}
            className={cn(
              'flex items-center gap-[7px] px-3.5 py-[9px] bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_2px_0_0_theme(colors.lift)]',
              'font-sans text-[12px] font-semibold text-ink hover:bg-band transition-colors disabled:opacity-50'
            )}
          >
            {busy === 'invite' ? <Loader2 className="w-[13px] h-[13px] animate-spin" /> : <UserPlus className="w-[13px] h-[13px]" />}
            {busy === 'invite' ? t('inviting') : t('inviteButton')}
          </button>
        </div>
      )}

      <AlertDialog open={!!confirm} onOpenChange={(open) => !busy && !open && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirm?.uid === user?.uid
                ? t('leaveTitle', { workspace: currentWorkspace.name })
                : t('removeTitle', { name: confirm?.name || confirm?.email || '' })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirm?.uid === user?.uid ? t('leaveBody') : t('removeBody')}
            </AlertDialogDescription>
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
    </div>
  )
}
