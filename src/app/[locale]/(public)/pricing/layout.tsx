import { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { generatePageMetadata } from '@/lib/seo'

// The page itself is a client component (Stripe checkout + subscription state),
// so its metadata lives here. This used to hardcode one English title and
// description for both locales, which shipped an English <title> on /es/pricing
// — and claimed a free tier of 3 accounts when it has always been 2.
const META = {
  en: {
    title: 'Antwork pricing — free and Pro plans',
    description:
      'Start free with 2 social accounts and 20 posts a month, no card. Upgrade to Pro for unlimited accounts and posts. Priced per workspace, not per seat.',
    keywords: [
      'Antwork pricing',
      'social media management pricing',
      'ai social media pricing',
      'free social media tool',
      'social media scheduling pricing',
    ],
  },
  es: {
    title: 'Precios de Antwork — plan gratis y Pro',
    description:
      'Empieza gratis con 2 cuentas sociales y 20 posts al mes, sin tarjeta. Pasa a Pro para cuentas y posts ilimitados. Se paga por espacio, no por usuario.',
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

export default function PricingLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return <>{children}</>
}
