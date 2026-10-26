import { Metadata } from 'next'
import { getTranslations, setRequestLocale } from 'next-intl/server'
import { generatePageMetadata } from '@/lib/seo'
import { IntlScope } from '@/i18n/intl-scope'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { FREE_ACCOUNT_ALLOWANCE } from '@/lib/plan-limits'

// The page itself is a client component (Stripe checkout + subscription state),
// so its metadata lives here. It has been wrong twice: once hardcoding one
// English title for both locales, so /es/pricing shipped an English <title>;
// and again promising "upgrade to Pro for unlimited accounts" after pricing
// moved to $5 per account, which is the version search results were showing.
//
// This is the copy Google renders, so it drifts silently — nothing on the page
// looks wrong when the description is stale.
const META = {
  en: {
    title: 'Antwork pricing — $5 per social account',
    description:
      'Your first 2 social accounts are free forever, with no monthly post cap, unlimited workspaces and no card. Every account after that is $5 a month. Disconnect one and the bill drops.',
    keywords: [
      'Antwork pricing',
      'social media management pricing',
      'ai social media pricing',
      'free social media tool',
      'social media scheduling pricing',
    ],
  },
  es: {
    title: 'Precios de Antwork — 5 $ por cuenta social',
    description:
      'Tus primeras 2 cuentas sociales son gratis para siempre, sin tope mensual de publicaciones, con espacios ilimitados y sin tarjeta. Cada cuenta adicional cuesta 5 $ al mes. Si desconectas una, la factura baja.',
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
      <LandingHeader />
      {children}
      <LandingFooter cta={{ title: t('closing.headline'), description: t('closing.sub', { free: FREE_ACCOUNT_ALLOWANCE }) }} />
    </IntlScope>
  )
}
