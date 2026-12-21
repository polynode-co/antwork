// SEO configuration and metadata for the application

import { listingProfiles } from "@/lib/distribution/listings"
import { PAID_PLANS, PAID_PLAN_NAMES, PLANS } from "@/lib/billing/entitlements"
import platformRules from "@/lib/platforms/common/platform-rules.json"
import { isMarkdownPage, markdownPathFor } from "@/lib/page-markdown/paths"
import { REPOSITORY_URL } from "@/lib/repository"

/** The networks the home description names after "Instagram, TikTok, YouTube and", from the rules file, so a new platform moves it. */
const MORE_NETWORKS = Object.keys(platformRules.textLimits).length - 3

export const siteConfig = {
  name: "Antwork",
  url: "https://antwork.io",
  // Feeds the Organization JSON-LD `logo` only — share cards come from
  // /api/og. It used to point at og-image.png, a screenshot of a landing page
  // two designs ago, then at icon-512.png, whose transparent ground showed as
  // an empty tile wherever a logo is drawn on dark. `logo.png` is the mark on
  // an opaque square (2026-11-02), like the icons crawlers try by path.
  logo: "https://antwork.io/logo.png",
  author: {
    name: "Antwork",
    url: "https://antwork.io"
  },
  creator: "@antwork_io",
  links: {
    twitter: "https://twitter.com/antwork_io",
  },
  en: {
    // The category the way searchers and AI answers name it: "AI social media
    // manager", with the assistants it works inside. "Agentic social media
    // scheduler" is not the lead, and Postiz titles its own page with it.
    // It stays in the description as the category name: ChatGPT answers "AI
    // agent that publishes to all my social media accounts" by
    // citing homepages that say that sentence about themselves, so this one
    // says it too. Agents are examples, never the definition.
    title: "AI Social Media Manager: An AI Agent That Posts to All Your Accounts | Antwork",
    description: `Antwork is the agentic social media scheduler: your AI agent, like Claude, Claude Code or ChatGPT, drafts in your voice and publishes to all your accounts on Instagram, TikTok, YouTube and ${MORE_NETWORKS} more. You decide what goes out.`,
    keywords: [
      "ai social media manager",
      "claude connector for social media",
      "social media mcp server",
      "social media manager for small business",
      "ai social media post generator",
      "social media automation tools",
      "ai content creation tool",
      "cross-platform social media posting",
      "social media marketing automation",
      "ai social media content generator",
      "social media management tools",
      "ai tools for social media",
      "social media post generator ai",
      "unified social media analytics",
      "social media scheduling",
      "social media calendar",
      "brand voice ai",
      "ai content generator",
      "social media cross-posting"
    ],
  },
  es: {
    // Spanish searches name scheduling, not "IA":
    // "gestor de redes sociales", "programar publicaciones".
    title: "Gestor de redes sociales con IA: un agente que publica en todas tus cuentas | Antwork",
    description: `Antwork es el programador de redes sociales agéntico: tu agente de IA, como Claude, Claude Code o ChatGPT, prepara publicaciones con tu voz, las programa y las publica en todas tus cuentas de Instagram, TikTok, YouTube y ${MORE_NETWORKS} redes más. Tú decides qué sale.`,
    keywords: [
      "gestor de redes sociales",
      "programar publicaciones instagram",
      "programar publicaciones en redes sociales",
      "community manager",
      "gestión de redes sociales",
      "identidad de marca",
      "marketing en redes sociales",
      "contenido para redes sociales",
      "calendario de contenido para redes sociales",
      "crear contenido para redes sociales",
      "publicar en múltiples redes sociales",
      "manejo de redes sociales",
      "analíticas de redes sociales",
      "estrategia de redes sociales",
      "herramienta de redes sociales IA",
      "voz de marca IA",
      "ia para redes sociales"
    ],
  }
}

// Page-type hint used to label the dynamically generated OG card.
export type OgImageType = 'blog' | 'feature' | 'tool' | 'compare' | 'solution' | 'docs'

