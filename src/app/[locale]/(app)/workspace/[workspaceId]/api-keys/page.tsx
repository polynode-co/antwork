'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { Check, Copy, KeyRound, Loader, Plus, Trash2 } from 'lucide-react'
import { useAuth } from '@/components/auth/auth-context'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { PageShell, PageHeader } from '@/components/ui/app-page'
import { RaisedButton } from '@/components/ui/raised-button'
import { Link } from '@/i18n/routing'
import { reportHandledError } from '@/lib/error-reporting'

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
 * The page exists because until now the only way to get a key was to write a
 * document into Firestore by hand. `POST /api/user/api-keys` shipped without a
 * caller.
 *
 * **The secret is shown once and is not recoverable.** Only its hash is stored,
 * so there is no endpoint that could return it again and no amount of UI can
 * change that. The create flow therefore has to treat the moment after
 * creation as the only chance the reader gets, which is what the revealed
 * panel below is for — it does not collapse on its own, and it says plainly
 * that closing it ends the opportunity.
 */

interface ApiKeyRow {
  keyId: string
  name: string
  scopes: string[]
  environment: 'live' | 'test'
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
  const [environment, setEnvironment] = useState<'live' | 'test'>('live')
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
        body: JSON.stringify({ name: name.trim(), environment }),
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

  const live = keys.filter(k => !k.revokedAt)
  const revoked = keys.filter(k => k.revokedAt)

  return (
    <PageShell>
      <PageHeader title={t('title')} description={t('subtitle')} />
      <div className="flex flex-col gap-8 max-w-3xl pt-6">
        {/* The one-time reveal. Deliberately not a toast and not a modal that
            closes on an outside click: this is the only moment the secret
            exists anywhere outside the caller's clipboard. */}
        {revealed && (
          <div className="flex flex-col gap-3 p-5 bg-flame-tint border border-flame rounded-[6px]">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-flame" />
              <span className="font-sans text-[15px] font-semibold text-ink">
                {t('reveal.title', { name: revealed.name })}
              </span>
            </div>
            <p className="font-sans text-[14px] leading-[22px] text-ink-soft">
              {t('reveal.body')}
            </p>
            <div className="flex items-center gap-2">
              <code className="flex-1 px-3 py-2.5 bg-ink text-paper rounded-[4px] font-mono text-[12.5px] break-all">
                {revealed.token}
              </code>
              <RaisedButton onClick={copy} variant="neutral" className="shrink-0">
                {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                {copied ? t('reveal.copied') : t('reveal.copy')}
              </RaisedButton>
            </div>
            <button
              onClick={() => setRevealed(null)}
              className="self-start font-sans text-[13px] text-ink-soft underline underline-offset-2 hover:text-ink"
            >
              {t('reveal.dismiss')}
            </button>
          </div>
        )}

        {/* Create */}
        <div className="flex flex-col gap-3">
          <h2 className="font-sans text-[16px] font-semibold text-ink">{t('create.title')}</h2>
          <p className="font-sans text-[14px] leading-[22px] text-ink-soft">
            {t('create.body')}{' '}
            <Link href="/docs/api" className="underline underline-offset-2 hover:text-ink">
              {t('create.docsLink')}
            </Link>
          </p>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              value={name}
              onChange={e => setName(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && void create()}
              placeholder={t('create.placeholder')}
              maxLength={60}
              className="flex-1 px-3 py-2.5 bg-paper border border-rule rounded-[4px] font-sans text-[14px] text-ink placeholder:text-ink-muted focus:outline-none focus:border-ink"
            />
            <select
              value={environment}
              onChange={e => setEnvironment(e.target.value as 'live' | 'test')}
              className="px-3 py-2.5 bg-paper border border-rule rounded-[4px] font-sans text-[14px] text-ink focus:outline-none focus:border-ink"
            >
              <option value="live">{t('create.live')}</option>
              <option value="test">{t('create.test')}</option>
            </select>
            <RaisedButton onClick={() => void create()} disabled={creating || !name.trim()}>
              {creating ? <Loader className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              {t('create.button')}
            </RaisedButton>
          </div>
          {environment === 'test' && (
            <p className="font-sans text-[13px] leading-[21px] text-ink-soft">{t('create.testNote')}</p>
          )}
        </div>

        <KeyList
          title={t('list.active')}
          empty={t('list.emptyActive')}
          rows={live}
          busyKeyId={busyKeyId}
          onRevoke={revoke}
          t={t}
        />

        {revoked.length > 0 && (
          <KeyList title={t('list.revoked')} rows={revoked} busyKeyId={null} t={t} />
        )}
      </div>
    </PageShell>
  )
}

function KeyList({
  title,
  empty,
  rows,
  busyKeyId,
  onRevoke,
  t,
}: {
  title: string
  empty?: string
  rows: ApiKeyRow[]
  busyKeyId: string | null
  onRevoke?: (key: ApiKeyRow) => void
  t: ReturnType<typeof useTranslations>
}) {
  return (
    <div className="flex flex-col gap-3">
      <h2 className="font-sans text-[16px] font-semibold text-ink">{title}</h2>
      {rows.length === 0 && empty ? (
        <p className="font-sans text-[14px] text-ink-soft">{empty}</p>
      ) : (
        <ul className="flex flex-col border border-rule rounded-[6px] overflow-hidden">
          {rows.map(key => (
            <li
              key={key.keyId}
              className="flex items-center gap-4 px-4 py-3.5 border-b border-rule last:border-b-0 bg-paper"
            >
              <div className="flex-1 min-w-0 flex flex-col gap-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-sans text-[14.5px] font-semibold text-ink">{key.name}</span>
                  {key.environment === 'test' && (
                    <span className="px-1.5 py-0.5 bg-band rounded-[3px] font-mono text-[10px] uppercase tracking-wide text-ink-soft">
                      {t('list.testBadge')}
                    </span>
                  )}
                </div>
                {/* The public half only. The secret was never stored. */}
                <code className="font-mono text-[12px] text-ink-muted truncate">{key.prefix}…</code>
                <span className="font-sans text-[12.5px] text-ink-muted">
                  {key.revokedAt
                    ? t('list.revokedAt', { date: formatDate(key.revokedAt) })
                    : key.lastUsedAt
                      ? t('list.lastUsed', { date: formatDate(key.lastUsedAt) })
                      : t('list.neverUsed')}
                  {' · '}
                  {key.scopes.join(', ')}
                </span>
              </div>
              {onRevoke && (
                <button
                  onClick={() => onRevoke(key)}
                  disabled={busyKeyId === key.keyId}
                  aria-label={t('list.revoke')}
                  className="shrink-0 p-2 rounded-[4px] text-ink-muted hover:text-[#B3261E] hover:bg-band transition-colors disabled:opacity-50"
                >
                  {busyKeyId === key.keyId ? (
                    <Loader className="w-4 h-4 animate-spin" />
                  ) : (
                    <Trash2 className="w-4 h-4" />
                  )}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}
