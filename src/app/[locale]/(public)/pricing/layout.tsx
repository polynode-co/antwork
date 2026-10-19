import { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { generatePageMetadata } from '@/lib/seo'
import { IntlScope } from '@/i18n/intl-scope'
import { PLANS } from '@/lib/billing/entitlements'

// The page itself is a client component (Stripe checkout + subscription state),
// so its metadata lives here. It has been wrong twice: once hardcoding one
// English title for both locales, so /es/pricing shipped an English <title>;
// and again promising "upgrade to Pro for unlimited accounts" after pricing
// moved to $5 per account.
//
// This is the copy Google renders, so it drifts silently — nothing on the page
// looks wrong when the description is stale. Every number is read from `PLANS`
// for that reason.
const { free, pro, trialDays } = PLANS
const META = {
  en: {
    title: `Antwork pricing — Free, or Pro at $${pro.monthlyUsd} a month`,
    description:
      `Free: ${free.accounts} social accounts and ${free.postsPerMonth} posts a month, no card. ` +
      `Pro: $${pro.monthlyUsd} a month or $${pro.yearlyUsd} a year for up to ${pro.accounts} accounts and unlimited posts, ` +
      `then $${pro.extraAccountMonthlyUsd} a month per extra account. Every new account starts with a ${trialDays}-day Pro trial, no card. Workspaces are unlimited.`,
    keywords: [
      'Antwork pricing',
      'social media management pricing',
      'ai social media pricing',
      'free social media tool',
      'social media scheduling pricing',
    ],
  },
  es: {
    title: `Precios de Antwork — Gratis, o Pro por ${pro.monthlyUsd} $ al mes`,
    description:
      `Gratis: ${free.accounts} cuentas sociales y ${free.postsPerMonth} publicaciones al mes, sin tarjeta. ` +
      `Pro: ${pro.monthlyUsd} $ al mes o ${pro.yearlyUsd} $ al año, con hasta ${pro.accounts} cuentas y publicaciones ilimitadas; ` +
      `cada cuenta extra cuesta ${pro.extraAccountMonthlyUsd} $ al mes. Las cuentas nuevas empiezan con ${trialDays} días de Pro gratis, sin tarjeta. Espacios de trabajo ilimitados.`,
    keywords: [
      'precios Antwork',
      'precio gestión de redes sociales',
      'herramienta de redes sociales gratis',
      'programar posts precio',
      'gestión de redes sociales con ia precio',
    ],
  },
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params

  // Set the locale for this request
  setRequestLocale(locale)

  const m = META[locale === 'es' ? 'es' : 'en']
  const isDev = process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development'

  return generatePageMetadata({
    locale,
    title: m.title,
    description: m.description,
    path: '/pricing',
    keywords: m.keywords,
    noIndex: isDev,
  })
}

export default async function PricingLayout({
  children,
  params,
}: {
  children: React.ReactNode
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  return (
    <IntlScope scope="pricing" locale={locale}>
      {children}
    </IntlScope>
  )
}
