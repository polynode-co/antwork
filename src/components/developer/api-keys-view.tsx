'use client'

import { useCallback, useEffect, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { ArrowRight, ArrowUpRight, BookOpen, Check, ChevronDown, Copy, KeyRound, Loader, Lock, MoreHorizontal, Plus, Trash2, TriangleAlert, Webhook } from 'lucide-react'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { PageShell } from '@/components/ui/app-page'
import { flatButtonClass } from '@/components/ui/flat-button'
import { Link } from '@/i18n/routing'
import { reportHandledError } from '@/lib/error-reporting'
import { API_KEY_SCOPES, type ApiKeyScope } from '@/lib/api-keys/types'
import { agoParts } from '@/lib/webhooks/display'
import { cn } from '@/lib/utils'
import { DeveloperHeader, devPad, monoMeta } from './developer-header'
import { DeveloperDialog, copyText, type CopyState } from './developer-dialog'
import { formatDay, useAgo } from './developer-time'
import { useAuthedJson } from './use-authed-json'

/**
 * Developer › API keys (antwork.pen XtrIc, empty MZRAf, dialogs nL7Wv, phone
 * iX59V).
 *
 * **Account-level, under a workspace URL.** A key belongs to the person, carries
 * the scopes picked at creation and reaches every workspace they own; the
 * section line says so, because a key reached from inside a workspace otherwise
 * reads as belonging to it.
 *
 * **The secret is shown once.** Only its hash is stored, so the reveal dialog
 * cannot be closed by Escape or a click outside: "I have copied it" is the
 * only way out.
 */

export interface ApiKeyRow {
  keyId: string
  name: string
  scopes: string[]
  createdAt: string
  lastUsedAt: string | null
  revokedAt: string | null
  prefix: string
}

type T = ReturnType<typeof useTranslations>

const MAX_NAME = 60
const QUICK_START = 'curl https://antwork.io/api/v1/posts \\\n  -H "Authorization: Bearer ak_…"'
const QUICK_START_RESULT = '# 200 · {"posts": [ … ], "nextCursor": "…"}'

export function ApiKeysView({ workspaceId }: { workspaceId: string }) {
  const { loading: authLoading, user } = useAuth()
  const { currentWorkspace } = useWorkspace()
  const t = useTranslations('apiKeys')
  const call = useAuthedJson()

  const [keys, setKeys] = useState<ApiKeyRow[] | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [revealed, setRevealed] = useState<{ token: string; name: string; scopes: string[] } | null>(null)
  const [freshId, setFreshId] = useState<string | null>(null)
  const [revoking, setRevoking] = useState<ApiKeyRow | null>(null)
  // Read once per visit: what decides whether a revoked key is still listed.
  const [now] = useState(() => Date.now())

  const load = useCallback(async () => {
    try {
      const data = await call('/api/user/api-keys')
      setKeys(data.keys ?? [])
    } catch (error) {
      reportHandledError(error, 'ui.api_keys.list')
      toast.error(t('loadFailed'))
      setKeys([])
    }
  }, [call, t])

  useEffect(() => {
    if (user) void load()
  }, [user, load])

  /** Mints the key, closes the form into the one-time reveal. Throws the server's words. */
  const create = async (name: string, scopes: ApiKeyScope[]) => {
    const data = await call('/api/user/api-keys', { method: 'POST', body: JSON.stringify({ name, scopes }) })
    setCreateOpen(false)
    setRevealed({ token: data.token, name: data.name, scopes: data.scopes ?? scopes })
    setFreshId(data.keyId)
    await load()
  }

  const revoke = async (key: ApiKeyRow) => {
    try {
      await call(`/api/user/api-keys/${key.keyId}`, { method: 'DELETE' })
      toast.success(t('revoke.done', { name: key.name }))
      setRevoking(null)
      await load()
    } catch (error) {
      reportHandledError(error, 'ui.api_keys.revoke')
      toast.error(t('revoke.failed'))
    }
  }

  if (authLoading || keys === null) return <BrandedLoading />

  const active = keys.filter(k => !k.revokedAt)
  // Revoked keys are listed for 30 days, folded away; older ones stay in Firestore, unlisted.
  const revoked = keys.filter(k => k.revokedAt && now - Date.parse(k.revokedAt) < REVOKED_LISTED_MS)
  const empty = active.length === 0 && revoked.length === 0
  const workspaceName = currentWorkspace?.id === workspaceId ? currentWorkspace.name : null

  const reference = (
    <Link href="/docs/api" className={flatButtonClass('neutral')}>
      <BookOpen className="w-3.5 h-3.5" />
      {t('docs')}
      <ArrowUpRight className="w-3 h-3 text-ink-warm" />
    </Link>
  )
  const createButton = (
    <button type="button" onClick={() => setCreateOpen(true)} className={flatButtonClass('primary')}>
      <Plus className="w-3.5 h-3.5" />
      {t('create.button')}
    </button>
  )

  return (
    <PageShell bleed>
      <div className="flex-1 min-h-0 overflow-auto">
        <DeveloperHeader
          tab="keys"
          workspaceId={workspaceId}
          workspaceName={workspaceName}
          ownCount={active.length}
          actions={
            <>
              {reference}
              {!empty && createButton}
            </>
          }
        />

        <div className={cn(devPad, 'pt-5 pb-10 flex flex-col gap-7')}>
          <section className="flex flex-col gap-2.5">
            <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
              <h2 className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                <span className="font-sans text-[13.5px] font-semibold text-ink">{t('section')}</span>
                <span className={monoMeta}>
                  {[
                    t('countActive', { count: active.length }),
                    revoked.length > 0 ? t('countRevoked', { count: revoked.length }) : null,
                    !empty ? t('surfaces') : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </h2>
              <p className="hidden md:block font-sans text-[12px] text-ink-muted">
                {t('belongs', { workspace: workspaceName || t('thisWorkspace') })}
              </p>
              {!empty && <div className="md:hidden">{createButton}</div>}
            </div>

            {empty ? (
              <ApiKeysEmpty workspaceId={workspaceId} onCreate={create} t={t} />
            ) : (
              <ApiKeysTable active={active} revoked={revoked} freshId={freshId} onRevoke={setRevoking} t={t} />
            )}
          </section>

          {empty ? (
            <section className="flex flex-col gap-2.5">
              <h2 className="flex items-baseline gap-2.5">
                <span className="font-sans text-[13.5px] font-semibold text-ink">{t('quickStart.emptyTitle')}</span>
                <span className={monoMeta}>{t('quickStart.baseUrl')} · https://antwork.io/api/v1</span>
              </h2>
              <pre className="rounded-[6px] bg-ink px-4 py-3.5 font-mono text-[12px] leading-[1.7] text-white overflow-x-auto whitespace-pre">{QUICK_START}</pre>
            </section>
          ) : (
            <div className="grid gap-7 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
              <section className="hidden md:flex flex-col gap-2.5 min-w-0">
                <h2 className="flex items-baseline gap-2.5">
                  <span className="font-sans text-[13.5px] font-semibold text-ink">{t('quickStart.title')}</span>
                  <span className={monoMeta}>{t('quickStart.baseUrl')} · https://antwork.io/api/v1</span>
                </h2>
                <pre className="rounded-[6px] bg-ink px-4 py-3.5 font-mono text-[12px] leading-[1.7] text-white overflow-x-auto whitespace-pre">
                  {QUICK_START}
                  {'\n'}
                  <span className="text-white/45">{QUICK_START_RESULT}</span>
                </pre>
              </section>
              <NextLinks workspaceId={workspaceId} t={t} />
            </div>
          )}
        </div>
      </div>

      {/* Mounted only while open, so each opening starts from a blank name and every scope. */}
      {createOpen && <CreateKeyDialog open onOpenChange={setCreateOpen} onCreate={create} t={t} />}
      <RevealKeyDialog revealed={revealed} onDone={() => setRevealed(null)} t={t} />
      <RevokeKeyDialog row={revoking} onCancel={() => setRevoking(null)} onConfirm={revoke} t={t} />
    </PageShell>
  )
}

const REVOKED_LISTED_MS = 30 * 24 * 60 * 60 * 1000

/** The keys table (desktop) and cards (phone), live keys first, then the revoked ones kept for the record. */
export function ApiKeysTable({
  active,
  revoked,
  freshId,
  onRevoke,
  t,
}: {
  active: ApiKeyRow[]
  revoked: ApiKeyRow[]
  freshId: string | null
  onRevoke: (row: ApiKeyRow) => void
  t: T
}) {
  const ago = useAgo()
  const locale = useLocale()
  const [showRevoked, setShowRevoked] = useState(false)
  const cols = 'md:grid md:grid-cols-[minmax(0,1.25fr)_minmax(0,1.2fr)_minmax(0,1.5fr)_110px_110px_64px] md:items-center md:gap-3'

  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-hidden rounded-[8px] border border-rule bg-white">
        <div className={cn('hidden px-4 py-2.5 bg-band border-b border-rule', cols)}>
          {[t('table.name'), t('table.key'), t('table.scopes'), t('table.created'), t('table.lastUsed')].map(h => (
            <span key={h} className={monoMeta}>
              {h}
            </span>
          ))}
        </div>

        <ul>
          {active.map(key => {
            const fresh = key.keyId === freshId
            const lastUsed = key.lastUsedAt ? ago(key.lastUsedAt) : t('list.neverUsed')
            return (
              <li key={key.keyId} className={cn('relative px-4 py-3 border-b border-rule', cols, fresh && 'bg-flame-tint/50')}>
                <span className="flex items-center gap-2 min-w-0 pr-8 md:pr-0">
                  <span className="font-sans text-[13.5px] font-medium text-ink truncate">{key.name}</span>
                  {fresh && (
                    <span className="shrink-0 rounded-[3px] bg-flame-tint px-1.5 py-px font-mono text-[9.5px] font-medium uppercase tracking-[0.1em] text-flame">
                      {t('list.new')}
                    </span>
                  )}
                </span>
                {/* The public half only. The secret was never stored. */}
                <code className="block mt-1 md:mt-0 font-mono text-[11.5px] text-ink-soft truncate">{key.prefix}_…</code>
                <span className="hidden md:flex flex-wrap gap-1.5">
                  {key.scopes.map(s => (
                    <span key={s} className="rounded-[3px] border border-rule px-1.5 py-px font-mono text-[10.5px] text-ink-soft">
                      {s}
                    </span>
                  ))}
                </span>
                <span className="hidden md:block font-mono text-[11.5px] text-ink tabular-nums">{formatDay(key.createdAt, locale)}</span>
                <span className="hidden md:flex items-center gap-2 font-mono text-[11.5px]">
                  {key.lastUsedAt && <span className="w-1.5 h-1.5 rounded-full bg-ok shrink-0" aria-hidden />}
                  <span className={key.lastUsedAt ? 'text-ink' : 'text-ink-warm'}>{lastUsed}</span>
                </span>
                {/* Phone: scopes and last use on one mono line. */}
                <span className="md:hidden block mt-1 font-mono text-[10.5px] text-ink-warm">
                  {key.scopes.join(' ')} · {lastUsed}
                </span>
                <button
                  type="button"
                  onClick={() => onRevoke(key)}
                  className="hidden md:block justify-self-end font-sans text-[12.5px] text-ink-soft hover:text-danger"
                >
                  {t('list.revoke')}
                </button>
                <button
                  type="button"
                  onClick={() => onRevoke(key)}
                  aria-label={t('list.revokeNamed', { name: key.name })}
                  title={t('list.revoke')}
                  className="md:hidden absolute right-3 top-2.5 p-1 text-ink-soft"
                >
                  <MoreHorizontal className="w-4 h-4" />
                </button>
              </li>
            )
          })}
        </ul>

        {revoked.length > 0 && (
          <>
            <button
              type="button"
              onClick={() => setShowRevoked(v => !v)}
              aria-expanded={showRevoked}
              className="flex w-full items-center justify-between gap-3 px-4 py-2 bg-band border-b border-rule text-left hover:bg-rule/40"
            >
              <span className={monoMeta}>{t('list.revokedHeading', { count: revoked.length })}</span>
              <span className="flex items-center gap-3">
                <span className="hidden md:inline font-sans text-[12px] text-ink-muted">{t('list.revokedNote')}</span>
                <ChevronDown className={cn('w-3.5 h-3.5 text-ink-warm transition-transform', showRevoked && 'rotate-180')} />
              </span>
            </button>
            <ul className={cn(!showRevoked && 'hidden')}>
              {revoked.map(key => (
                <li key={key.keyId} className={cn('px-4 py-3 border-b border-rule', cols)}>
                  <span className="font-sans text-[13.5px] text-ink-muted truncate">{key.name}</span>
                  <code className="block mt-1 md:mt-0 font-mono text-[11.5px] text-ink-faint truncate">{key.prefix}_…</code>
                  <span className="hidden md:block text-ink-faint">—</span>
                  <span className="hidden md:block font-mono text-[11.5px] text-ink tabular-nums">{formatDay(key.createdAt, locale)}</span>
                  <span className="block mt-1 md:mt-0 font-mono text-[11.5px] text-danger">
                    {key.revokedAt ? t('list.revokedOn', { date: formatDay(key.revokedAt, locale) }) : ''}
                  </span>
                  <span className="hidden md:block" />
                </li>
              ))}
            </ul>
          </>
        )}

        <p className="hidden md:flex items-center gap-2 px-4 py-3 font-sans text-[12.5px] text-ink-soft">
          <Lock className="w-3.5 h-3.5 shrink-0 text-ink-warm" />
          {t('list.hashNote')}
        </p>
      </div>

      <p className="md:hidden flex items-start gap-2 font-sans text-[12px] leading-[1.5] text-ink-muted">
        <Lock className="w-3.5 h-3.5 mt-0.5 shrink-0 text-ink-warm" />
        {t('list.hashNoteShort')}
      </p>
    </div>
  )
}

/** "Next" (desktop) beside the quick start, and the MCP card alone on a phone. */
function NextLinks({ workspaceId, t }: { workspaceId: string; t: T }) {
  const items = [
    { key: 'webhooks', href: `/workspace/${workspaceId}/webhooks`, icon: <Webhook className="w-4 h-4 text-ink-soft" />, phone: false },
    { key: 'docs', href: '/docs/api', icon: <BookOpen className="w-4 h-4 text-ink-soft" />, phone: false },
    {
      key: 'mcp',
      href: `/workspace/${workspaceId}/connections`,
      // eslint-disable-next-line @next/next/no-img-element -- a 16px static mark; next/image adds nothing here.
      icon: <img src="/mcp-clients/claude-logo.svg" alt="" width={16} height={16} className="w-4 h-4" />,
      phone: true,
    },
  ] as const
  return (
    <section className="flex flex-col gap-2.5 min-w-0">
      <h2 className="hidden md:block font-sans text-[13.5px] font-semibold text-ink">{t('next.title')}</h2>
      <ul className="overflow-hidden rounded-[8px] border border-rule bg-white">
        {items.map(item => (
          <li key={item.key} className={cn('border-b border-rule last:border-b-0', !item.phone && 'hidden md:block')}>
            <Link href={item.href as never} className="group flex items-center gap-3 px-4 py-3 hover:bg-band">
              <span className="shrink-0">{item.icon}</span>
              <span className="flex flex-col flex-1 min-w-0">
                <span className="font-sans text-[13px] font-medium text-ink">{t(`next.${item.key}.title`)}</span>
                <span className="font-sans text-[12px] text-ink-muted">{t(`next.${item.key}.body`)}</span>
              </span>
              <span className="hidden md:flex shrink-0 items-center gap-1 font-sans text-[12.5px] text-[#C2410C] group-hover:underline underline-offset-2">
                {t(`next.${item.key}.cta`)}
                <ArrowRight className="w-3 h-3" />
              </span>
              <ArrowRight className="md:hidden w-3.5 h-3.5 shrink-0 text-[#C2410C]" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** No key yet (MZRAf): name it and create it in place, or pick the thing you actually need. */
export function ApiKeysEmpty({
  workspaceId,
  onCreate,
  t,
}: {
  workspaceId: string
  onCreate: (name: string, scopes: ApiKeyScope[]) => Promise<void>
  t: T
}) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    if (!name.trim()) return
    setBusy(true)
    try {
      await onCreate(name.trim(), [...API_KEY_SCOPES])
      setName('')
    } catch (error) {
      reportHandledError(error, 'ui.api_keys.create_first')
      toast.error(error instanceof Error ? error.message : t('create.failed'))
    } finally {
      setBusy(false)
    }
  }
  const options = [
    { key: 'ai', href: `/workspace/${workspaceId}/connections` },
    { key: 'api', href: '/docs/api' },
    { key: 'hook', href: `/workspace/${workspaceId}/webhooks?add=1` },
  ] as const

  return (
    <div className="overflow-hidden rounded-[8px] border border-rule bg-white">
      <div className="hidden md:grid grid-cols-[minmax(0,1.25fr)_minmax(0,1.2fr)_minmax(0,1.5fr)_110px_110px_64px] gap-3 px-4 py-2.5 bg-band border-b border-rule">
        {[t('table.name'), t('table.key'), t('table.scopes'), t('table.created'), t('table.lastUsed')].map(h => (
          <span key={h} className={cn(monoMeta, 'text-ink-faint')}>
            {h}
          </span>
        ))}
      </div>
      <div className="grid gap-8 p-5 md:p-8 lg:grid-cols-2 lg:gap-12">
        <div className="flex flex-col gap-3 min-w-0">
          <span className="flex w-8 h-8 items-center justify-center rounded-[6px] border border-rule bg-white">
            <KeyRound className="w-4 h-4 text-ink" />
          </span>
          <h3 className="font-ibm-plex font-light text-[22px] text-ink">{t('empty.title')}</h3>
          <p className="font-sans text-[13px] leading-[1.6] text-ink-soft">{t('empty.body')}</p>
          <label htmlFor="api-key-first-name" className="mt-1 font-sans text-[13px] font-medium text-ink">
            {t('create.name')}
          </label>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              id="api-key-first-name"
              value={name}
              onChange={e => setName(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && void submit()}
              placeholder={t('create.placeholder')}
              maxLength={MAX_NAME}
              className="h-9 flex-1 min-w-0 rounded-[6px] border border-rule-strong bg-white px-3 font-sans text-[13px] text-ink placeholder:text-ink-faint focus:border-ink focus:outline-none"
            />
            <button type="button" onClick={() => void submit()} disabled={busy || !name.trim()} className={flatButtonClass('primary', 'sm', 'h-9')}>
              {busy ? <Loader className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
              {t('create.button')}
            </button>
          </div>
          <span className="flex items-center gap-1.5 font-sans text-[12px] text-ink-muted">
            <Lock className="w-3 h-3 text-ink-warm" />
            {t('empty.note')}
          </span>
        </div>

        <div className="flex flex-col gap-2.5 min-w-0">
          <span className={monoMeta}>{t('empty.which')}</span>
          <ul className="overflow-hidden rounded-[8px] border border-rule">
            {options.map(o => (
              <li key={o.key} className={cn('border-b border-rule last:border-b-0', o.key === 'ai' && 'bg-band')}>
                <Link href={o.href as never} className="group flex flex-wrap items-center gap-x-3 gap-y-1 px-3.5 py-3 hover:bg-band">
                  <span className="flex w-10 shrink-0 items-center gap-1">
                    {o.key === 'ai' ? (
                      <>
                        {/* eslint-disable-next-line @next/next/no-img-element -- small static marks. */}
                        <img src="/mcp-clients/claude-logo.svg" alt="" width={16} height={16} className="w-4 h-4" />
                        {/* eslint-disable-next-line @next/next/no-img-element -- small static marks. */}
                        <img src="/mcp-clients/chatgpt-logo.png" alt="" width={16} height={16} className="w-4 h-4" />
                      </>
                    ) : o.key === 'api' ? (
                      <BookOpen className="w-4 h-4 text-ink-soft" />
                    ) : (
                      <Webhook className="w-4 h-4 text-ink-soft" />
                    )}
                  </span>
                  <span className="flex flex-col flex-1 min-w-[160px]">
                    <span className="font-sans text-[13px] font-medium text-ink">{t(`empty.${o.key}.title`)}</span>
                    <span className="font-mono text-[10.5px] text-ink-warm">{t(`empty.${o.key}.meta`)}</span>
                  </span>
                  <span className="flex items-center gap-1 font-sans text-[12.5px] text-[#C2410C] group-hover:underline underline-offset-2">
                    {t(`empty.${o.key}.cta`)}
                    <ArrowRight className="w-3 h-3" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <span className="font-sans text-[12px] text-ink-muted">{t('empty.footnote')}</span>
        </div>
      </div>
    </div>
  )
}

/** Step 1 of nL7Wv: a name and what it can do. Every scope is ticked; write, publish and media carry read. */
export function CreateKeyDialog({
  open,
  onOpenChange,
  onCreate,
  t,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreate: (name: string, scopes: ApiKeyScope[]) => Promise<void>
  t: T
}) {
  const [name, setName] = useState('')
  const [scopes, setScopes] = useState<ApiKeyScope[]>([...API_KEY_SCOPES])
  const [busy, setBusy] = useState(false)

  // Anything that can write, publish or attach media can read (`SCOPE_IMPLIES`).
  const readImplied = scopes.some(s => s !== 'read')
  const toggle = (scope: ApiKeyScope, on: boolean) => {
    setScopes(prev => {
      const next = on ? Array.from(new Set([...prev, scope])) : prev.filter(s => s !== scope)
      return next.some(s => s !== 'read') && !next.includes('read') ? ['read', ...next] : next
    })
  }
  const submit = async () => {
    if (!name.trim() || scopes.length === 0) return
    setBusy(true)
    try {
      await onCreate(name.trim(), API_KEY_SCOPES.filter(s => scopes.includes(s)))
    } catch (error) {
      reportHandledError(error, 'ui.api_keys.create')
      toast.error(error instanceof Error ? error.message : t('create.failed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <DeveloperDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('create.title')}
      description={t('create.body')}
      closeLabel={t('create.cancel')}
      footer={
        <div className="ml-auto flex items-center gap-2">
          <button type="button" onClick={() => onOpenChange(false)} className={flatButtonClass('neutral')}>
            {t('create.cancel')}
          </button>
          <button type="button" onClick={() => void submit()} disabled={busy || !name.trim() || scopes.length === 0} className={flatButtonClass('primary')}>
            {busy ? <Loader className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
            {t('create.button')}
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-1.5">
        <span className="flex items-baseline justify-between gap-3">
          <label htmlFor="api-key-name" className="font-sans text-[13px] font-medium text-ink">
            {t('create.name')}
          </label>
          <span className="font-sans text-[11.5px] text-ink-muted">{t('create.nameMax', { max: MAX_NAME })}</span>
        </span>
        <input
          id="api-key-name"
          value={name}
          onChange={e => setName(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && void submit()}
          placeholder={t('create.placeholder')}
          maxLength={MAX_NAME}
          autoFocus
          className="h-9 rounded-[6px] border border-ink bg-white px-3 font-sans text-[13px] text-ink placeholder:text-ink-faint focus:outline-none"
        />
      </div>
      <fieldset className="flex flex-col gap-1.5">
        <legend className="flex w-full items-baseline justify-between gap-3 pb-1.5">
          <span className="font-sans text-[13px] font-medium text-ink">{t('create.scopes')}</span>
          <span className="font-sans text-[11.5px] text-ink-muted">{t('create.scopesNote')}</span>
        </legend>
        <div className="overflow-hidden rounded-[6px] border border-rule">
          {API_KEY_SCOPES.map(scope => {
            const checked = scopes.includes(scope)
            const locked = scope === 'read' && readImplied
            return (
              <label key={scope} className={cn('flex items-center gap-2.5 px-3 py-2 border-b border-rule last:border-b-0', locked ? 'cursor-default' : 'cursor-pointer')}>
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={locked}
                  onChange={e => toggle(scope, e.target.checked)}
                  className="w-4 h-4 shrink-0 accent-[#1A1A1A]"
                />
                <code className="font-mono text-[12px] text-ink">{scope}</code>
                <span className="font-sans text-[12.5px] text-ink-muted">{t(`scope.${scope}`)}</span>
              </label>
            )
          })}
        </div>
        <span className="font-sans text-[11.5px] text-ink-muted">{t('create.implies')}</span>
      </fieldset>
    </DeveloperDialog>
  )
}

/** Step 2 of nL7Wv: the key, once. Stays until "I have copied it". */
export function RevealKeyDialog({ revealed, onDone, t }: { revealed: { token: string; name: string; scopes: string[] } | null; onDone: () => void; t: T }) {
  const [copy, setCopy] = useState<CopyState>('idle')
  return (
    <DeveloperDialog
      open={revealed !== null}
      onOpenChange={() => {}}
      locked
      accent
      icon={<KeyRound className="w-4 h-4 text-flame" />}
      title={t('reveal.title', { name: revealed?.name ?? '' })}
      eyebrow={t('reveal.eyebrow')}
      closeLabel={t('reveal.dismiss')}
      footer={
        <>
          <span className="flex-1 font-sans text-[12px] text-ink-muted">{t('reveal.footer')}</span>
          <button type="button" onClick={onDone} className={flatButtonClass('neutral')}>
            {t('reveal.dismiss')}
          </button>
        </>
      }
    >
      {revealed && (
        <>
          <div className="flex items-center gap-2">
            <code className="flex-1 min-w-0 rounded-[6px] border border-rule bg-band px-3 py-2.5 font-mono text-[12px] leading-[1.6] text-ink break-all select-all">
              {revealed.token}
            </code>
            <button type="button" onClick={() => void copyText(revealed.token, setCopy)} className={flatButtonClass('primary', 'sm', 'shrink-0')}>
              {copy === 'copied' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copy === 'copied' ? t('reveal.copied') : t('reveal.copy')}
            </button>
          </div>
          {copy === 'failed' && (
            <p role="status" className="font-sans text-[12.5px] leading-[1.5] text-[#9A3412]">
              {t('reveal.copyFailed')}
            </p>
          )}
          <p className="flex items-start gap-2 rounded-[6px] bg-[#FDF0EC] px-3 py-2.5 font-sans text-[12.5px] leading-[1.5] text-[#9A3412]">
            <TriangleAlert className="w-3.5 h-3.5 mt-0.5 shrink-0" />
            {t('reveal.warning')}
          </p>
          <div className="flex flex-col gap-1.5">
            <span className={monoMeta}>{t('reveal.bearer')}</span>
            <code className="rounded-[6px] bg-ink px-3 py-2.5 font-mono text-[11.5px] text-white truncate">
              Authorization: Bearer {revealed.token.slice(0, 10)}…
            </code>
          </div>
          <p className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[10.5px] text-ink">
            <span>
              <span className="uppercase tracking-[0.1em] text-ink-warm">{t('reveal.scopes')}</span> {revealed.scopes.join(' ')}
            </span>
            <span>
              <span className="uppercase tracking-[0.1em] text-ink-warm">{t('reveal.reaches')}</span> {t('reveal.reachesValue')}
            </span>
          </p>
        </>
      )}
    </DeveloperDialog>
  )
}

/** Step 3 of nL7Wv: confirm a revoke, saying whether something still calls with the key. */
export function RevokeKeyDialog({
  row,
  onCancel,
  onConfirm,
  t,
}: {
  row: ApiKeyRow | null
  onCancel: () => void
  onConfirm: (row: ApiKeyRow) => Promise<void>
  t: T
}) {
  const ago = useAgo()
  const locale = useLocale()
  const [busy, setBusy] = useState(false)
  const confirm = async () => {
    if (!row) return
    setBusy(true)
    try {
      await onConfirm(row)
    } finally {
      setBusy(false)
    }
  }
  return (
    <DeveloperDialog
      open={row !== null}
      onOpenChange={open => !open && onCancel()}
      title={t('revoke.title', { name: row?.name ?? '' })}
      description={t('revoke.body')}
      closeLabel={t('revoke.cancel')}
      footer={
        <div className="ml-auto flex items-center gap-2">
          <button type="button" onClick={onCancel} className={flatButtonClass('neutral')}>
            {t('revoke.cancel')}
          </button>
          <button
            type="button"
            onClick={() => void confirm()}
            disabled={busy}
            className={flatButtonClass('neutral', 'sm', 'bg-[#B42318] border-[#B42318] text-white hover:bg-[#9B1C14] hover:border-[#9B1C14]')}
          >
            {busy ? <Loader className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
            {t('revoke.confirm')}
          </button>
        </div>
      }
    >
      {row && (
        <>
          <dl className="overflow-hidden rounded-[6px] border border-rule">
            {[
              [t('table.key'), `${row.prefix}_…`],
              [t('table.lastUsed'), row.lastUsedAt ? ago(row.lastUsedAt) : t('list.neverUsed')],
              [t('table.created'), formatDay(row.createdAt, locale)],
            ].map(([label, value]) => (
              <div key={label} className="flex items-center justify-between gap-3 px-3 py-2 border-b border-rule last:border-b-0 bg-band/60">
                <dt className={monoMeta}>{label}</dt>
                <dd className="font-mono text-[11.5px] text-ink truncate">{value}</dd>
              </div>
            ))}
          </dl>
          <p className={cn('flex items-center gap-2 font-sans text-[12.5px]', row.lastUsedAt ? 'text-[#C2410C]' : 'text-ink-muted')}>
            <span className={cn('w-1.5 h-1.5 rounded-full shrink-0', row.lastUsedAt ? 'bg-ok' : 'bg-rule-strong')} aria-hidden />
            {!row.lastUsedAt
              ? t('revoke.unused')
              : agoParts(row.lastUsedAt, new Date())?.unit === 'now'
                ? t('revoke.stillUsedNow')
                : t('revoke.stillUsed', { when: ago(row.lastUsedAt) })}
          </p>
        </>
      )}
    </DeveloperDialog>
  )
}