// Build the URL for a per-page branded OG card (rendered by /api/og). When an
// explicit `image` is supplied (e.g. a post's frontmatter image) it wins.
export const ogImageUrl = (options: {
  title?: string
  type?: OgImageType
  locale?: string
  image?: string
}) => {
  const { title, type, locale = 'en', image } = options
  if (image) return image

  const params = new URLSearchParams()
  if (title) params.set('title', title)
  if (type) params.set('type', type)
  if (locale === 'es') params.set('locale', 'es')

  const query = params.toString()
  return `${siteConfig.url}/api/og${query ? `?${query}` : ''}`
}

/**
 * The hreflang set for a locale-less path.
 *
 * Every member of a set has to name every other member, itself included. A
 * page that advertises only the *other* locale points one way with no return
 * link, and Google discards the annotation whole rather than reading half of
 * it. `/compare/[slug]` once shipped exactly that shape.
 *
 * `hasCounterpart: false` says there is no set to describe, so nothing is
 * emitted — a lone self-reference annotates nothing. That is the normal case
 * for /blog, where en and es slugs are separate posts rather than translations.
 */
export function localeAlternates(path: string): Record<string, string>
export function localeAlternates(path: string, hasCounterpart: boolean): Record<string, string> | undefined
export function localeAlternates(
  path: string,
  hasCounterpart: boolean = true
): Record<string, string> | undefined {
  if (!hasCounterpart) return undefined
  return {
    'en': `${siteConfig.url}${path}`,
    'es': `${siteConfig.url}/es${path}`,
    'x-default': `${siteConfig.url}${path}`, // Default to English
  }
}

/**
 * The page's Markdown twin as a metadata `alternates.types` entry, which Next
 * renders as `<link rel="alternate" type="text/markdown" href="…">` (#3378):
 * it is how a crawler that fetches only HTML learns the `.md` URL exists.
 * Only for a page that has a twin (`isMarkdownPage`) and is indexable; a
 * noindexed page's twin is a 404 in prd. As in the twin route (`render.ts`),
 * only prd's noindex counts: dev and local mark every page noindex, and still
 * serve every twin. `pagePath` carries the locale prefix (`/es/pricing`), as
 * the URL does.
 */
export function markdownAlternate(pagePath: string, noIndex = false): Record<string, string> | undefined {
  const page = pagePath === '' ? '/' : pagePath
  if ((noIndex && process.env.NEXT_PUBLIC_ENV === 'prd') || !isMarkdownPage(page)) return undefined
  return { 'text/markdown': `${siteConfig.url}${markdownPathFor(page)}` }
}

