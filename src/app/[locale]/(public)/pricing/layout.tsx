import { Metadata } from 'next'
import { getTranslations, setRequestLocale } from 'next-intl/server'
import { generatePageMetadata, softwareApplicationStructuredData } from '@/lib/seo'
import { StructuredData } from '@/components/seo/structured-data'
import { IntlScope } from '@/i18n/intl-scope'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { PLAN_COPY_VARS, usd } from '@/lib/billing/plan-copy-vars'
import { PLANS } from '@/lib/billing/entitlements'

// The page itself is a client component (Stripe checkout + subscription state),
// so its metadata lives here. It has been wrong twice: once hardcoding one
// English title for both locales, so /es/pricing shipped an English <title>;
// and again promising "upgrade to Pro for unlimited accounts" after pricing
// moved to $5 per account (2026-08). Since 2026-10-30 prd users are on the
// plans below (Free, Pro, Business, Scale, Agency), not per-account pricing.
//
// This is the copy Google renders, so it drifts silently — nothing on the page
// looks wrong when the description is stale. Every number is read from `PLANS`
// for that reason.
const { free, builder, business, scale, agency, trialDays } = PLANS
const META = {
  en: {
    title: `Antwork pricing: Free, Pro $${usd(builder.monthlyUsd)}/mo, Business $${usd(business.monthlyUsd)}/mo, Scale $${usd(scale.monthlyUsd)}/mo, Agency $${usd(agency.monthlyUsd)}/mo`,
    description:
      `Free: ${free.accounts} social accounts and ${free.postsPerMonth} posts a month, no card. ` +
      `Pro: $${usd(builder.monthlyUsd)} a month or $${usd(builder.yearlyUsd)} a year for ${builder.accounts} accounts, unlimited posts and analytics. ` +
      `Business: $${usd(business.monthlyUsd)} a month or $${usd(business.yearlyUsd)} a year for ${business.accounts} accounts. ` +
      `Scale: $${usd(scale.monthlyUsd)} a month or $${usd(scale.yearlyUsd)} a year for ${scale.accounts} accounts. ` +
      `Agency: $${usd(agency.monthlyUsd)} a month or $${usd(agency.yearlyUsd)} a year for ${agency.accounts} accounts, then $${usd(agency.extraAccountMonthlyUsd)} a month per extra account, with client approvals and reports. ` +
      `Every new account starts with a ${trialDays}-day Pro trial, no card. Workspaces are unlimited.`,
    keywords: [
      'Antwork pricing',
      'social media management pricing',
      'ai social media pricing',
      'free social media tool',
      'social media scheduling pricing',
    ],
  },
  es: {
    title: `Precios de Antwork: Free, Pro ${usd(builder.monthlyUsd)} $/mes, Business ${usd(business.monthlyUsd)} $/mes, Scale ${usd(scale.monthlyUsd)} $/mes, Agency ${usd(agency.monthlyUsd)} $/mes`,
    description:
      `Free: ${free.accounts} cuentas sociales y ${free.postsPerMonth} publicaciones al mes, sin tarjeta. ` +
      `Pro: ${usd(builder.monthlyUsd)} $ al mes o ${usd(builder.yearlyUsd)} $ al año, con ${builder.accounts} cuentas, publicaciones ilimitadas y analíticas. ` +
      `Business: ${usd(business.monthlyUsd)} $ al mes o ${usd(business.yearlyUsd)} $ al año, con ${business.accounts} cuentas. ` +
      `Scale: ${usd(scale.monthlyUsd)} $ al mes o ${usd(scale.yearlyUsd)} $ al año, con ${scale.accounts} cuentas. ` +
      `Agency: ${usd(agency.monthlyUsd)} $ al mes o ${usd(agency.yearlyUsd)} $ al año por ${agency.accounts} cuentas; cada cuenta extra cuesta ${usd(agency.extraAccountMonthlyUsd)} $ al mes. Con aprobaciones del cliente e informes. ` +
      `Las cuentas nuevas empiezan con ${trialDays} días de Pro gratis, sin tarjeta. Espacios de trabajo ilimitados.`,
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
  // The page is a client component and the header and footer server ones, so
  // they are rendered here, the footer with the page's own closing line.
  const t = await getTranslations({ locale, namespace: 'aiNative.pricingPage' })
  return (
    <IntlScope scope="pricing" locale={locale}>
      {/* Every plan and billing period as schema.org Offers, priced from `PLANS`. */}
      <StructuredData data={softwareApplicationStructuredData(locale)} />
      <LandingHeader />
      {children}
      <LandingFooter cta={{ title: t('closing.headline'), description: t('closing.sub', PLAN_COPY_VARS) }} />
    </IntlScope>
  )
}
