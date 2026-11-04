'use client'

import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { CircleAlert, CircleCheck, Loader, Send, Trash2 } from 'lucide-react'
import { useAuth } from '@/components/auth/auth-context'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { PageHeader, PageShell } from '@/components/ui/app-page'
import { Panel, PanelHeader, AppEmptyState, inputClass, labelClass } from '@/components/ui/app-surface'
import { RaisedButton } from '@/components/ui/raised-button'
import { SlackMark } from '@/components/slack/slack-mark'
import { cn } from '@/lib/utils'
import { SLACK_EVENTS, type PublicSlackConnection, type SlackEvent } from '@/lib/slack/types'

/**
 * Slack, in the sidebar's Developer group: where this workspace's drafts,
 * approvals, failures and reconnects are posted. "Add to Slack" installs the
 * Antwork Slack app (buttons in Slack); a pasted incoming webhook is the
 * fallback (links only). The engine is `src/lib/slack/connection.ts`.
 */

export function SlackPage({ workspaceId }: { workspaceId: string }) {
  const { user, loading: authLoading } = useAuth()
  const t = useTranslations('slack')
  const params = useSearchParams()

  const [connection, setConnection] = useState<PublicSlackConnection | null | undefined>(undefined)
  const [appAvailable, setAppAvailable] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [webhookUrl, setWebhookUrl] = useState('')
  const [showWebhook, setShowWebhook] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [confirmRemove, setConfirmRemove] = useState(false)

  const base = `/api/workspace/${workspaceId}/slack`

  const call = useCallback(
    async (path: string, init: RequestInit = {}) => {
      if (!user) throw new Error('Not signed in')
      const token = await user.getIdToken()
      const res = await fetch(`${base}${path}`, {
        ...init,
        headers: { Authorization: `Bearer ${token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
      })
      const data = await res
        .json()
        // error-reporting: log-only — a non-JSON answer falls through to the status check below.
        .catch(() => ({}))
      if (!res.ok) throw new Error(typeof data?.error === 'string' ? data.error : `Request failed (${res.status})`)
      return data
    },
    [user, base],
  )

  const load = useCallback(async () => {
    try {
      const data = await call('')
      setConnection(data.connection ?? null)
      setAppAvailable(!!data.appAvailable)
      setLoadError(null)
    } catch (error) {
      // error-reporting: log-only — a member without settings rights is refused here, and the page says so.
      setLoadError(error instanceof Error ? error.message : t('actionFailed'))
      setConnection(null)
    }
  }, [call, t])

  useEffect(() => {
    if (user) void load()
  }, [user, load])

  // Back from Slack's install page.
  useEffect(() => {
    const outcome = params.get('slack')
    if (outcome === 'connected') toast.success(t('toast.connected'))
    else if (outcome === 'error') toast.error(params.get('reason') || t('actionFailed'))
    else if (outcome === 'cancelled') toast(t('toast.cancelled'))
  }, [params, t])

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key)
    try {
      await fn()
    } catch (error) {
      // error-reporting: log-only — the routes answer refusals (a bad webhook
      // URL, Slack saying no) as sentences the toast shows; their own 5xx is
      // already reported server-side by `serverErrorResponse`.
      toast.error(error instanceof Error ? error.message : t('actionFailed'))
    } finally {
      setBusy(null)
    }
  }

  const install = () =>
    run('install', async () => {
      const data = await call('/install', { method: 'POST' })
      window.location.assign(data.url)
    })

  const saveWebhook = () =>
    run('webhook', async () => {
      const data = await call('', { method: 'PUT', body: JSON.stringify({ webhookUrl }) })
      setConnection(data.connection)
      setWebhookUrl('')
      setShowWebhook(false)
      toast.success(t('toast.webhookConnected'))
    })

  const toggle = (event: SlackEvent, on: boolean) =>
    run('events', async () => {
      const current = connection?.events ?? []
      const events = on ? [...current, event] : current.filter(e => e !== event)
      const data = await call('', { method: 'PATCH', body: JSON.stringify({ events }) })
      setConnection(data.connection)
    })

  const test = () =>
    run('test', async () => {
      const data = await call('/test', { method: 'POST' })
      if (data.ok) toast.success(t('toast.testSent'))
      else toast.error(data.error ?? t('actionFailed'))
      await load()
    })

  const remove = () =>
    run('remove', async () => {
      await call('', { method: 'DELETE' })
      setConnection(null)
      setConfirmRemove(false)
      toast.success(t('toast.disconnected'))
    })

  if (authLoading || connection === undefined) return <BrandedLoading />

  return (
    <PageShell bleed>
      <div className="shrink-0 px-4 sm:px-6 md:px-10 pt-6 md:pt-8">
        <PageHeader look="landing" eyebrow={t('eyebrow')} title={t('title')} description={t('subtitle')} />
      </div>

      <div className="flex-1 min-h-0 overflow-auto px-4 sm:px-6 md:px-10 pb-10">
        <div className="flex flex-col gap-5 pt-6 max-w-[760px]">
          {loadError ? (
            <Panel>
              <AppEmptyState icon={CircleAlert} title={t('refusedTitle')} description={loadError} />
            </Panel>
          ) : connection ? (
            <>
              <Panel>
                <PanelHeader title={t('connected.title')} />
                <div className="flex flex-col gap-4 p-4">
                  <div className="flex items-start gap-3">
                    <SlackMark className="w-6 h-6 mt-0.5 shrink-0" />
                    <div className="flex flex-col gap-1 min-w-0">
                      <p className="font-sans text-[14px] text-ink">
                        {connection.kind === 'app'
                          ? t('connected.app', { channel: connection.channelName ?? '?', team: connection.teamName ?? 'Slack' })
                          : t('connected.webhook')}
                      </p>
                      <p className={cn('flex items-center gap-1.5 font-sans text-[12.5px]', connection.status === 'active' && !connection.lastError ? 'text-ink-muted' : 'text-danger')}>
                        {connection.status === 'active' && !connection.lastError ? (
                          <CircleCheck className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <CircleAlert className="w-3.5 h-3.5 shrink-0" />
                        )}
                        {connection.lastError
                          ? connection.lastError
                          : connection.lastPostedAt
                            ? t('connected.lastPosted', { date: new Date(connection.lastPostedAt).toLocaleString() })
                            : t('connected.nothingYet')}
                      </p>
                      {connection.kind === 'webhook' && <p className="font-sans text-[12.5px] text-ink-muted">{t('connected.webhookNote')}</p>}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <RaisedButton onClick={test} disabled={busy !== null} className="gap-2 px-3.5 py-2 text-[13px]">
                      {busy === 'test' ? <Loader className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                      {t('connected.test')}
                    </RaisedButton>
                    {appAvailable && connection.kind === 'webhook' && (
                      <RaisedButton onClick={install} disabled={busy !== null} className="gap-2 px-3.5 py-2 text-[13px]">
                        <SlackMark className="w-3.5 h-3.5" />
                        {t('connected.upgrade')}
                      </RaisedButton>
                    )}
                    {confirmRemove ? (
                      <span className="flex items-center gap-2">
                        <span className="font-sans text-[13px] text-ink-soft">{t('connected.removeConfirm')}</span>
                        <RaisedButton variant="primary" onClick={remove} disabled={busy !== null} className="px-3 py-2 text-[13px]">
                          {t('connected.remove')}
                        </RaisedButton>
                        <button onClick={() => setConfirmRemove(false)} className="font-sans text-[13px] text-ink-muted hover:text-ink">
                          {t('cancel')}
                        </button>
                      </span>
                    ) : (
                      <button
                        onClick={() => setConfirmRemove(true)}
                        className="inline-flex items-center gap-1.5 px-2 py-2 font-sans text-[13px] text-ink-muted hover:text-danger"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        {t('connected.remove')}
                      </button>
                    )}
                  </div>
                </div>
              </Panel>

              <Panel>
                <PanelHeader title={t('events.title')} />
                <div className="flex flex-col gap-3 p-4">
                  {SLACK_EVENTS.map(event => {
                    const on = connection.events.includes(event)
                    return (
                      <label key={event} className={cn('flex items-start gap-2.5 cursor-pointer', busy === 'events' && 'cursor-wait opacity-70')}>
                        <input
                          type="checkbox"
                          className="w-4 h-4 mt-0.5 accent-[#FF6D1F] shrink-0"
                          checked={on}
                          disabled={busy !== null}
                          onChange={e => void toggle(event, e.target.checked)}
                        />
                        <span className="flex flex-col">
                          <span className={cn('font-sans text-[13.5px]', on ? 'text-ink font-semibold' : 'text-ink-soft')}>{t(`events.${event}.label`)}</span>
                          <span className="font-sans text-[12.5px] text-ink-muted">
                            {t(`events.${event}.${connection.kind === 'app' ? 'app' : 'webhook'}`)}
                          </span>
                        </span>
                      </label>
                    )
                  })}
                </div>
              </Panel>
            </>
          ) : (
            <Panel>
              <PanelHeader title={t('connect.title')} />
              <div className="flex flex-col gap-4 p-4">
                <p className="font-sans text-[13px] leading-[1.55] text-ink-soft">{t('connect.body')}</p>
                <ul className="flex flex-col gap-1.5 font-sans text-[13px] text-ink-soft list-disc pl-5">
                  <li>{t('connect.points.drafts')}</li>
                  <li>{t('connect.points.approvals')}</li>
                  <li>{t('connect.points.failures')}</li>
                  <li>{t('connect.points.command')}</li>
                </ul>
                {appAvailable && (
                  <div>
                    <RaisedButton variant="primary" onClick={install} disabled={busy !== null} className="gap-2 px-4 py-2.5 text-[13px] font-semibold">
                      {busy === 'install' ? <Loader className="w-4 h-4 animate-spin" /> : <SlackMark className="w-4 h-4" />}
                      {t('connect.add')}
                    </RaisedButton>
                  </div>
                )}
                {appAvailable && !showWebhook ? (
                  <button onClick={() => setShowWebhook(true)} className="self-start font-sans text-[12.5px] text-ink-muted underline underline-offset-2 hover:text-ink">
                    {t('connect.orWebhook')}
                  </button>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="slack-webhook" className={labelClass}>{t('connect.webhookLabel')}</label>
                    <p className="font-sans text-[12.5px] leading-[1.5] text-ink-muted">{t('connect.webhookHelp')}</p>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        id="slack-webhook"
                        value={webhookUrl}
                        onChange={e => setWebhookUrl(e.target.value)}
                        placeholder="https://hooks.slack.com/services/…"
                        maxLength={500}
                        className={cn(inputClass, 'flex-1')}
                      />
                      <RaisedButton onClick={saveWebhook} disabled={busy !== null || !webhookUrl.trim()} className="gap-2 px-4 py-2.5 text-[13px]">
                        {busy === 'webhook' && <Loader className="w-3.5 h-3.5 animate-spin" />}
                        {t('connect.webhookSave')}
                      </RaisedButton>
                    </div>
                  </div>
                )}
              </div>
            </Panel>
          )}
        </div>
      </div>
    </PageShell>
  )
}
