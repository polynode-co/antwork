'use client'

import React, { useState } from 'react'
import { useTranslations } from 'next-intl'
import { ArrowRight, Loader2, Server, Trash2 } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { isAllowedRedirectUri } from '@/lib/oauth-redirect-uri'
import { reportHandledError } from '@/lib/error-reporting'

/**
 * "Use my self-hosted Antwork" on the consent page: answer the AI app's
 * request with an instance URL and an API key minted on that instance instead
 * of an Antwork account (`agent-service/app/relay/`). The agent service checks
 * the instance, seals the key, and returns the client's redirect with a code,
 * as Allow does. Disconnect takes the same URL and key and deletes the stored
 * copy. Neither needs anyone signed in here.
 */

/** Refusal codes the agent service answers with (`InstanceError` reasons). */
const KNOWN_ERRORS = new Set([
  'invalid_url',
  'invalid_key',
  'blocked_host',
  'unreachable',
  'timeout',
  'redirected',
  'not_antwork',
  'key_rejected',
  'version_too_old',
  'response_too_large',
  'unavailable',
  'relay_off',
  'authorization_expired',
  'temporarily_unavailable',
])

const LABEL = 'font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#8C857D]'
const INPUT =
  'w-full h-11 px-3 bg-paper border-[1.5px] border-[#D8D3C9] rounded-[4px] text-[14px] text-ink placeholder:text-ink-faint focus:outline-none focus:border-ink transition-colors disabled:opacity-50'

/** The refusal code in an agent-service error body, or null. */
export function refusalCode(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null
  const detail = (body as { detail?: unknown }).detail
  if (detail && typeof detail === 'object') {
    const code = (detail as { error?: unknown }).error
    if (typeof code === 'string') return code
  }
  return null
}

