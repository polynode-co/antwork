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
const { free, builder, business, trialDays } = PLANS
const META = {
  en: {
    title: `Antwork pricing: Free, Builder $${builder.monthlyUsd}/mo, Business $${business.monthlyUsd}/mo`,
    description:
      `Free: ${free.accounts} social accounts and ${free.postsPerMonth} posts a month, no card. ` +
      `Builder: $${builder.monthlyUsd} a month or $${builder.yearlyUsd} a year for ${builder.accounts} accounts, unlimited posts and analytics. ` +
      `Business: $${business.monthlyUsd} a month or $${business.yearlyUsd} a year for ${business.accounts} accounts, then $${business.extraAccountMonthlyUsd} a month per extra account. ` +
      `Every new account starts with a ${trialDays}-day Builder trial, no card. Workspaces are unlimited.`,
    keywords: [
      'Antwork pricing',
      'social media management pricing',
      'ai social media pricing',
      'free social media tool',
      'social media scheduling pricing',
    ],
  },
  es: {
    title: `Precios de Antwork: Gratis, Builder ${builder.monthlyUsd} $/mes, Business ${business.monthlyUsd} $/mes`,
    description:
      `Gratis: ${free.accounts} cuentas sociales y ${free.postsPerMonth} publicaciones al mes, sin tarjeta. ` +
      `Builder: ${builder.monthlyUsd} $ al mes o ${builder.yearlyUsd} $ al año, con ${builder.accounts} cuentas, publicaciones ilimitadas y analíticas. ` +
      `Business: ${business.monthlyUsd} $ al mes o ${business.yearlyUsd} $ al año, con ${business.accounts} cuentas; cada cuenta extra cuesta ${business.extraAccountMonthlyUsd} $ al mes. ` +
      `Las cuentas nuevas empiezan con ${trialDays} días de Builder gratis, sin tarjeta. Espacios de trabajo ilimitados.`,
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
