// SEO configuration and metadata for the application

export const siteConfig = {
  name: "Antwork",
  url: "https://antwork.io",
  ogImage: "https://antwork.io/og-image.png",
  author: {
    name: "Antwork",
    url: "https://antwork.io"
  },
  creator: "@antwork_io",
  links: {
    twitter: "https://twitter.com/antwork_io",
    github: "https://github.com/antwork"
  },
  en: {
    title: "Antwork - AI Social Media Automation Platform",
    description: "Automate your social media with AI-powered content creation. Schedule and post to X, LinkedIn, Facebook, and Threads on autopilot. Zero effort. Maximum impact.",
    keywords: [
      "AI social media automation",
      "social media scheduling",
      "content creation AI",
      "automated posting",
      "social media management",
      "X automation",
      "LinkedIn automation",
      "Facebook automation",
      "Threads automation",
      "AI content generator",
      "social media calendar",
      "content scheduling",
      "social media marketing",
      "AI marketing automation"
    ],
  },
  es: {
    title: "Antwork - Plataforma de Automatización de Redes Sociales con IA",
    description: "Automatiza tus redes sociales con creación de contenido con IA. Programa y publica en X, LinkedIn, Facebook y Threads en piloto automático. Cero esfuerzo. Máximo impacto.",
    keywords: [
      "automatización de redes sociales IA",
      "programación de redes sociales",
      "creación de contenido IA",
      "publicación automatizada",
      "gestión de redes sociales",
      "automatización X",
      "automatización LinkedIn",
      "automatización Facebook",
      "automatización Threads",
      "generador de contenido IA",
      "calendario de redes sociales",
      "programación de contenido",
      "marketing en redes sociales",
      "automatización de marketing IA"
    ],
  }
}

export const generatePageMetadata = (options: {
  locale?: string
  title?: string
  description?: string
  image?: string
  path?: string
  keywords?: string[]
  noIndex?: boolean
}) => {
  const {
    locale = 'en',
    title,
    description,
    image = siteConfig.ogImage,
    path = "",
    keywords,
    noIndex = false
  } = options

  // Get locale-specific config
  const localeConfig = siteConfig[locale as 'en' | 'es'] || siteConfig.en
  const finalTitle = title || localeConfig.title
  const finalDescription = description || localeConfig.description
  const finalKeywords = keywords || localeConfig.keywords

  // Build URL with locale prefix
  const localePath = locale === 'en' ? '' : `/${locale}`
  const url = `${siteConfig.url}${localePath}${path}`

  // Generate hreflang alternates
  const alternates = {
    canonical: url,
    languages: {
      'en': `${siteConfig.url}${path}`,
      'es': `${siteConfig.url}/es${path}`,
      'x-default': `${siteConfig.url}${path}`, // Default to English
    },
  }

  // Determine Open Graph locale
  const ogLocale = locale === 'es' ? 'es_ES' : 'en_US'
  const ogLocaleAlternate = locale === 'es' ? 'en_US' : 'es_ES'

  return {
    title: finalTitle,
    description: finalDescription,
    keywords: finalKeywords.join(", "),
    authors: [{ name: siteConfig.author.name, url: siteConfig.author.url }],
    creator: siteConfig.creator,
    publisher: siteConfig.name,
    formatDetection: {
      email: false,
      address: false,
      telephone: false,
    },
    metadataBase: new URL(siteConfig.url),
    alternates,
    openGraph: {
      type: "website",
      locale: ogLocale,
      alternateLocale: ogLocaleAlternate,
      url,
      title: finalTitle,
      description: finalDescription,
      siteName: siteConfig.name,
      images: [
        {
          url: image,
          width: 1200,
          height: 630,
          alt: finalTitle,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: finalTitle,
      description: finalDescription,
      images: [image],
      creator: siteConfig.creator,
    },
    robots: {
      index: !noIndex,
      follow: !noIndex,
      googleBot: {
        index: !noIndex,
        follow: !noIndex,
        'max-video-preview': -1,
        'max-image-preview': 'large' as const,
        'max-snippet': -1,
      },
    },
  }
}

// Structured Data (JSON-LD) generators
export const organizationStructuredData = (locale: string = 'en') => {
  const localeConfig = siteConfig[locale as 'en' | 'es'] || siteConfig.en
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "name": siteConfig.name,
    "url": siteConfig.url,
    "logo": siteConfig.ogImage,
    "description": localeConfig.description,
    "inLanguage": locale === 'es' ? 'es' : 'en',
    "sameAs": [
      siteConfig.links.twitter,
    ],
    "contactPoint": {
      "@type": "ContactPoint",
      "contactType": "Customer Support",
      "email": "support@antwork.io",
    }
  }
}

export const softwareApplicationStructuredData = (locale: string = 'en') => {
  const localeConfig = siteConfig[locale as 'en' | 'es'] || siteConfig.en
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    "name": siteConfig.name,
    "applicationCategory": "BusinessApplication",
    "operatingSystem": "Web",
    "offers": {
      "@type": "Offer",
      "price": "0",
      "priceCurrency": "USD",
    },
    "aggregateRating": {
      "@type": "AggregateRating",
      "ratingValue": "4.8",
      "ratingCount": "150",
    },
    "description": localeConfig.description,
    "inLanguage": locale === 'es' ? 'es' : 'en',
  }
}

export const faqStructuredData = (faqs: { question: string; answer: string }[]) => ({
  "@context": "https://schema.org",
  "@type": "FAQPage",
  "mainEntity": faqs.map(faq => ({
    "@type": "Question",
    "name": faq.question,
    "acceptedAnswer": {
      "@type": "Answer",
      "text": faq.answer,
    },
  })),
})

export const featureStructuredData = (options: {
  name: string
  description: string
  url: string
  locale?: string
}) => {
  const { name, description, url, locale = 'en' } = options
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareFeature",
    "name": name,
    "description": description,
    "url": url,
    "inLanguage": locale === 'es' ? 'es' : 'en',
    "isPartOf": {
      "@type": "SoftwareApplication",
      "name": siteConfig.name,
      "url": siteConfig.url,
    },
  }
}

