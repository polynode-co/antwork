'use client'

import { useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import { useTranslations } from 'next-intl'
import { Check, Loader2 } from 'lucide-react'
import { PLATFORM_BRAND } from '@/components/socials/platform-brand'
import { CLIENT_LINK_HEADER } from '@/lib/client-links/picker-headers'
import { reportHandledError } from '@/lib/error-reporting'
import { cn } from '@/lib/utils'

type PickerPlatform = 'linkedin' | 'facebook' | 'youtube' | 'google_business'

interface PickerAccount {
  id: string
  name: string
  handle?: string
  type?: 'personal' | 'organization' | 'page'
  profileImageUrl?: string | null
}

/**
 * Which accounts to connect, for a client who started the connect from their
 * client link: LinkedIn (a profile and its pages), Facebook (pages), YouTube
 * (channels) and Google Business Profile (locations) each return several from
 * one consent.
 *
 * The app's `AccountPickerModal` needs a signed-in user and prices the
 * selection for usage billing. A client has neither: they answer with their
 * link token (`x-antwork-client-link`), which the accounts and select routes
 * accept for the session their own link started, and the owner's Agency plan
 * bills extras on its own subscription, so there is no price to show.
 */
export function ClientAccountPicker({
  token,
  platform,
  sessionId,
  backHref,
  connectedHref,
}: {
  token: string
  platform: PickerPlatform
  sessionId: string
  backHref: string
  connectedHref: string
}) {
  const t = useTranslations('clientLink.select')
  const brand = PLATFORM_BRAND[platform]
  const [accounts, setAccounts] = useState<PickerAccount[] | null>(null)
  const [connectedIds, setConnectedIds] = useState<Set<string>>(new Set())
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [failed, setFailed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState(false)
  const loaded = useRef(false)

  useEffect(() => {
    if (loaded.current) return
    loaded.current = true
    void (async () => {
      try {
        const res = await fetch(`/api/socials/${platform}/accounts?sessionId=${encodeURIComponent(sessionId)}`, {
          headers: { [CLIENT_LINK_HEADER]: token },
        })
        if (!res.ok) {
          // error-reporting: log-only — an expired or spent session is the
          // common case; the page says to start again from the link
          setFailed(true)
          return
        }
        const body = (await res.json()) as { accounts?: PickerAccount[]; connectedAccountIds?: Array<string | number> }
        const rows = (body.accounts ?? []).map((a) => ({ ...a, id: String(a.id) }))
        const already = new Set((body.connectedAccountIds ?? []).map(String))
        setAccounts(rows)
        setConnectedIds(already)
        setSelected(new Set(rows.filter((a) => !already.has(a.id)).map((a) => a.id)))
      } catch (error) {
        reportHandledError(error, 'client_link.picker.load')
        setFailed(true)
      }
    })()
  }, [platform, sessionId, token])

  const toggle = (id: string) =>
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const connect = async () => {
    if (selected.size === 0) return
    setSaving(true)
    setSaveError(false)
    try {
      const res = await fetch(`/api/socials/${platform}/select`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', [CLIENT_LINK_HEADER]: token },
        body: JSON.stringify({ sessionId, selectedAccountIds: Array.from(selected) }),
      })
      if (!res.ok) {
        // error-reporting: log-only — the route reported anything that was ours
        setSaveError(true)
        return
      }
      window.location.assign(connectedHref)
    } catch (error) {
      reportHandledError(error, 'client_link.picker.connect')
      setSaveError(true)
    } finally {
      setSaving(false)
    }
  }

  const typeLabel = (account: PickerAccount) =>
    platform === 'linkedin'
      ? account.type === 'personal'
        ? t('typePersonal')
        : t('typeOrganization')
      : platform === 'youtube'
        ? t('typeChannel')
        : platform === 'google_business'
          ? t('typeLocation')
          : t('typePage')

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center gap-2.5">
        <Image src={brand.logo} alt="" width={22} height={22} className="h-[22px] w-[22px] object-contain" />
        <h1 className="font-sans text-[26px] font-normal leading-[1.2] tracking-[-0.02em] text-ink">
          {t('title', { platform: brand.name })}
        </h1>
      </div>

      {failed ? (
        <p className="font-sans text-[15px] leading-[1.6] text-ink-soft">{t('expired')}</p>
      ) : accounts === null ? (
        <p className="flex items-center gap-2 font-sans text-[14px] text-ink-muted">
          <Loader2 className="h-4 w-4 animate-spin" />
          {t('loading')}
        </p>
      ) : accounts.length === 0 ? (
        <p className="font-sans text-[15px] leading-[1.6] text-ink-soft">{t('none', { platform: brand.name })}</p>
      ) : (
        <>
          <p className="font-sans text-[15px] leading-[1.6] text-ink-soft">{t('intro')}</p>
          <div className="flex flex-col gap-2">
            {accounts.map((account) => {
              const isConnected = connectedIds.has(account.id)
              const isSelected = selected.has(account.id)
              return (
                <button
                  key={account.id}
                  type="button"
                  role="checkbox"
                  aria-checked={isConnected || isSelected}
                  disabled={isConnected}
                  onClick={() => toggle(account.id)}
                  className={cn(
                    'flex w-full items-center gap-3 border-[1.5px] bg-paper px-3.5 py-3 text-left transition-colors',
                    isConnected ? 'cursor-default border-[#D8D3C9] bg-band' : isSelected ? 'border-flame' : 'border-[#D8D3C9] hover:border-ink'
                  )}
                >
                  <span className="relative flex h-[30px] w-[30px] shrink-0 items-center justify-center overflow-hidden border border-[#D8D3C9] bg-band">
                    {account.profileImageUrl ? (
                      <Image src={account.profileImageUrl} alt="" fill className="object-cover" unoptimized />
                    ) : (
                      <Image src={brand.logo} alt="" width={15} height={15} className="h-[15px] w-[15px] object-contain" />
                    )}
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate font-sans text-[14px] font-semibold text-ink">{account.name}</span>
                    <span className="truncate font-mono text-[11px] text-ink-muted">
                      {isConnected ? t('alreadyConnected') : [typeLabel(account), account.handle].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  <span
                    className={cn(
                      'ml-auto flex h-4 w-4 shrink-0 items-center justify-center border-[1.5px]',
                      isConnected ? 'border-[#8C857D] bg-[#8C857D]' : isSelected ? 'border-flame bg-flame' : 'border-[#D8D3C9] bg-white'
                    )}
                  >
                    {(isConnected || isSelected) && <Check className={cn('h-2.5 w-2.5', isConnected ? 'text-white' : 'text-ink')} strokeWidth={3} />}
                  </span>
                </button>
              )
            })}
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => void connect()}
              disabled={saving || selected.size === 0}
              className="flex items-center gap-2 bg-flame px-4 py-[10px] font-sans text-[14px] font-semibold text-ink disabled:opacity-50"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {saving ? t('connecting') : t('connect')}
            </button>
          </div>
          {saveError && <p className="font-sans text-[13px] text-danger">{t('saveError')}</p>}
        </>
      )}

      <a href={backHref} className="font-sans text-[13px] font-semibold text-ink-soft hover:text-ink">
        ← {t('back')}
      </a>
    </div>
  )
}
