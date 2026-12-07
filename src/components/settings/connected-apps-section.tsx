'use client'

import { useCallback, useEffect, useState } from 'react'
import Image from 'next/image'
import { ArrowUpRight, KeyRound, Plug } from 'lucide-react'
import { toast } from 'sonner'
import { useLocale, useTranslations } from 'next-intl'
import { useAuth } from '@/components/auth/auth-context'
import { Link } from '@/i18n/routing'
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
import { flatButtonClass } from '@/components/ui/flat-button'
import { useAuthedJson } from '@/components/developer/use-authed-json'
import { formatDay, useAgo } from '@/components/developer/developer-time'
import { reportHandledError } from '@/lib/error-reporting'
import { resolveMcpClient } from '@/lib/mcp-install'
import { cn } from '@/lib/utils'
import { SettingsCard, SettingsRow, SettingsSection } from './settings-ui'

/**
 * Settings · Connected apps: the AI assistants that signed in to this account
 * through OAuth (`GET /api/user/mcp-clients`), each with Revoke behind a
 * confirmation (`DELETE /api/user/mcp-clients/[clientId]`), and a way to the
 * API keys, which are revoked on the Developer page. The consent screen and the
 * privacy page both send people here to revoke an AI's access.
 *
 * The browser only ever holds a client id, a name and dates: no token, no hash.
 */

export interface AiConnection {
  clientId: string
  clientName: string
  createdAt: string | null
  connectedAt: string | null
  lastActiveAt: string | null
  surface: string | null
}

export function ConnectedAppsSection({ workspaceId }: { workspaceId: string }) {
  const t = useTranslations('settings.page.apps')
  const { user } = useAuth()
  const call = useAuthedJson()
  const [connections, setConnections] = useState<AiConnection[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [confirming, setConfirming] = useState<{ connection: AiConnection; name: string } | null>(null)
  const [revoking, setRevoking] = useState(false)

  const load = useCallback(async () => {
    try {
      const data = await call('/api/user/mcp-clients')
      setConnections(Array.isArray(data.clients) ? data.clients : [])
      setFailed(false)
    } catch (error) {
      reportHandledError(error, 'ui.settings.connected_apps.list')
      setFailed(true)
      setConnections([])
    }
  }, [call])

  useEffect(() => {
    if (user) void load()
  }, [user, load])

  const revoke = async () => {
    if (!confirming || revoking) return
    const { connection, name } = confirming
    setRevoking(true)
    try {
      await call(`/api/user/mcp-clients/${encodeURIComponent(connection.clientId)}`, { method: 'DELETE' })
      setConnections((list) => (list ?? []).filter((c) => c.clientId !== connection.clientId))
      setConfirming(null)
      toast.success(t('revoked', { name }))
    } catch (error) {
      reportHandledError(error, 'ui.settings.connected_apps.revoke')
      toast.error(t('revokeFailed', { name }))
    } finally {
      setRevoking(false)
    }
  }

  return (
    <SettingsSection
      id="apps"
      title={t('title')}
      tag={connections && connections.length > 0 ? t('count', { count: connections.length }) : undefined}
      description={t('description')}
    >
      <SettingsCard>
        {connections === null ? (
          <p className="px-4 py-3.5 font-sans text-[13px] text-ink-muted">{t('loading')}</p>
        ) : failed ? (
          <p className="px-4 py-3.5 font-sans text-[13px] text-ink-muted">{t('loadFailed')}</p>
        ) : connections.length === 0 ? (
          <p className="px-4 py-3.5 font-sans text-[13px] text-ink-muted">{t('empty')}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-rule">
            {connections.map((connection) => (
              <ConnectionRow
                key={connection.clientId}
                connection={connection}
                onRevoke={(name) => setConfirming({ connection, name })}
              />
            ))}
          </ul>
        )}
        <SettingsRow label={t('apiKeysLabel')} hint={t('apiKeysHint')} stack={false}>
          <Link href={`/workspace/${workspaceId}/api-keys` as never} className={flatButtonClass('neutral', 'sm', 'shrink-0')}>
            <KeyRound className="w-3.5 h-3.5" aria-hidden />
            <span className="hidden sm:inline">{t('apiKeysCta')}</span>
            <ArrowUpRight className="w-3 h-3 text-ink-warm" aria-hidden />
          </Link>
        </SettingsRow>
      </SettingsCard>

      <AlertDialog open={confirming !== null} onOpenChange={(open) => !open && !revoking && setConfirming(null)}>
        <AlertDialogContent className="max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[18px]">{t('confirmTitle', { name: confirming?.name ?? '' })}</AlertDialogTitle>
            <AlertDialogDescription>{t('confirmBody', { name: confirming?.name ?? '' })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={revoking}>{t('cancel')}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={revoking}
              onClick={(event) => {
                // Stays open until the server answers, so a failure is seen here.
                event.preventDefault()
                void revoke()
              }}
            >
              {revoking ? t('revoking') : t('confirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SettingsSection>
  )
}

function ConnectionRow({ connection, onRevoke }: { connection: AiConnection; onRevoke: (name: string) => void }) {
  const t = useTranslations('settings.page.apps')
  const locale = useLocale()
  const ago = useAgo()
  const meta = resolveMcpClient(connection)
  const name = meta?.name ?? (connection.clientName && connection.clientName !== 'Unknown Client' ? connection.clientName : t('unknownClient'))
  const since = connection.connectedAt ?? connection.createdAt
  const details = [
    since ? t('connected', { date: formatDay(since, locale) }) : null,
    connection.lastActiveAt ? t('lastUsed', { ago: ago(connection.lastActiveAt) }) : null,
  ].filter(Boolean)

  return (
    <li className="flex items-center gap-3 px-4 py-3.5">
      <span className="flex w-8 h-8 shrink-0 items-center justify-center rounded-[6px] border border-rule bg-paper">
        {meta?.logo ? (
          <Image src={meta.logo} alt="" width={18} height={18} unoptimized className={cn('w-[18px] h-[18px] object-contain', meta.invert && 'brightness-0')} />
        ) : (
          <Plug className="w-4 h-4 text-ink-muted" aria-hidden />
        )}
      </span>
      <span className="flex-1 min-w-0 flex flex-col gap-0.5">
        <span className="font-sans text-[13.5px] font-medium text-ink truncate">{name}</span>
        {details.length > 0 && (
          <span className="font-sans text-[12px] leading-[17px] text-ink-muted truncate">{details.join(' · ')}</span>
        )}
      </span>
      <button
        type="button"
        onClick={() => onRevoke(name)}
        aria-label={t('revokeNamed', { name })}
        className={flatButtonClass('neutral', 'sm', 'shrink-0 hover:text-danger hover:border-danger')}
      >
        {t('revoke')}
      </button>
    </li>
  )
}
