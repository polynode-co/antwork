'use client'

import { useCallback, useEffect, useState } from 'react'
import { Link2, Loader2, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { useLocale, useTranslations } from 'next-intl'
import { Link } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { reportHandledError } from '@/lib/error-reporting'
import { cn } from '@/lib/utils'

interface ClientLinkRow {
  id: string
  clientName: string
  clientEmail: string | null
  scopes: Array<'review' | 'connect' | 'report'>
  expiresAt: string
  lastOpenedAt: string | null
  expired: boolean
}

const ERRORS = [
  'invalid_name',
  'invalid_email',
  'too_many',
  'forbidden',
  'client_links_require_agency',
  'expired',
  'unconfigured',
] as const

/** "2h ago", "3 days ago", in the reader's language. */
function ago(iso: string, locale: string, now = Date.now()): string {
  const seconds = Math.round((Date.parse(iso) - now) / 1000)
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style: 'short' })
  const abs = Math.abs(seconds)
  if (abs < 3600) return rtf.format(Math.round(seconds / 60), 'minute')
  if (abs < 86_400) return rtf.format(Math.round(seconds / 3600), 'hour')
  return rtf.format(Math.round(seconds / 86_400), 'day')
}

/**
 * Settings → Client links (Agency): one private link per client, who reviews
 * the posts held for approval and connects their own accounts with no Antwork
 * login (`lib/client-links/`). Owners and admins make, copy and revoke them;
 * a new link is made inline, no modal.
 *
 * Hidden for an editor on Agency (the list answers 403). Off Agency it is one
 * line pointing at the plan (402 `client_links_require_agency`).
 *
 * Part of `WorkspaceIdentityModal`, beside the members section.
 */