export const generatePageMetadata = (options: {
  locale?: string
  title?: string
  description?: string
  image?: string
  type?: OgImageType
  path?: string
  keywords?: string[]
  noIndex?: boolean
  /**
   * A page written in English only (`ENGLISH_ONLY_PAGES`): no hreflang set and
   * no Spanish Open Graph alternate, since `/es/<page>` only redirects.
   */
  englishOnly?: boolean
  /**
   * A video to advertise in Open Graph, for the one page that has one.
   *
   * Facebook and LinkedIn read `og:video` and can play the file in the post
   * instead of showing the static card. X ignores it: an inline player there
   * is a `twitter:player` card, which needs an embeddable iframe page and
   * Twitter's approval, so a share on X still shows `og:image`.
   */
  video?: { url: string; width: number; height: number; type?: string }
}) => {
  const {
    locale = 'en',
    title,
    description,
    image,
    type,
    path = "",
    keywords,
    noIndex = false,
    englishOnly = false,
    video
  } = options

  // Get locale-specific config
  const localeConfig = siteConfig[locale as 'en' | 'es'] || siteConfig.en
  const finalTitle = title || localeConfig.title
  const finalDescription = description || localeConfig.description
  const finalKeywords = keywords || localeConfig.keywords

  // Per-page branded OG card, unless the caller passed an explicit image. Only
  // a title the page itself supplied goes on the card: with none, /api/og
  // renders the landing hero, which is what a share of the home page should
  // look like — not the `<title>` string, which is written for a search
  // result and reads as one ("Antwork | Generate, Schedule & Publish…").
  const ogImage = ogImageUrl({ title, type, locale, image })

  // Build URL with locale prefix
  const localePath = locale === 'en' ? '' : `/${locale}`
  const url = `${siteConfig.url}${localePath}${path}`

  // Generate hreflang alternates. Every page routed through here exists in
  // both locales by construction, so the set is always complete, except an
  // English-only page, which has no set to describe.
  const markdown = markdownAlternate(`${localePath}${path}`, noIndex)
  const alternates = {
    canonical: url,
    // Empty renders no hreflang links.
    languages: englishOnly ? ({} as Record<string, string>) : localeAlternates(path),
    ...(markdown ? { types: markdown } : {}),
  }

  // Determine Open Graph locale
  const ogLocale = locale === 'es' ? 'es_ES' : 'en_US'
  const ogLocaleAlternate = englishOnly ? undefined : locale === 'es' ? 'en_US' : 'es_ES'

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
          url: ogImage,
          width: 1200,
          height: 630,
          alt: finalTitle,
        },
      ],
      videos: video
        ? [
            {
              url: video.url,
              secureUrl: video.url,
              type: video.type ?? 'video/mp4',
              width: video.width,
              height: video.height,
            },
          ]
        : undefined,
    },
    twitter: {
      card: "summary_large_image",
      title: finalTitle,
      description: finalDescription,
      images: [ogImage],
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

/**
 * The person behind Antwork.
 *
 * One record, because these strings appear in three places that must agree:
 * the /about page, the contact rail, and the JSON-LD below. `profiles` are the
 * `sameAs` set — the profiles that let a search engine or an LLM decide this
 * Antwork is the one run by this person, rather than one of the several other
 * companies trading under the name.
 */
export const founder = {
  name: "Iker González",
  jobTitle: "Founder",
  email: "iker.gonzalez@antwork.io",
  image: "https://antwork.io/profile-croped.jpg",
  site: "https://ikergonzalez.dev",
  profiles: [
    "https://ikergonzalez.dev",
    "https://www.linkedin.com/in/ikgonzal/",
    "https://x.com/ikerbuilds",
    "https://github.com/iker-gonzalez",
  ],
} as const

// Structured Data (JSON-LD) generators

/**
 * The Organization's node id. The WebSite, the SoftwareApplication and the
 * founder's `worksFor` all point here, so a parser reads the home page as one
 * entity with a site, an app and a founder, rather than four similar nodes
 * that each happen to be called Antwork.
 */
const ORGANIZATION_ID = `${siteConfig.url}/#organization`

export const organizationStructuredData = (locale: string = 'en') => {
  const localeConfig = siteConfig[locale as 'en' | 'es'] || siteConfig.en
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": ORGANIZATION_ID,
    "name": siteConfig.name,
    "alternateName": "Antwork.io",
    // As printed in the legal notice and terms. The registered company is the
    // one fact none of the other Antworks share.
    "legalName": "Polynode Technologies, SL",
    "url": siteConfig.url,
    "logo": siteConfig.logo,
    "description": localeConfig.description,
    "inLanguage": locale === 'es' ? 'es' : 'en',
    // Every directory that lists Antwork is a profile of this entity on another
    // site, which is exactly what `sameAs` is for. It is also the cheapest
    // corroboration signal available against the six other companies trading as
    // Antwork — and it is the same set the AI-assistant channel is won on, since
    // an assistant recommends what it can cite. Sourced from the distribution
    // ledger so a new listing lands here by being recorded, not by remembering.
    "sameAs": [
      siteConfig.links.twitter,
      // The public source repository (AGPL-3.0): a profile we own, unlike the
      // directory listings below.
      REPOSITORY_URL,
      ...listingProfiles(),
    ],
    // Named by `@id` rather than inlined, so the Person emitted on /about and
    // this reference are one node in the graph instead of two similar ones.
    // Six other companies trade as Antwork; a named human tied to the
    // organisation is the strongest signal available for telling them apart.
    "founder": { "@id": `${siteConfig.url}/#founder` },
    "contactPoint": {
      "@type": "ContactPoint",
      "contactType": "Customer Support",
      "email": founder.email,
    }
  }
}

