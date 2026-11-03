'use client'

import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { BookOpen, Check, Copy, KeyRound, Loader, Plus, Sparkles, Trash2, Webhook, X } from 'lucide-react'
import { useAuth } from '@/components/auth/auth-context'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { PageHeader, PageShell } from '@/components/ui/app-page'
import {
  Panel,
  PanelHeader,
  AppEmptyState,
  readoutClass,
  firmPanelClass,
  agentPanelClass,
  dialogAccentStrip,
  inputClass,
  labelClass,
} from '@/components/ui/app-surface'
import { RaisedButton } from '@/components/ui/raised-button'
import { Link } from '@/i18n/routing'
import { reportHandledError } from '@/lib/error-reporting'
import { cn } from '@/lib/utils'

/**
 * API keys.
 *
 * **Account-level, under a workspace URL.** It is a row in the sidebar's
 * Developer group, beside Webhooks (antwork.pen "App - API keys (developer
 * nav, 2026-11-03)"). The route is workspace-shaped only because the sidebar is; a
 * key belongs to the person, carries their scopes and reaches every workspace
 * they own, and the subtitle says so in as many words — a key reached from
 * inside a workspace otherwise reads as belonging to it.
 *
 * Built on the app's own surfaces rather than hand-rolled Tailwind: `Panel`
 * and `PanelHeader` for the two blocks, `rowClass` for the list, `IconTile`
 * for the mark, `AppEmptyState` for nothing-yet, `inputClass` / `labelClass`
 * for the form. The first version of this page reinvented all of them and read
 * as a different product.
 *
 * The frame is the one Media and Posts use: a full-width topbar (title, mono
 * count chip, actions on the right) over a scrolling body. The body is the
 * keys on the left and a rail on the right with a curl quick start and where
 * to go next (webhooks, the reference, MCP for people who need no key).
 *
 * **The secret is shown once and is not recoverable.** Only its hash is stored,
 * so there is no endpoint that could return it again and no amount of UI can
 * change that. The reveal is therefore the loudest thing on the page — ink
 * border, flame strip, and it stays until dismissed rather than fading.
 */

interface ApiKeyRow {
  keyId: string
  name: string
  scopes: string[]
  createdAt: string
  lastUsedAt: string | null
  revokedAt: string | null
  prefix: string
}

