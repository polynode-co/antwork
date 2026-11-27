import { PAID_PLANS, PAID_PLAN_NAMES, PLANS } from '@/lib/billing/entitlements';
import {
  faqStructuredData,
  organizationStructuredData,
  webSiteStructuredData,
  softwareApplicationStructuredData,
  collectionPageStructuredData,
  breadcrumbStructuredData,
  blogPostingStructuredData,
  generatePageMetadata,
  localeAlternates,
  siteConfig,
} from '@/lib/seo';

describe('seo structured-data builders', () => {
  describe('faqStructuredData', () => {
    it('builds a valid FAQPage schema from a list of Q&A pairs', () => {
      const faqs = [
        { question: 'What is Antwork?', answer: 'A social scheduler.' },
        { question: 'Is there a free plan?', answer: 'Yes.' },
      ];
      const result = faqStructuredData(faqs);

      expect(result['@context']).toBe('https://schema.org');
      expect(result['@type']).toBe('FAQPage');
      expect(result.mainEntity).toHaveLength(2);
      expect(result.mainEntity[0]).toEqual({
        '@type': 'Question',
        name: 'What is Antwork?',
        acceptedAnswer: { '@type': 'Answer', text: 'A social scheduler.' },
      });
      expect(result.mainEntity[1].name).toBe('Is there a free plan?');
      expect(result.mainEntity[1].acceptedAnswer.text).toBe('Yes.');
    });

    it('produces an empty mainEntity array for no faqs', () => {
      const result = faqStructuredData([]);
      expect(result.mainEntity).toEqual([]);
    });
  });

  describe('organizationStructuredData', () => {
    it('defaults to English and reflects the locale in inLanguage', () => {
      expect(organizationStructuredData()['inLanguage']).toBe('en');
      expect(organizationStructuredData('es')['inLanguage']).toBe('es');
    });

    it('carries the org identity fields', () => {
      const org = organizationStructuredData('en');
      expect(org['@type']).toBe('Organization');
      expect(org.name).toBe(siteConfig.name);
      expect(org.url).toBe(siteConfig.url);
      expect(org.sameAs).toContain(siteConfig.links.twitter);
    });
  });

  describe('webSiteStructuredData', () => {
    it('is a WebSite node with locale-aware language', () => {
      expect(webSiteStructuredData()['@type']).toBe('WebSite');
      expect(webSiteStructuredData('es')['inLanguage']).toBe('es');
      expect(webSiteStructuredData('en')['inLanguage']).toBe('en');
    });
  });

  describe('softwareApplicationStructuredData', () => {
    it('is a SoftwareApplication offering Free at $0, then every paid plan monthly and yearly at the PLANS prices', () => {
      const app = softwareApplicationStructuredData('en');
      expect(app['@type']).toBe('SoftwareApplication');
      expect(app['inLanguage']).toBe('en');
      expect(app.offers).toHaveLength(1 + PAID_PLANS.length * 2);
      const [free, ...paid] = app.offers;
      expect(free).toEqual({
        '@type': 'Offer',
        name: 'Free',
        price: '0',
        priceCurrency: 'USD',
        url: `${siteConfig.url}/pricing`,
      });
      const expected = PAID_PLANS.flatMap((plan) => [
        { name: `${PAID_PLAN_NAMES[plan]} (monthly)`, price: String(PLANS[plan].monthlyUsd), duration: 'P1M' },
        { name: `${PAID_PLAN_NAMES[plan]} (yearly)`, price: String(PLANS[plan].yearlyUsd), duration: 'P1Y' },
      ]);
      expect(
        paid.map((o) => ({ name: o.name, price: o.price, duration: o.priceSpecification?.billingDuration }))
      ).toEqual(expected);
      for (const o of paid) {
        expect(o.priceCurrency).toBe('USD');
        expect(o.url).toBe(`${siteConfig.url}/pricing`);
        expect(o.priceSpecification?.price).toBe(o.price);
      }
    });

    it('links the Spanish offers to /es/pricing with Spanish period labels', () => {
      const app = softwareApplicationStructuredData('es');
      expect(app['inLanguage']).toBe('es');
      for (const o of app.offers) expect(o.url).toBe(`${siteConfig.url}/es/pricing`);
      expect(app.offers[1].name).toBe('Pro (mensual)');
      expect(app.offers[2].name).toBe('Pro (anual)');
    });
  });

  describe('collectionPageStructuredData', () => {
    it('omits mainEntity when no items are provided', () => {
      const page = collectionPageStructuredData({
        name: 'Blog',
        description: 'Posts',
        url: 'https://antwork.io/blog',
      });
      expect(page['@type']).toBe('CollectionPage');
      expect(page).not.toHaveProperty('mainEntity');
      expect(page['inLanguage']).toBe('en');
    });

    it('builds an ItemList when items are provided', () => {
      const page = collectionPageStructuredData({
        name: 'Blog',
        description: 'Posts',
        url: 'https://antwork.io/blog',
        items: [
          { name: 'A', url: 'https://antwork.io/blog/a' },
          { name: 'B', url: 'https://antwork.io/blog/b' },
        ],
        locale: 'es',
      });
      expect(page['inLanguage']).toBe('es');
      const list = (page as { mainEntity: { '@type': string; itemListElement: Array<Record<string, unknown>> } }).mainEntity;
      expect(list['@type']).toBe('ItemList');
      expect(list.itemListElement).toHaveLength(2);
      expect(list.itemListElement[0]).toEqual({
        '@type': 'ListItem',
        position: 1,
        name: 'A',
        url: 'https://antwork.io/blog/a',
      });
      expect(list.itemListElement[1].position).toBe(2);
    });
  });

  describe('breadcrumbStructuredData', () => {
    it('numbers breadcrumb items from 1 and uses `item` for the URL', () => {
      const crumbs = breadcrumbStructuredData([
        { name: 'Home', url: 'https://antwork.io' },
        { name: 'Blog', url: 'https://antwork.io/blog' },
      ]);
      expect(crumbs['@type']).toBe('BreadcrumbList');
      expect(crumbs.itemListElement[0]).toEqual({
        '@type': 'ListItem',
        position: 1,
        name: 'Home',
        item: 'https://antwork.io',
      });
      expect(crumbs.itemListElement[1].position).toBe(2);
    });

    it('absolutizes a relative path', () => {
      // Google maps `item` to `@id`, and an `@id` must be a resolvable URL.
      // Google reads a relative one as "Invalid URL in field 'id' (in
      // 'itemListElement.item')"; /docs/platforms passed '/docs' —
      // perfectly valid JSON-LD, so nothing local could tell it was wrong.
      const crumbs = breadcrumbStructuredData([
        { name: 'Docs', url: '/docs' },
        { name: 'Platforms', url: '/es/docs/platforms' },
      ]);
      expect(crumbs.itemListElement.map((e) => e.item)).toEqual([
        `${siteConfig.url}/docs`,
        `${siteConfig.url}/es/docs/platforms`,
      ]);
    });

    it('leaves an absolute URL alone', () => {
      // Four of the five call sites already pass absolute URLs; absolutizing
      // must not double-prefix them.
      const crumbs = breadcrumbStructuredData([
        { name: 'Home', url: siteConfig.url },
        { name: 'Agencies', url: `${siteConfig.url}/es/solutions/agencies` },
      ]);
      expect(crumbs.itemListElement.map((e) => e.item)).toEqual([
        siteConfig.url,
        `${siteConfig.url}/es/solutions/agencies`,
      ]);
    });

    it('every item is a URL Google can resolve', () => {
      const crumbs = breadcrumbStructuredData([
        { name: 'A', url: '/a' },
        { name: 'B', url: 'b' },
        { name: 'C', url: 'https://antwork.io/c' },
      ]);
      for (const entry of crumbs.itemListElement) {
        expect(() => new URL(entry.item)).not.toThrow();
      }
    });
  });

  describe('blogPostingStructuredData', () => {
    it('falls back dateModified to datePublished and omits image when absent', () => {
      const post = blogPostingStructuredData({
        title: 'Hello',
        description: 'World',
        url: 'https://antwork.io/blog/hello',
        datePublished: '2026-01-01',
        authorName: 'Iker',
      });
      expect(post['@type']).toBe('BlogPosting');
      expect(post.headline).toBe('Hello');
      expect(post.dateModified).toBe('2026-01-01');
      expect(post).not.toHaveProperty('image');
      expect(post.author).toEqual({ '@type': 'Person', name: 'Iker' });
    });

    it('includes image and explicit dateModified when provided', () => {
      const post = blogPostingStructuredData({
        title: 'Hello',
        description: 'World',
        url: 'https://antwork.io/blog/hello',
        datePublished: '2026-01-01',
        dateModified: '2026-02-02',
        authorName: 'Iker',
        image: 'https://antwork.io/img.png',
        locale: 'es',
      });
      expect(post.dateModified).toBe('2026-02-02');
      expect(post.image).toBe('https://antwork.io/img.png');
      expect(post['inLanguage']).toBe('es');
    });

    it("writes the author's photo as an absolute author.image", () => {
      const post = blogPostingStructuredData({
        title: 'Hello',
        description: 'World',
        url: 'https://antwork.io/blog/hello',
        datePublished: '2026-01-01',
        authorName: 'Iker G.',
        authorImage: '/iker-avatar.png',
      });
      expect(post.author).toEqual({ '@type': 'Person', name: 'Iker G.', image: 'https://antwork.io/iker-avatar.png' });
    });
  });
});