/**
 * The founder as a schema.org Person.
 *
 * `@id` is the anchor `organizationStructuredData` points at, and `worksFor`
 * closes the loop the other way.
 *
 * Emitted on BOTH /about and the home page, and the reason is the whole point
 * of the node. JSON-LD `@id` resolves within one document: a page that emits
 * the Organization with `founder: {"@id": ".../#founder"}` and no Person
 * carrying that id has a dangling reference, which a parser drops. The home
 * page did exactly that, so the one signal chosen to separate this Antwork
 * from the six others — a named human with four corroborating profiles — was
 * absent from the home page. Adding it here is not
 * decoration; without it the `founder` line on the home page resolves to
 * nothing.
 *
 * `description` is optional because the two call sites want different things:
 * /about passes its own meta copy, the home page omits it rather than
 * duplicating that copy into a second page's graph.
 */
export const personStructuredData = (options: {
  locale?: string
  description?: string
}) => ({
  "@context": "https://schema.org",
  "@type": "Person",
  "@id": `${siteConfig.url}/#founder`,
  "name": founder.name,
  "jobTitle": founder.jobTitle,
  "url": `${siteConfig.url}${localizedPath(options.locale ?? 'en', '/about')}`,
  "image": founder.image,
  "email": founder.email,
  ...(options.description ? { "description": options.description } : {}),
  "sameAs": [...founder.profiles],
  "worksFor": {
    "@type": "Organization",
    // Inline as well as by id: /about emits no Organization node of its own,
    // so the name and url keep this resolvable there.
    "@id": ORGANIZATION_ID,
    "name": siteConfig.name,
    "url": siteConfig.url,
  },
})

export const webSiteStructuredData = (locale: string = 'en') => ({
  "@context": "https://schema.org",
  "@type": "WebSite",
  "name": siteConfig.name,
  "alternateName": "Antwork.io",
  "url": siteConfig.url,
  "publisher": { "@id": ORGANIZATION_ID },
  "inLanguage": locale === 'es' ? 'es' : 'en',
})

const BILLING_PERIODS = {
  month: { duration: 'P1M', unitText: 'MONTH', label: { en: 'monthly', es: 'mensual' } },
  year: { duration: 'P1Y', unitText: 'YEAR', label: { en: 'yearly', es: 'anual' } },
} as const

/**
 * One schema.org `Offer` per plan and billing period: Free at $0, then each
 * paid plan monthly and yearly. Every figure is read from `PLANS` (the same
 * `plans.json` the pricing page, the server and Stripe's price setup read), so
 * the markup cannot quote a price the page does not.
 */
interface PlanOffer {
  "@type": "Offer"
  name: string
  price: string
  priceCurrency: "USD"
  url: string
  priceSpecification?: {
    "@type": "UnitPriceSpecification"
    price: string
    priceCurrency: "USD"
    billingDuration: string
    unitText: string
  }
}

export const planOffers = (locale: string = 'en'): PlanOffer[] => {
  const lang = locale === 'es' ? 'es' : 'en'
  const url = `${siteConfig.url}${localizedPath(locale, '/pricing')}`
  const free: PlanOffer = { "@type": "Offer", "name": "Free", "price": "0", "priceCurrency": "USD", "url": url }
  const paid = PAID_PLANS.flatMap((plan) =>
    (['month', 'year'] as const).map((interval): PlanOffer => {
      const period = BILLING_PERIODS[interval]
      const price = String(interval === 'month' ? PLANS[plan].monthlyUsd : PLANS[plan].yearlyUsd)
      return {
        "@type": "Offer",
        "name": `${PAID_PLAN_NAMES[plan]} (${period.label[lang]})`,
        "price": price,
        "priceCurrency": "USD",
        "url": url,
        "priceSpecification": {
          "@type": "UnitPriceSpecification",
          "price": price,
          "priceCurrency": "USD",
          "billingDuration": period.duration,
          "unitText": period.unitText,
        },
      }
    })
  )
  return [free, ...paid]
}