export default function ApiKeysPage() {
  const { user, loading: authLoading } = useAuth()
  const t = useTranslations('apiKeys')
  const { workspaceId } = useParams<{ workspaceId: string }>()

  const [keys, setKeys] = useState<ApiKeyRow[] | null>(null)
  const [showCreate, setShowCreate] = useState(false)
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [revealed, setRevealed] = useState<{ token: string; name: string; keyId: string } | null>(null)
  const [copied, setCopied] = useState(false)
  const [busyKeyId, setBusyKeyId] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!user) return
    try {
      const token = await user.getIdToken()
      const res = await fetch('/api/user/api-keys', { headers: { Authorization: `Bearer ${token}` } })
      if (!res.ok) throw new Error(`Failed to list API keys (${res.status})`)
      const data = await res.json()
      setKeys(data.keys ?? [])
    } catch (error) {
      reportHandledError(error, 'ui.api_keys.list')
      toast.error(t('loadFailed'))
      setKeys([])
    }
  }, [user, t])

  useEffect(() => {
    void load()
  }, [load])

  const create = async () => {
    if (!user || !name.trim()) return
    setCreating(true)
    try {
      const token = await user.getIdToken()
      const res = await fetch('/api/user/api-keys', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim() }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data?.error ?? `Failed to create API key (${res.status})`)

      setRevealed({ token: data.token, name: data.name, keyId: data.keyId })
      setName('')
      setShowCreate(false)
      await load()
    } catch (error) {
      reportHandledError(error, 'ui.api_keys.create')
      toast.error(error instanceof Error ? error.message : t('createFailed'))
    } finally {
      setCreating(false)
    }
  }

  const revoke = async (key: ApiKeyRow) => {
    if (!user) return
    setBusyKeyId(key.keyId)
    try {
      const token = await user.getIdToken()
      const res = await fetch(`/api/user/api-keys/${key.keyId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!res.ok) throw new Error(`Failed to revoke API key (${res.status})`)
      toast.success(t('revoked', { name: key.name }))
      await load()
    } catch (error) {
      reportHandledError(error, 'ui.api_keys.revoke')
      toast.error(t('revokeFailed'))
    } finally {
      setBusyKeyId(null)
    }
  }

  const copy = async () => {
    if (!revealed) return
    await navigator.clipboard.writeText(revealed.token)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  if (authLoading || keys === null) return <BrandedLoading />

  const active = keys.filter(k => !k.revokedAt)
  const revoked = keys.filter(k => k.revokedAt)
  // With no key yet, the form is the page; otherwise it waits for "Create key".
  const createOpen = showCreate || active.length === 0

  return (
    <PageShell bleed>
      <div className="shrink-0 px-4 sm:px-6 md:px-10 pt-6 md:pt-8">
        <PageHeader
          look="landing"
          eyebrow={
            keys.length === 0
              ? t('eyebrow')
              : revoked.length > 0
                ? t('countChipWithRevoked', { active: active.length, revoked: revoked.length })
                : t('countChip', { active: active.length })
          }
          title={t('title')}
          description={t('subtitle')}
          actions={
            <div className="flex items-center gap-2.5">
              <Link
                href="/docs/api"
                className="inline-flex items-center gap-2 px-[13px] py-[9px] bg-paper border border-rule rounded-[4px] font-sans text-[13px] text-ink-soft hover:border-ink hover:text-ink transition-colors"
              >
                <BookOpen className="w-[13px] h-[13px] shrink-0 text-[#8C857D]" />
                {t('docs')}
              </Link>
              {active.length > 0 && (
                <RaisedButton
                  variant="primary"
                  onClick={() => setShowCreate(v => !v)}
                  className="gap-2 px-4 py-2.5 rounded-[4px] font-sans text-[13px] font-semibold"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {t('create.button')}
                </RaisedButton>
              )}
            </div>
          }
        />
      </div>

      <div className="flex-1 min-h-0 overflow-auto px-4 sm:px-6 md:px-10 pb-10">
        <div className="grid gap-8 pt-6 lg:grid-cols-[minmax(0,1fr)_320px] max-w-[1180px]">
          <div className="flex flex-col gap-5 min-w-0">
            {/* The one-time reveal. Ink-edged with the flame strip, the app's
                loudest surface, because this is the only moment the secret
                exists anywhere outside the reader's clipboard. */}
            {revealed && (
              <div className={firmPanelClass('shadow-[0_3px_0_0_theme(colors.lift)] overflow-hidden bg-flame-tint')}>
                <div className={dialogAccentStrip} />
                <div className="flex flex-col gap-3 p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <KeyRound className="w-4 h-4 text-flame shrink-0" />
                      <span className="font-sans text-[15px] font-semibold text-ink">
                        {t('reveal.title', { name: revealed.name })}
                      </span>
                      <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-flame">
                        {t('reveal.eyebrow')}
                      </span>
                    </div>
                    <button
                      onClick={() => setRevealed(null)}
                      aria-label={t('reveal.dismiss')}
                      title={t('reveal.dismiss')}
                      className="p-1 text-ink-muted hover:text-ink"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <code className={readoutClass('flex-1 bg-paper font-mono text-[12.5px] break-all')}>
                      {revealed.token}
                    </code>
                    <RaisedButton onClick={copy} variant="primary" className="shrink-0 gap-2">
                      {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                      {copied ? t('reveal.copied') : t('reveal.copy')}
                    </RaisedButton>
                  </div>
                  <p className="font-sans text-[12.5px] leading-[1.5] text-ink-muted">{t('reveal.body')}</p>
                </div>
              </div>
            )}

            {createOpen && (
              <Panel>
                <PanelHeader title={t('create.title')} />
                <div className="flex flex-col gap-3 p-4">
                  <p className="font-sans text-[12.5px] leading-[1.55] text-ink-muted">{t('create.body')}</p>
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="api-key-name" className={labelClass}>
                      {t('create.label')}
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        id="api-key-name"
                        value={name}
                        onChange={e => setName(e.target.value)}
                        onKeyDown={e => e.key === 'Enter' && void create()}
                        placeholder={t('create.placeholder')}
                        maxLength={60}
                        autoFocus={showCreate}
                        className={inputClass}
                      />
                      <RaisedButton
                        variant="primary"
                        onClick={() => void create()}
                        disabled={creating || !name.trim()}
                        className="shrink-0 gap-2 px-4 py-2.5 rounded-[4px] font-sans text-[13px] font-semibold"
                      >
                        {creating ? <Loader className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                        {t('create.button')}
                      </RaisedButton>
                    </div>
                  </div>
                </div>
              </Panel>
            )}

            {active.length === 0 ? (
              <Panel>
                <AppEmptyState icon={KeyRound} title={t('list.emptyTitle')} description={t('list.emptyBody')} />
              </Panel>
            ) : (
              <div className={firmPanelClass('shadow-[0_2px_0_0_theme(colors.lift)] overflow-hidden')}>
                <div className="hidden sm:grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_120px_minmax(0,1fr)_36px] gap-3 px-4 py-2.5 bg-band border-b-[1.5px] border-ink">
                  {[t('table.name'), t('table.key'), t('table.created'), t('table.lastUsed')].map(h => (
                    <span key={h} className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#8C857D]">
                      {h}
                    </span>
                  ))}
                </div>
                <ul>
                  {active.map(key => (
                    <KeyRow
                      key={key.keyId}
                      row={key}
                      fresh={revealed?.keyId === key.keyId}
                      busy={busyKeyId === key.keyId}
                      onRevoke={() => revoke(key)}
                      t={t}
                    />
                  ))}
                </ul>
              </div>
            )}

            {revoked.length > 0 && (
              <div className="flex flex-col gap-1.5 px-0.5">
                <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#8C857D]">
                  {t('list.revoked')}
                </span>
                <ul className="flex flex-col">
                  {revoked.map(key => (
                    <li key={key.keyId} className="flex items-center gap-3 py-1.5 font-sans text-[12.5px] text-ink-muted">
                      <span className="truncate">{key.name}</span>
                      <code className="font-mono text-[11.5px]">{key.prefix}…</code>
                      <span className="text-[12px]">
                        {key.revokedAt ? t('list.revokedAt', { date: formatDate(key.revokedAt) }) : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <aside className="flex flex-col gap-6 min-w-0">
            <div className="flex flex-col gap-2.5">
              <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#8C857D]">
                {t('rail.quickStart')}
              </span>
              <pre className={agentPanelClass('px-4 py-3.5 text-[11.5px] leading-[1.6] overflow-x-auto whitespace-pre')}>
                {'curl https://antwork.io/api/v1/posts \\\n  -H "Authorization: Bearer ak_…"'}
              </pre>
              <span className="font-sans text-[12px] text-ink-muted">
                {t('rail.baseUrl')} <code className="font-mono text-ink-soft">https://antwork.io/api/v1</code>
              </span>
            </div>
            <div className="h-px bg-rule" />
            <div className="flex flex-col gap-4">
              <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#8C857D]">
                {t('rail.next')}
              </span>
              <RailLink
                href={`/workspace/${workspaceId}/webhooks`}
                icon={Webhook}
                title={t('rail.webhooksTitle')}
                body={t('rail.webhooksBody')}
              />
              <RailLink href="/docs/api" icon={BookOpen} title={t('rail.docsTitle')} body={t('rail.docsBody')} />
              <RailLink
                href={`/workspace/${workspaceId}/connections`}
                icon={Sparkles}
                title={t('rail.mcpTitle')}
                body={t('rail.mcpBody')}
              />
            </div>
          </aside>
        </div>
      </div>
    </PageShell>
  )
}

function RailLink({ href, icon: Icon, title, body }: { href: string; icon: typeof BookOpen; title: string; body: string }) {
  return (
    <Link href={href as never} className="group flex items-start gap-3">
      <Icon className="w-4 h-4 mt-0.5 shrink-0 text-flame" />
      <span className="flex flex-col gap-0.5 min-w-0">
        <span className="font-sans text-[13px] font-semibold text-ink group-hover:underline underline-offset-2">{title}</span>
        <span className="font-sans text-[12px] leading-[1.45] text-ink-muted">{body}</span>
      </span>
    </Link>
  )
}

function KeyRow({
  row,
  fresh,
  busy,
  onRevoke,
  t,
}: {
  row: ApiKeyRow
  fresh: boolean
  busy: boolean
  onRevoke: () => void
  t: ReturnType<typeof useTranslations>
}) {
  return (
    <li
      className={cn(
        'grid grid-cols-[minmax(0,1fr)_36px] sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_120px_minmax(0,1fr)_36px] items-center gap-x-3 gap-y-1 px-4 py-3 border-b border-rule last:border-b-0',
        fresh && 'bg-flame-tint',
      )}
    >
      <span className="flex items-center gap-2 min-w-0">
        <span className="font-sans text-[14px] font-semibold text-ink truncate">{row.name}</span>
        {fresh && (
          <span className="font-mono text-[9.5px] font-semibold uppercase tracking-[0.1em] text-flame">{t('list.new')}</span>
        )}
      </span>
      {/* The public half only. The secret was never stored. */}
      <code className="hidden sm:block font-mono text-[12px] text-ink-muted truncate">{row.prefix}…</code>
      <span className="hidden sm:block font-sans text-[12.5px] text-ink-soft tabular-nums">{formatDate(row.createdAt)}</span>
      <span className="hidden sm:flex items-center gap-2 font-sans text-[12.5px] text-ink-soft">
        <span className={cn('w-1.5 h-1.5 rounded-full shrink-0', row.lastUsedAt ? 'bg-ok' : 'bg-[#C9C2B7]')} aria-hidden />
        {row.lastUsedAt ? formatDate(row.lastUsedAt) : <span className="text-ink-muted">{t('list.neverUsed')}</span>}
      </span>
      <button
        onClick={onRevoke}
        disabled={busy}
        aria-label={t('list.revoke')}
        title={t('list.revoke')}
        className="justify-self-end p-2 text-ink-muted hover:text-danger hover:bg-band transition-colors disabled:opacity-50"
      >
        {busy ? <Loader className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
      </button>
    </li>
  )
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}