export function ClientLinksSection() {
  const t = useTranslations('settings.workspace.clientLinks')
  const locale = useLocale()
  const { user } = useAuth()
  const { currentWorkspace } = useWorkspace()
  const workspaceId = currentWorkspace?.id

  const [state, setState] = useState<'loading' | 'ready' | 'upgrade' | 'hidden'>('loading')
  const [links, setLinks] = useState<ClientLinkRow[]>([])
  const [busy, setBusy] = useState<string | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [canConnect, setCanConnect] = useState(true)
  // On for every new link: the section only shows on Agency, where reports are included.
  const [monthlyReport, setMonthlyReport] = useState(true)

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

  const refusal = async (res: Response) => {
    const code = ((await res.json().catch(() => {
      // error-reporting: log-only — an unreadable refusal is worded generically
      return {}
    })) as { code?: string }).code
    toast.error(t(`errors.${ERRORS.includes(code as never) ? code : 'generic'}`))
  }

  const load = useCallback(async () => {
    if (!workspaceId || !user) return
    try {
      const res = await call(`/api/workspace/${workspaceId}/client-links`)
      if (res.status === 402) return setState('upgrade')
      if (res.status === 403 || res.status === 404) return setState('hidden')
      if (!res.ok) throw new Error(`client links ${res.status}`)
      const body = (await res.json()) as { links: ClientLinkRow[] }
      setLinks(body.links)
      setState('ready')
    } catch (error) {
      reportHandledError(error, 'client_links.load')
      toast.error(t('loadError'))
      setState('hidden')
    }
  }, [call, workspaceId, user, t])

  useEffect(() => {
    void load()
  }, [load])

  const copy = async (text: string): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // error-reporting: log-only — a browser that refuses the clipboard; the
      // toast says to use Copy link instead
      return false
    }
  }

  const copyLink = async (link: ClientLinkRow) => {
    if (!workspaceId) return
    setBusy(`copy:${link.id}`)
    try {
      const res = await call(`/api/workspace/${workspaceId}/client-links/${link.id}`)
      if (!res.ok) return void (await refusal(res))
      const { url } = (await res.json()) as { url: string }
      if (await copy(url)) toast.success(t('copied'))
      else toast.message(url)
    } catch (error) {
      reportHandledError(error, 'client_links.copy')
      toast.error(t('errors.generic'))
    } finally {
      setBusy(null)
    }
  }

  const revoke = async (link: ClientLinkRow) => {
    if (!workspaceId) return
    setBusy(`revoke:${link.id}`)
    try {
      const res = await call(`/api/workspace/${workspaceId}/client-links/${link.id}`, { method: 'DELETE' })
      if (!res.ok) return void (await refusal(res))
      setLinks((current) => current.filter((l) => l.id !== link.id))
      toast.success(t('revoked'))
    } catch (error) {
      reportHandledError(error, 'client_links.revoke')
      toast.error(t('errors.generic'))
    } finally {
      setBusy(null)
    }
  }

  const create = async () => {
    if (!workspaceId || !name.trim()) return
    setBusy('create')
    try {
      const res = await call(`/api/workspace/${workspaceId}/client-links`, {
        method: 'POST',
        body: JSON.stringify({
          clientName: name.trim(),
          clientEmail: email.trim() || undefined,
          scopes: ['review', ...(canConnect ? ['connect'] : []), ...(monthlyReport ? ['report'] : [])],
          locale,
        }),
      })
      if (!res.ok) return void (await refusal(res))
      const body = (await res.json()) as { link: ClientLinkRow; url: string }
      setLinks((current) => [body.link, ...current])
      const copied = await copy(body.url)
      toast.success(copied ? t('created', { name: body.link.clientName }) : t('createdNotCopied', { name: body.link.clientName }))
      setFormOpen(false)
      setName('')
      setEmail('')
      setCanConnect(true)
      setMonthlyReport(true)
    } catch (error) {
      reportHandledError(error, 'client_links.create')
      toast.error(t('errors.generic'))
    } finally {
      setBusy(null)
    }
  }

  const scopeLine = (scopes: ClientLinkRow['scopes']) => {
    const labels = scopes.map((s) => (s === 'review' ? t('scopeReview') : s === 'connect' ? t('scopeConnect') : t('scopeReport')))
    return labels.length === 1 ? t('scopeOnly', { scope: labels[0] }) : labels.join(' + ')
  }
  const day = (iso: string) => new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(new Date(iso))

  if (!currentWorkspace || state === 'loading' || state === 'hidden') return null

  return (
    <>
      {/* Its own rule above it, so a hidden section leaves no stray divider. */}
      <div className="h-px w-full bg-rule" />
      <div className="flex flex-col gap-[11px]">
        <div className="flex flex-col gap-1">
          <span className="font-sans text-[13px] font-semibold text-ink">{t('heading')}</span>
          <span className="font-sans text-[12px] leading-[17px] text-ink-muted">{t('help')}</span>
        </div>

        {state === 'upgrade' ? (
          <p className="font-sans text-[12.5px] text-ink-soft">
            {t('agencyOnly')}{' '}
            <Link href="/billing?plan=agency&reason=client_links" className="font-semibold text-[#C2410C] hover:underline">
              {t('seePlans')}
            </Link>
          </p>
        ) : (
          <>
            {links.length > 0 ? (
              <ul className="flex flex-col border-[1.5px] border-[#D8D3C9] rounded-[4px] divide-y divide-rule">
                {links.map((link) => (
                  <li key={link.id} className="flex items-center gap-3 px-[13px] py-[10px]">
                    <span className="flex-1 min-w-0 flex flex-col gap-[3px]">
                      <span className="font-sans text-[13px] text-ink truncate">
                        <span className="font-semibold">{link.clientName}</span>
                        {link.clientEmail && <span className="text-ink-soft"> · {link.clientEmail}</span>}
                      </span>
                      <span className="font-mono text-[11px] text-ink-muted truncate">
                        {[
                          scopeLine(link.scopes),
                          link.lastOpenedAt ? t('openedAgo', { ago: ago(link.lastOpenedAt, locale) }) : t('neverOpened'),
                          link.expired ? t('expired', { date: day(link.expiresAt) }) : t('expires', { date: day(link.expiresAt) }),
                        ].join(' · ')}
                      </span>
                    </span>
                    {!link.expired && (
                      <button
                        type="button"
                        onClick={() => void copyLink(link)}
                        disabled={!!busy}
                        className="shrink-0 flex items-center gap-1.5 px-2.5 py-[5px] bg-paper border-[1.5px] border-ink rounded-[3px] font-sans text-[12px] font-semibold text-ink hover:bg-band transition-colors disabled:opacity-50"
                      >
                        {busy === `copy:${link.id}` ? <Loader2 className="w-3 h-3 animate-spin" /> : <Link2 className="w-3 h-3" />}
                        {t('copy')}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void revoke(link)}
                      disabled={!!busy}
                      className="shrink-0 font-sans text-[12px] font-semibold text-danger hover:underline disabled:opacity-50"
                    >
                      {t('revoke')}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              !formOpen && <p className="font-sans text-[12px] text-ink-muted">{t('empty')}</p>
            )}

            {formOpen ? (
              <div className="flex flex-col gap-2 border-[1.5px] border-[#D8D3C9] rounded-[4px] p-[13px]">
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    onKeyDown={(e) => {
                      // Inside the settings form: Enter creates the link, not a save.
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        void create()
                      }
                    }}
                    maxLength={80}
                    autoFocus
                    placeholder={t('namePlaceholder')}
                    aria-label={t('namePlaceholder')}
                    disabled={!!busy}
                    className="flex-1 min-w-0 px-[13px] py-[9px] bg-paper border-[1.5px] border-[#D8D3C9] rounded-[4px] font-sans text-[14px] text-ink placeholder:text-ink-faint focus:outline-none focus:border-ink disabled:opacity-50"
                  />
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        void create()
                      }
                    }}
                    placeholder={t('emailPlaceholder')}
                    aria-label={t('emailPlaceholder')}
                    disabled={!!busy}
                    className="flex-1 min-w-0 px-[13px] py-[9px] bg-paper border-[1.5px] border-[#D8D3C9] rounded-[4px] font-sans text-[14px] text-ink placeholder:text-ink-faint focus:outline-none focus:border-ink disabled:opacity-50"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-2 font-sans text-[12.5px] text-ink-soft">
                    <input
                      type="checkbox"
                      checked={canConnect}
                      onChange={(e) => setCanConnect(e.target.checked)}
                      disabled={!!busy}
                      className="accent-[#FF6D1F]"
                    />
                    {t('canConnect')}
                  </label>
                  <label className="flex items-center gap-2 font-sans text-[12.5px] text-ink-soft">
                    <input
                      type="checkbox"
                      checked={monthlyReport}
                      onChange={(e) => setMonthlyReport(e.target.checked)}
                      disabled={!!busy}
                      className="accent-[#FF6D1F]"
                    />
                    {t('monthlyReport')}
                  </label>
                  <span className="flex-1" />
                  <button
                    type="button"
                    onClick={() => setFormOpen(false)}
                    disabled={!!busy}
                    className="font-sans text-[12px] font-semibold text-ink-soft hover:text-ink disabled:opacity-50"
                  >
                    {t('cancel')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void create()}
                    disabled={!!busy || !name.trim()}
                    className={cn(
                      'flex items-center gap-[7px] px-3.5 py-[8px] bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_2px_0_0_theme(colors.lift)]',
                      'font-sans text-[12px] font-semibold text-ink hover:bg-band transition-colors disabled:opacity-50'
                    )}
                  >
                    {busy === 'create' && <Loader2 className="w-[13px] h-[13px] animate-spin" />}
                    {busy === 'create' ? t('creating') : t('create')}
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setFormOpen(true)}
                className="self-start flex items-center gap-1.5 font-sans text-[13px] font-semibold text-[#C2410C] hover:underline"
              >
                <Plus className="w-3.5 h-3.5" />
                {t('newLink')}
              </button>
            )}
          </>
        )}
      </div>
    </>
  )
}