export const softwareApplicationStructuredData = (locale: string = 'en') => {
  const localeConfig = siteConfig[locale as 'en' | 'es'] || siteConfig.en
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    // The entity's name, not a tagline: "Antwork - AI Social Media Content
    // Generator & Scheduler" read as a different product from the
    // Organization called Antwork. The description carries what it does.
    "name": siteConfig.name,
    "alternateName": "Antwork AI social media scheduler",
    "publisher": { "@id": ORGANIZATION_ID },
    "applicationCategory": "BusinessApplication",
    "applicationSubCategory": "Social Media Management & Automation",
    "operatingSystem": "Web",
    "offers": planOffers(locale),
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

export const collectionPageStructuredData = (options: {
  name: string
  description: string
  url: string
  items?: { name: string; url: string }[]
  locale?: string
}) => {
  const { name, description, url, items, locale = 'en' } = options
  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    "name": name,
    "description": description,
    "url": url,
    "inLanguage": locale === 'es' ? 'es' : 'en',
    "isPartOf": {
      "@type": "WebSite",
      "name": siteConfig.name,
      "url": siteConfig.url,
    },
    ...(items
      ? {
          "mainEntity": {
            "@type": "ItemList",
            "itemListElement": items.map((item, i) => ({
              "@type": "ListItem",
              "position": i + 1,
              "name": item.name,
              "url": item.url,
            })),
          },
        }
      : {}),
  }
}

/**
 * Absolute form of `url`, which is the only form Google accepts here.
 *
 * `item` maps to `@id` in Google's parser, and an `@id` has to be a resolvable
 * URL — a path is not. Google rejects it as
 * "Invalid URL in field 'id' (in 'itemListElement.item')", while a relative
 * path is perfectly valid JSON-LD and nothing local can tell it is wrong.
 *
 * Absolutizing here rather than at each call site: five pages build
 * breadcrumbs, four already passed absolute URLs, and the one that did not
 * looked exactly like the others.
 */
const absoluteUrl = (url: string): string =>
  url.startsWith('http://') || url.startsWith('https://')
    ? url
    : `${siteConfig.url}${url.startsWith('/') ? '' : '/'}${url}`

/**
 * A locale-less app path, prefixed for the locale the page is served as.
 *
 * Lives here rather than in the breadcrumb component because it is the same
 * class of bug as `absoluteUrl` above and deserves the same treatment: a
 * Spanish page advertising `/tools` as its parent is valid JSON-LD that quietly
 * names the English page as canonical. `localePrefix` is 'as-needed', so the
 * default locale must NOT be prefixed.
 */
export const localizedPath = (locale: string, path: string): string =>
  locale === 'en' ? path : `/${locale}${path}`

export const breadcrumbStructuredData = (items: { name: string; url: string }[]) => ({
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  "itemListElement": items.map((item, i) => ({
    "@type": "ListItem",
    "position": i + 1,
    "name": item.name,
    "item": absoluteUrl(item.url),
  })),
})

export const blogPostingStructuredData = (options: {
  title: string
  description: string
  url: string
  datePublished: string
  authorName: string
  /** The author's photo, site-relative or absolute; written as `author.image`. */
  authorImage?: string
  image?: string
  dateModified?: string
  locale?: string
}) => {
  const { title, description, url, datePublished, authorName, authorImage, image, dateModified, locale = 'en' } = options
  return {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    "headline": title,
    "description": description,
    "url": url,
    "mainEntityOfPage": { "@type": "WebPage", "@id": url },
    "datePublished": datePublished,
    "dateModified": dateModified || datePublished,
    "inLanguage": locale === 'es' ? 'es' : 'en',
    "author": { "@type": "Person", "name": authorName, ...(authorImage ? { "image": absoluteUrl(authorImage) } : {}) },
    "publisher": {
      "@type": "Organization",
      "name": siteConfig.name,
      "logo": { "@type": "ImageObject", "url": siteConfig.logo },
    },
    ...(image ? { "image": image } : {}),
  }
}

