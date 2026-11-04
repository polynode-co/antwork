'use client'

import React from 'react'
import { useTranslations } from 'next-intl'
import { useAuth } from '@/components/auth/auth-context'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { reportClientFailure } from '@/lib/client-failure'
import { cn } from '@/lib/utils'
import type { SocialAccount } from '@/types/database'
import { PlatformOptionField } from './platform-option'

export interface SlackChannelChoice {
  id: string
  name: string
}

interface ChannelsAnswer {
  channels: Array<{ id: string; name: string }> | null
  defaultChannel: { id: string; name: string | null } | null
}

/**
 * The channel a Slack post goes to. Listed live from Slack (the channels the
 * person who connected the account is in); with none picked, the post goes to
 * the account's default, the channel of its last published post, which the
 * field shows as its placeholder. With neither, the post cannot publish.
 */
export function SlackChannelField({
  account,
  workspaceId,
  value,
  onChange,
  disabled,
}: {
  account: SocialAccount
  workspaceId: string
  value: SlackChannelChoice | undefined
  onChange: (accountId: string, channel: SlackChannelChoice) => void
  disabled?: boolean
}) {
  const t = useTranslations('compose.slackChannel')
  const { user } = useAuth()
  const [answer, setAnswer] = React.useState<ChannelsAnswer | null>(null)
  const [failed, setFailed] = React.useState(false)

  React.useEffect(() => {
    if (!user) return
    let cancelled = false
    void (async () => {
      try {
        const token = await user.getIdToken()
        const res = await fetch(
          `/api/socials/slack/channels?accountId=${encodeURIComponent(account.id)}&workspaceId=${encodeURIComponent(workspaceId)}`,
          { headers: { Authorization: `Bearer ${token}` } },
        )
        if (!res.ok) throw new Error(`Slack channels answered ${res.status}`)
        const data = (await res.json()) as ChannelsAnswer
        if (!cancelled) {
          setAnswer(data)
          setFailed(data.channels === null)
        }
      } catch (error) {
        reportClientFailure(error, 'compose.slack_channels', { accountId: account.id })
        if (!cancelled) setFailed(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [user, account.id, workspaceId])

  const channels = answer?.channels ?? []
  // The stored pick, kept in the list even if Slack did not return it (a
  // channel the person left), so the field never reads as empty while set.
  const options = value && !channels.some((c) => c.id === value.id) ? [{ id: value.id, name: value.name ? `#${value.name}` : value.id }, ...channels] : channels
  const fallback = answer?.defaultChannel
  const loading = !answer && !failed
  const placeholder = loading
    ? t('loading')
    : fallback
      ? `${fallback.name ?? fallback.id} (${t('default')})`
      : t('placeholder')

  return (
    <PlatformOptionField
      label={t('label')}
      hint={failed ? t('loadFailed') : answer && channels.length === 0 ? t('none') : !value && !fallback && !loading ? t('required') : undefined}
    >
      <Select
        value={value?.id ?? ''}
        onValueChange={(id) => {
          const picked = options.find((c) => c.id === id)
          if (picked) onChange(account.id, { id: picked.id, name: picked.name.replace(/^#/, '') })
        }}
        disabled={disabled || loading || options.length === 0}
      >
        <SelectTrigger className={cn((disabled || loading) && 'opacity-50 cursor-not-allowed')}>
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          {options.map((c) => (
            <SelectItem key={c.id} value={c.id}>
              {c.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </PlatformOptionField>
  )
}
