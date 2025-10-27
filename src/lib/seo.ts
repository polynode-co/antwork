// SEO configuration and metadata for the application

export const siteConfig = {
  name: "Antwork",
  title: "Antwork - AI Social Media Automation Platform",
  description: "Automate your social media with AI-powered content creation. Schedule and post to X, LinkedIn, Facebook, and Threads on autopilot. Zero effort. Maximum impact.",
  url: "https://antwork.io",
  ogImage: "https://antwork.io/logo.png",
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
  author: {
    name: "Antwork",
    url: "https://antwork.io"
  },
  creator: "@antwork_io",
  links: {
    twitter: "https://twitter.com/antwork_io",
    github: "https://github.com/antwork"
  }
}

export const generatePageMetadata = (options: {
  title?: string
  description?: string
  image?: string
  path?: string
  keywords?: string[]
  noIndex?: boolean
}) => {
  const {
    title = siteConfig.title,
    description = siteConfig.description,
    image = siteConfig.ogImage,
    path = "",
    keywords = siteConfig.keywords,
    noIndex = false
  } = options

  const url = `${siteConfig.url}${path}`

  return {
    title,
    description,
    keywords: keywords.join(", "),
    authors: [{ name: siteConfig.author.name, url: siteConfig.author.url }],
    creator: siteConfig.creator,
    publisher: siteConfig.name,
    formatDetection: {
      email: false,
      address: false,
      telephone: false,
    },
    metadataBase: new URL(siteConfig.url),
    alternates: {
      canonical: url,
    },
    openGraph: {
      type: "website",
      locale: "en_US",
      url,
      title,
      description,
      siteName: siteConfig.name,
      images: [
        {
          url: image,
          width: 1200,
          height: 630,
          alt: title,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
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
export const organizationStructuredData = {
  "@context": "https://schema.org",
  "@type": "Organization",
  "name": siteConfig.name,
  "url": siteConfig.url,
  "logo": siteConfig.ogImage,
  "description": siteConfig.description,
  "sameAs": [
    siteConfig.links.twitter,
  ],
  "contactPoint": {
    "@type": "ContactPoint",
    "contactType": "Customer Support",
    "email": "support@antwork.io",
  }
}

export const softwareApplicationStructuredData = {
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
  "description": siteConfig.description,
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

