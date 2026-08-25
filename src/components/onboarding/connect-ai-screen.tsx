'use client'

import React from 'react'
import Image from 'next/image'
import { useTranslations } from 'next-intl'
import { useRouter } from '@/i18n/routing'
import { InstallPanel, useConnectedClientsPolling } from './install-panel'
import { UserMenu } from '@/components/navigation/user-menu'

interface Props {
  workspaceId: string
  /** Where to send the user once they finish or skip. */
  continueHref: string
  /** Optionally preselect a specific client (e.g. ?client=cursor). */
  preselectedClientId?: string | null
  /** When true, the user can't bail out without connecting an AI — the
   *  top-right action is hidden until a client is detected. Used by the
   *  workspace-level gate. */
  requireConnection?: boolean
}

export function ConnectAiScreen({ continueHref, preselectedClientId, requireConnection = false }: Props) {
  const t = useTranslations('aiNative.connectAiScreen')
  const router = useRouter()
  const handleContinue = () => router.push(continueHref as never)

  // Drives copy + button label. Treats null (pre-first-poll) as "no clients
  // yet" so the page renders consistently before the API responds.
  const connected = useConnectedClientsPolling('authenticated')
  const hasConnected = (connected?.length ?? 0) > 0
  const showAction = hasConnected || !requireConnection

  return (
    <div className="min-h-screen bg-[#FDFCF9] text-[#1A1A1A]">
      {/* Top bar */}
      <header className="flex items-center justify-between px-6 md:px-12 py-5 border-b border-[#E5E2DC]">
        <div className="flex items-center gap-2.5">
          <Image
            src="/logo.svg"
            alt="Antwork"
            width={32}
            height={32}
            className="w-8 h-8"
            priority
          />
          <span className="text-[20px] font-bold text-[#1A1A1A]">Antwork</span>
        </div>
        <div className="flex items-center gap-5">
          {showAction ? (
            <button
              onClick={handleContinue}
              className="font-sans text-[13px] text-[#777777] hover:text-[#1A1A1A] transition-colors"
            >
              {hasConnected ? t('actionDone') : t('actionSkip')} →
            </button>
          ) : null}
          <UserMenu />
        </div>
      </header>

      <main className="max-w-[1100px] mx-auto px-6 md:px-12 py-12 md:py-16 flex flex-col gap-12">
        {/* Headline */}
        <div className="flex flex-col gap-4 max-w-[760px]">
          <span
            className={`font-sans text-[11px] font-bold tracking-[0.25em] ${
              hasConnected ? 'text-[#16A34A]' : 'text-[#FF6D1F]'
            }`}
          >
            {hasConnected ? t('eyebrowConnected') : t('eyebrowIdle')}
          </span>
          <h1 className="font-semibold text-[#1A1A1A] text-[40px] md:text-[56px] leading-[1.05] tracking-[-0.015em]">
            {/* The line break is part of the message, not the markup — where a
                two-line hero breaks depends on the language, and English's
                break point is wrong for anything longer. */}
            {hasConnected
              ? t('headingConnected')
              : t.rich('headingIdle', { br: () => <br /> })}
          </h1>
          <p className="font-sans text-[#555555] text-[16px] leading-[1.6] max-w-[600px]">
            {hasConnected ? t('bodyConnected') : t('bodyIdle')}
          </p>
        </div>

        <InstallPanel
          mode="authenticated"
          preselectedClientId={preselectedClientId}
          onContinue={handleContinue}
        />
      </main>
    </div>
  )
}