describe('localeAlternates', () => {
  it('names every member of the set, this page included', () => {
    // The regression this guards: /compare/[slug] emitted only the *other*
    // locale, so neither page named itself. An hreflang set whose members do
    // not point back is discarded whole, which left the Spanish comparisons
    // looking like untranslated duplicates of the English ones.
    expect(localeAlternates('/compare/antwork-vs-buffer')).toEqual({
      en: 'https://antwork.io/compare/antwork-vs-buffer',
      es: 'https://antwork.io/es/compare/antwork-vs-buffer',
      'x-default': 'https://antwork.io/compare/antwork-vs-buffer',
    });
  });

  it('emits nothing when the path has no counterpart in the other locale', () => {
    // /blog is the case: en and es slugs are separate posts, not translations.
    // A lone self-reference annotates nothing, so there is no set to declare.
    expect(localeAlternates('/blog/some-english-only-post', false)).toBeUndefined();
  });

  it('sends x-default to the English URL, never the /es one', () => {
    const set = localeAlternates('/pricing');
    expect(set?.['x-default']).toBe(set?.en);
    expect(set?.['x-default']).not.toContain('/es/');
  });
});

describe('generatePageMetadata', () => {
  it('builds English canonical, hreflang and OG locale for the en locale', () => {
    const meta = generatePageMetadata({ locale: 'en', path: '/pricing' });

    expect(meta.title).toBe(siteConfig.en.title);
    expect(meta.description).toBe(siteConfig.en.description);
    expect(meta.alternates.canonical).toBe('https://antwork.io/pricing');
    expect(meta.alternates.languages).toEqual({
      en: 'https://antwork.io/pricing',
      es: 'https://antwork.io/es/pricing',
      'x-default': 'https://antwork.io/pricing',
    });
    expect(meta.openGraph.locale).toBe('en_US');
    expect(meta.openGraph.alternateLocale).toBe('es_ES');
    expect(meta.openGraph.url).toBe('https://antwork.io/pricing');
  });

  it('prefixes the canonical URL with /es and flips OG locale for the es locale', () => {
    const meta = generatePageMetadata({ locale: 'es', path: '/pricing' });

    expect(meta.title).toBe(siteConfig.es.title);
    expect(meta.alternates.canonical).toBe('https://antwork.io/es/pricing');
    // hreflang alternates always point at the unprefixed en / /es variants
    expect(meta.alternates.languages.en).toBe('https://antwork.io/pricing');
    expect(meta.alternates.languages.es).toBe('https://antwork.io/es/pricing');
    expect(meta.openGraph.locale).toBe('es_ES');
    expect(meta.openGraph.alternateLocale).toBe('en_US');
  });

  it('honors overrides for title, description and keywords', () => {
    const meta = generatePageMetadata({
      locale: 'en',
      title: 'Custom Title',
      description: 'Custom Desc',
      keywords: ['a', 'b'],
    });
    expect(meta.title).toBe('Custom Title');
    expect(meta.description).toBe('Custom Desc');
    expect(meta.keywords).toBe('a, b');
  });

  it('uses an explicit image when provided instead of the generated OG card', () => {
    const meta = generatePageMetadata({
      locale: 'en',
      image: 'https://cdn.example.com/custom.png',
    });
    expect(meta.openGraph.images[0].url).toBe('https://cdn.example.com/custom.png');
    expect(meta.twitter.images[0]).toBe('https://cdn.example.com/custom.png');
  });

  it('toggles robots indexing via noIndex', () => {
    expect(generatePageMetadata({ noIndex: true }).robots.index).toBe(false);
    expect(generatePageMetadata({ noIndex: true }).robots.follow).toBe(false);
    expect(generatePageMetadata({}).robots.index).toBe(true);
  });

  it('falls back to English copy for an unknown locale but keeps its path prefix', () => {
    const meta = generatePageMetadata({ locale: 'fr', path: '/x' });
    // Copy falls back to the English config...
    expect(meta.title).toBe(siteConfig.en.title);
    // ...OG locale is en_US (only 'es' flips it)...
    expect(meta.openGraph.locale).toBe('en_US');
    // ...but the canonical still carries the raw non-en locale prefix.
    expect(meta.alternates.canonical).toBe('https://antwork.io/fr/x');
  });
});
