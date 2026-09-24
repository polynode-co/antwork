'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { BookOpen, Check, Copy, KeyRound, Loader, Plus, Trash2 } from 'lucide-react'
import { useAuth } from '@/components/auth/auth-context'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { PageShell, SectionHeading } from '@/components/ui/app-page'
import {
  Panel,
  PanelHeader,
  AppEmptyState,
  IconTile,
  rowClass,
  readoutClass,
  firmPanelClass,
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
 * **Account-level, under a workspace URL.** It sits in the sidebar's setup
 * group, beside Connections, because that is where someone wiring Antwork up
 * goes looking. The route is workspace-shaped only because the sidebar is; a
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
 * count chip, actions on the right) over a scrolling body, both on the same
 * `px-4 sm:px-8` gutter. A centred `PageHeader` column made this the only
 * setup page whose title did not sit where the others' do.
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

  const [keys, setKeys] = useState<ApiKeyRow[] | null>(null)
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [revealed, setRevealed] = useState<{ token: string; name: string } | null>(null)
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

      setRevealed({ token: data.token, name: data.name })
      setName('')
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

  return (
    <PageShell bleed>
      <header className="shrink-0 flex flex-wrap items-center justify-between gap-4 px-4 sm:px-8 py-[18px] border-b border-[#D8D3C9]">
        <div className="flex items-center gap-3">
          <h1 className="font-sans font-semibold text-[22px] leading-[1.15] tracking-[-0.015em] text-ink">
            {t('title')}
          </h1>
          {keys.length > 0 && (
            <span className="px-2 py-[5px] bg-band border border-[#D8D3C9] rounded-[3px] font-mono text-[10px] font-semibold tracking-[0.09em] text-ink-muted">
              {revoked.length > 0
                ? t('countChipWithRevoked', { active: active.length, revoked: revoked.length })
                : t('countChip', { active: active.length })}
            </span>
          )}
        </div>

        <Link
          href="/docs/api"
          className="inline-flex items-center gap-2 px-[13px] py-[9px] bg-paper border-[1.5px] border-[#D8D3C9] rounded-[4px] font-sans text-[13px] text-ink-soft hover:border-ink hover:text-ink transition-colors"
        >
          <BookOpen className="w-[13px] h-[13px] shrink-0 text-[#8C857D]" />
          {t('docs')}
        </Link>
      </header>

      <div className="flex-1 min-h-0 overflow-auto px-4 sm:px-8 pb-8">
        <div className="flex flex-col gap-6 max-w-3xl pt-6">
          <p className="font-sans text-[14px] leading-[22px] text-ink-soft max-w-[640px]">
            {t('subtitle')}
          </p>

          {/* The one-time reveal. Ink-edged with the flame strip, which is the
              app's loudest surface, because this is the only moment the secret
              exists anywhere outside the reader's clipboard. */}
          {revealed && (
            <div className={firmPanelClass('shadow-[0_3px_0_0_theme(colors.lift)] overflow-hidden')}>
              <div className={dialogAccentStrip} />
              <div className="flex flex-col gap-3 p-5">
                <SectionHeading
                  eyebrow={t('reveal.eyebrow')}
                  title={t('reveal.title', { name: revealed.name })}
                  description={t('reveal.body')}
                />
                <div className="flex items-center gap-2">
                  <code className={readoutClass('flex-1 font-mono text-[12.5px] break-all')}>
                    {revealed.token}
                  </code>
                  <RaisedButton onClick={copy} variant="neutral" className="shrink-0">
                    {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    {copied ? t('reveal.copied') : t('reveal.copy')}
                  </RaisedButton>
                </div>
                <button
                  onClick={() => setRevealed(null)}
                  className="self-start font-sans text-[12.5px] text-ink-muted underline underline-offset-2 hover:text-ink"
                >
                  {t('reveal.dismiss')}
                </button>
              </div>
            </div>
          )}

          <Panel>
            <PanelHeader title={t('create.title')} />
            <div className="flex flex-col gap-3 p-4">
              <p className="font-sans text-[12.5px] leading-[1.55] text-ink-muted">
                {t('create.body')}
              </p>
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
                    className={inputClass}
                  />
                  <RaisedButton
                    variant="primary"
                    onClick={() => void create()}
                    disabled={creating || !name.trim()}
                    className="shrink-0 gap-2 px-4 py-2.5 rounded-[4px] font-sans text-[13px] font-semibold"
                  >
                    {creating ? (
                      <Loader className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Plus className="w-3.5 h-3.5" />
                    )}
                    {t('create.button')}
                  </RaisedButton>
                </div>
              </div>
            </div>
          </Panel>

          <Panel>
            <PanelHeader title={t('list.active')} count={active.length || undefined} />
            {active.length === 0 ? (
              <AppEmptyState
                icon={KeyRound}
                title={t('list.emptyTitle')}
                description={t('list.emptyBody')}
              />
            ) : (
              <ul>
                {active.map(key => (
                  <KeyRow
                    key={key.keyId}
                    row={key}
                    busy={busyKeyId === key.keyId}
                    onRevoke={() => revoke(key)}
                    t={t}
                  />
                ))}
              </ul>
            )}
          </Panel>

          {revoked.length > 0 && (
            <Panel>
              <PanelHeader title={t('list.revoked')} count={revoked.length} />
              <ul>
                {revoked.map(key => (
                  <KeyRow key={key.keyId} row={key} busy={false} t={t} />
                ))}
              </ul>
            </Panel>
          )}
        </div>
      </div>
    </PageShell>
  )
}

function KeyRow({
  row,
  busy,
  onRevoke,
  t,
}: {
  row: ApiKeyRow
  busy: boolean
  onRevoke?: () => void
  t: ReturnType<typeof useTranslations>
}) {
  const used = row.revokedAt
    ? t('list.revokedAt', { date: formatDate(row.revokedAt) })
    : row.lastUsedAt
      ? t('list.lastUsed', { date: formatDate(row.lastUsedAt) })
      : t('list.neverUsed')

  return (
    <li className={rowClass(cn(row.revokedAt && 'opacity-55'))}>
      <IconTile icon={KeyRound} size="sm" />
      <div className="flex-1 min-w-0 flex flex-col gap-0.5">
        <span className="font-sans text-[13.5px] font-semibold text-ink truncate">{row.name}</span>
        {/* The public half only. The secret was never stored. */}
        <code className="font-mono text-[11.5px] text-ink-muted truncate">{row.prefix}…</code>
      </div>
      <div className="hidden sm:flex flex-col items-end gap-0.5 shrink-0">
        <span className="font-sans text-[12px] text-ink-muted tabular-nums">{used}</span>
        <span className="font-mono text-[10.5px] text-ink-muted">{row.scopes.join(' · ')}</span>
      </div>
      {onRevoke && (
        <button
          onClick={onRevoke}
          disabled={busy}
          aria-label={t('list.revoke')}
          className="shrink-0 p-2 text-ink-muted hover:text-danger hover:bg-band transition-colors disabled:opacity-50"
        >
          {busy ? <Loader className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
        </button>
      )}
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
