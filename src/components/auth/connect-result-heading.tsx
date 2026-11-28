'use client'

import { CheckCircle2, CircleAlert, MousePointerClick } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { PLATFORM_BRAND, type SocialPlatform } from '@/components/socials/platform-brand'
import type { SignedOutConnectResult } from '@/lib/socials/signed-out-connect-result'

function platformName(platform: string | null): string | null {
  return platform && platform in PLATFORM_BRAND ? PLATFORM_BRAND[platform as SocialPlatform].name : null
}

/**
 * The sign-in page's heading when the browser came back from a social connect
 * signed out (#3574): what the connect did, in place of "sign in". Says only
 * what the callback's params say. `fromChat` is the `antwork_connect_origin`
 * cookie: the connect started from a link an AI handed out.
 */
export function ConnectResultHeading({ result, fromChat }: { result: SignedOutConnectResult; fromChat: boolean }) {
  const t = useTranslations('login.connectResult')
  const name = platformName(result.platform)

  let title: string
  let body: string
  if (result.kind === 'connected') {
    title = result.already
      ? name ? t('alreadyTitle', { platform: name }) : t('alreadyTitleGeneric')
      : name ? t('connectedTitle', { platform: name }) : t('connectedTitleGeneric')
    body = fromChat ? t('connectedBodyChat') : t('connectedBody')
  } else if (result.kind === 'select') {
    title = name ? t('selectTitle', { platform: name }) : t('selectTitleGeneric')
    body = t('selectBody')
  } else {
    title = name ? t('refusedTitle', { platform: name }) : t('refusedTitleGeneric')
    body = t(`reasons.${result.reason}`)
  }

  const Icon = result.kind === 'connected' ? CheckCircle2 : result.kind === 'select' ? MousePointerClick : CircleAlert
  const tone = result.kind === 'connected' ? 'text-[#16A34A]' : result.kind === 'select' ? 'text-[#FF6D1F]' : 'text-[#B42318]'

  return (
    <div role="status" className="flex flex-col items-center gap-3 text-center">
      <Icon aria-hidden className={`w-8 h-8 ${tone}`} />
      <h1 className="text-[28px] md:text-[32px] font-semibold text-[#1A1A1A] tracking-[-0.02em] leading-[1.15]">
        {title}
      </h1>
      <p className="font-sans text-[14px] text-[#555555] leading-[1.55]">{body}</p>
    </div>
  )
}
