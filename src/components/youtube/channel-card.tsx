'use client'

import React from 'react'
import { useTranslations } from 'next-intl'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import { Link } from '@/i18n/routing'
import type { ReviewChannel } from '@/lib/youtube-uploads/list'
import { flatButtonClass } from '@/components/ui/flat-button'
import { Segmented } from './segmented'

function Avatar({ channel }: { channel: ReviewChannel }) {
  const [broken, setBroken] = React.useState(false)
  return channel.avatarUrl && !broken ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={channel.avatarUrl} alt="" className="h-7 w-7 shrink-0 rounded-full object-cover" onError={() => setBroken(true)} />
  ) : (
    <span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ink font-sans text-[12px] font-semibold text-flame">
      {channel.name.charAt(0).toUpperCase()}
    </span>
  )
}

/** Where the next videos go, and the settings each one starts with. */
export function ChannelCard({
  workspaceId,
  channels,
  channel,
  onChannel,
  onDefaults,
  reminders,
  onReminders,
}: {
  workspaceId: string
  channels: ReviewChannel[]
  channel: ReviewChannel | null
  onChannel: (id: string) => void
  onDefaults: (defaults: ReviewChannel['defaults']) => void
  /** Only the owner gets the emails, so only they see the switch. */
  reminders: { on: boolean } | null
  onReminders: (on: boolean) => void
}) {
  const t = useTranslations('youtubeReview')
  if (!channel) {
    return (
      <Link href={`/workspace/${workspaceId}/connections` as never} className={flatButtonClass('primary', 'sm', 'h-[42px] w-full px-4 text-[13.5px] font-semibold md:w-auto')}>
        {t('channel.connect')}
      </Link>
    )
  }
  const { privacyStatus = 'public', madeForKids } = channel.defaults
  const connected = channels.filter((c) => c.connected)
  return (
    <div className="flex w-full items-center gap-2.5 rounded-[8px] border border-rule bg-white py-2 pl-3 pr-1.5 md:w-auto">
      <Avatar channel={channel} />
      <div className="min-w-0 flex-1">
        <p className="truncate font-sans text-[13px] font-semibold leading-[1.25] text-ink">{channel.name}</p>
        <p className="truncate font-sans text-[12px] leading-[1.3] text-ink-soft">
          {t(`visibility.${privacyStatus as 'public'}`)}
          {madeForKids === undefined ? '' : `, ${t(madeForKids ? 'channel.forKids' : 'channel.notForKids')}`}
        </p>
      </div>
      <Popover>
        <PopoverTrigger className="rounded-[4px] px-1.5 py-1 font-sans text-[13px] font-semibold text-ink hover:bg-band focus:outline-none focus-visible:ring-2 focus-visible:ring-flame/40">
          {t('channel.change')}
        </PopoverTrigger>
        <PopoverContent align="end" className="flex w-[300px] flex-col gap-4 rounded-[8px] border border-rule bg-white p-4 text-ink shadow-lg">
          {connected.length > 1 && (
            <div role="radiogroup" aria-label={t('fields.channel')} className="flex flex-col gap-1">
              {connected.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  role="radio"
                  aria-checked={c.id === channel.id}
                  onClick={() => onChannel(c.id)}
                  className={cn('flex items-center gap-2.5 rounded-[6px] px-2 py-1.5 text-left font-sans text-[13px]', c.id === channel.id ? 'bg-band font-semibold' : 'hover:bg-band')}
                >
                  <Avatar channel={c} />
                  <span className="truncate">{c.name}</span>
                </button>
              ))}
            </div>
          )}
          <p className="font-sans text-[12.5px] leading-[1.45] text-ink-soft">{t('channel.startWith')}</p>
          <div className="flex flex-col gap-2">
            <span className="font-sans text-[13px] font-semibold">{t('fields.visibility')}</span>
            <Segmented
              label={t('fields.visibility')}
              options={(['public', 'unlisted', 'private'] as const).map((value) => ({ value, label: t(`visibility.${value}`) }))}
              value={privacyStatus as 'public'}
              onChange={(value) => onDefaults({ ...channel.defaults, privacyStatus: value })}
            />
          </div>
          <div className="flex flex-col gap-2">
            <span className="font-sans text-[13px] font-semibold">{t('fields.kids')}</span>
            <Segmented
              label={t('fields.kids')}
              options={[
                { value: 'yes' as const, label: t('yes') },
                { value: 'no' as const, label: t('no') },
              ]}
              value={madeForKids === undefined ? null : madeForKids ? 'yes' : 'no'}
              onChange={(value) => onDefaults({ ...channel.defaults, madeForKids: value === 'yes' })}
            />
          </div>
          {reminders && (
            <label className="flex cursor-pointer items-center justify-between gap-3 border-t border-rule pt-4">
              <span className="flex flex-col gap-0.5">
                <span className="font-sans text-[13px] font-semibold">{t('reminders.label')}</span>
                <span className="font-sans text-[12.5px] leading-[1.45] text-ink-soft">{t('reminders.help')}</span>
              </span>
              <Switch checked={reminders.on} onCheckedChange={onReminders} aria-label={t('reminders.label')} />
            </label>
          )}
        </PopoverContent>
      </Popover>
    </div>
  )
}
