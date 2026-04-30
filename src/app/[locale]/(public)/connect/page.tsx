import React, { Suspense } from 'react'
import { Metadata } from 'next'
import { setRequestLocale, getTranslations } from 'next-intl/server'
import { generatePageMetadata } from '@/lib/seo'
import { Link } from '@/i18n/routing'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'
import { ConnectPageClient } from '@/components/landing/ai-native/connect-page-client'

export const revalidate = 3600

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  setRequestLocale(locale)

  const isDev =
    process.env.NEXT_PUBLIC_ENV === 'dev' ||
    process.env.NEXT_PUBLIC_ENV === 'stg' ||
    process.env.NODE_ENV === 'development'

  return generatePageMetadata({
    locale,
    path: '/connect',
    noIndex: isDev,
  })
}

export default async function ConnectPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  setRequestLocale(locale)
  const t = await getTranslations('aiNative.connectPage')
  const headlineLines = t('headline').split('\n')

  return (
    <div className="bg-[#FDFCF9] text-[#1A1A1A] min-h-screen flex flex-col">
      <LandingHeader />

      <main className="flex-1">
        <section className="px-6 md:px-12 lg:px-[72px] py-16 md:py-24 max-w-[1100px] mx-auto w-full flex flex-col gap-12">
          <div className="flex flex-col gap-5 max-w-[760px]">
            <div className="flex items-center gap-2.5">
              <span className="w-7 h-px bg-[#FF6D1F]" />
              <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#FF6D1F] uppercase">
                {t('eyebrow')}
              </span>
            </div>
            <h1 className="font-playfair font-semibold text-[#1A1A1A] text-[40px] md:text-[56px] leading-[1.05] tracking-[-0.015em]">
              {headlineLines.map((line, i) => (
                <React.Fragment key={i}>
                  {line}
                  {i < headlineLines.length - 1 && <br />}
                </React.Fragment>
              ))}
            </h1>
            <p className="font-sans text-[#555555] text-[16px] leading-[1.6] max-w-[600px]">
              {t('description')}
            </p>
          </div>

          <Suspense fallback={null}>
            <ConnectPageClient />
          </Suspense>

          <p className="font-sans text-[12px] text-[#777777] text-center">
            {t('alreadyHaveAccount')}{' '}
            <Link
              href="/login"
              className="font-semibold text-[#FF6D1F] hover:underline"
            >
              {t('signIn')}
            </Link>
          </p>
        </section>
      </main>

      <LandingFooter />
    </div>
  )
}