export function SelfHostedConnect({
  agentUrl,
  requestId,
  clientLabel,
  onRedirect,
}: {
  agentUrl: string
  requestId: string
  clientLabel: string
  /** Called just before the browser leaves for the client's redirect. */
  onRedirect: () => void
}) {
  const t = useTranslations('oauthConsent.selfHosted')
  const [mode, setMode] = useState<'connect' | 'disconnect'>('connect')
  const [instanceUrl, setInstanceUrl] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [deleted, setDeleted] = useState<number | null>(null)

  const errorText = (code: string | null) => t(`errors.${code && KNOWN_ERRORS.has(code) ? code : 'generic'}`)

  const post = async (path: string, body: Record<string, string>) => {
    const response = await fetch(`${agentUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    // error-reporting: log-only — a non-JSON body is answered by the generic message below.
    const data = await response.json().catch(() => ({}))
    return { response, data }
  }

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const { response, data } = await post('/oauth/self-hosted', {
        request: requestId,
        instance_url: instanceUrl.trim(),
        api_key: apiKey.trim(),
      })
      if (!response.ok) {
        // error-reporting: log-only — the instance or the input, counted server-side as `self_hosted_relay_error`.
        setError(errorText(response.status === 429 ? 'temporarily_unavailable' : refusalCode(data)))
        return
      }
      const redirect = typeof data.redirect_uri === 'string' ? data.redirect_uri : ''
      if (!redirect || !isAllowedRedirectUri(redirect)) {
        setError(errorText(null))
        return
      }
      onRedirect()
      window.location.href = redirect
    } catch (err) {
      reportHandledError(err, 'oauth_consent_page.self_hosted_connect')
      setError(errorText(null))
    } finally {
      setBusy(false)
    }
  }

  const handleDisconnect = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    setDeleted(null)
    try {
      const { response, data } = await post('/oauth/self-hosted/disconnect', {
        instance_url: instanceUrl.trim(),
        api_key: apiKey.trim(),
      })
      if (!response.ok) {
        // error-reporting: log-only — the input, answered with its message.
        setError(errorText(response.status === 429 ? 'temporarily_unavailable' : refusalCode(data)))
        return
      }
      setDeleted(typeof data.deleted === 'number' ? data.deleted : 0)
      setApiKey('')
    } catch (err) {
      reportHandledError(err, 'oauth_consent_page.self_hosted_disconnect')
      setError(errorText(null))
    } finally {
      setBusy(false)
    }
  }

  const connecting = mode === 'connect'

  return (
    <div className="w-full max-w-[520px] mt-4 bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_3px_0_0_theme(colors.lift)] overflow-hidden">
      <div className="flex flex-col gap-2 px-5 sm:px-9 pt-6 pb-4">
        <p className={`${LABEL} flex items-center gap-2`}>
          <Server className="w-[12px] h-[12px] text-flame" aria-hidden />
          {connecting ? t('eyebrow') : t('disconnectEyebrow')}
        </p>
        <h2 className="font-ibm-plex text-[22px] leading-[1.15] font-bold text-ink">
          {connecting ? t('title') : t('disconnectTitle')}
        </h2>
        <p className="text-[13.5px] leading-[1.55] text-ink-soft">
          {connecting ? t('body', { client: clientLabel }) : t('disconnectBody')}
        </p>
      </div>

      <form
        onSubmit={connecting ? handleConnect : handleDisconnect}
        className="flex flex-col gap-3 px-5 sm:px-9 pb-5"
      >
        <label className="flex flex-col gap-1.5">
          <span className={LABEL}>{t('urlLabel')}</span>
          <input
            type="url"
            required
            inputMode="url"
            autoComplete="url"
            spellCheck={false}
            placeholder={t('urlPlaceholder')}
            value={instanceUrl}
            onChange={(e) => setInstanceUrl(e.target.value)}
            disabled={busy}
            className={INPUT}
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className={LABEL}>{t('keyLabel')}</span>
          <input
            type="password"
            required
            autoComplete="off"
            spellCheck={false}
            placeholder="ak_…"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            disabled={busy}
            className={`${INPUT} font-mono`}
          />
          <span className="text-[12px] leading-[1.45] text-ink-muted">{t('keyHint')}</span>
        </label>

        {error && (
          <div role="alert" className="px-3 py-2 border border-[#F5C2C2] bg-[#FDF2F2] rounded-[3px] text-[12.5px] text-danger">
            {error}
          </div>
        )}
        {deleted !== null && !error && (
          <div role="status" className="px-3 py-2 border border-[#BBE3C9] bg-paper rounded-[3px] text-[12.5px] text-ink">
            {t('deleted', { count: deleted })}
          </div>
        )}

        <button
          type="submit"
          disabled={busy || !instanceUrl || !apiKey}
          className={raisedButtonClass(connecting ? 'primary' : 'neutral', 'md', 'w-full justify-center')}
        >
          {busy ? (
            <>
              <Loader2 className="w-[15px] h-[15px] animate-spin" />
              {connecting ? t('connecting') : t('disconnecting')}
            </>
          ) : connecting ? (
            <>
              {t('connect')}
              <ArrowRight className="w-[15px] h-[15px]" />
            </>
          ) : (
            <>
              <Trash2 className="w-[15px] h-[15px]" />
              {t('disconnect')}
            </>
          )}
        </button>

        <p className="text-[12px] leading-[1.5] text-ink-muted">{t('security')}</p>
      </form>

      <div className="flex items-center justify-between gap-3 px-5 sm:px-9 py-3 bg-band border-t-[1.5px] border-[#D8D3C9] text-[12.5px]">
        <button
          type="button"
          onClick={() => {
            setMode(connecting ? 'disconnect' : 'connect')
            setError(null)
            setDeleted(null)
          }}
          disabled={busy}
          className="font-semibold text-ink-muted hover:text-ink transition-colors disabled:opacity-50"
        >
          {connecting ? t('toDisconnect') : t('toConnect')}
        </button>
        <Link href="/docs/self-hosting#connect-your-instance" className="font-semibold text-flame hover:underline">
          {t('docs')} →
        </Link>
      </div>
    </div>
  )
}
