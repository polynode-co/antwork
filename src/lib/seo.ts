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
    title: "AI Social Media Post Generator & Content Automation | Antwork",
    description: "Generate on-brand social media posts with AI. Automated content creation for LinkedIn, X, Instagram, Facebook & 4 more platforms. AI learns your brand voice from your website. Try free for 7 days.",
    keywords: [
      "ai social media post generator",
      "social media automation tools",
      "ai content creation tool",
      "automated content creation",
      "social media marketing automation",
      "ai social media content generator",
      "social media management tools",
      "ai tools for social media",
      "social media post generator ai",
      "ai marketing automation",
      "social media scheduling",
      "social media calendar",
      "automated social media posting",
      "ai content generator"
    ],
  },
  es: {
    title: "Herramienta de Gestión de Redes Sociales con IA para Community Managers | Antwork",
    description: "Crea contenido para redes sociales con IA que aprende tu identidad de marca. Calendario de contenido, creación y publicación automática en LinkedIn, X, Instagram, Facebook y 4 más. Ideal para community managers. Prueba gratis 7 días.",
    keywords: [
      "community manager",
      "gestión de redes sociales",
      "identidad de marca",
      "marketing en redes sociales",
      "contenido para redes sociales",
      "calendario de contenido para redes sociales",
      "crear contenido para redes sociales",
      "creación de contenido para redes sociales",
      "manejo de redes sociales",
      "administración de redes sociales",
      "estrategia de redes sociales",
      "herramienta de redes sociales IA",
      "social media manager",
      "ia para redes sociales"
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
    "name": "Antwork - AI Social Media Post Generator",
    "applicationCategory": "BusinessApplication",
    "applicationSubCategory": "Social Media Automation Tools",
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

