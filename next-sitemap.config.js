/** @type {import('next-sitemap').IConfig} */
module.exports = {
  siteUrl: process.env.SITE_URL || 'https://antwork.io',
  generateRobotsTxt: true,
  generateIndexSitemap: false,
  exclude: [
    '/api/*',
    '/_next/*',
    '/admin/*',
    '/private/*',
    '/temp/*',
    '/draft/*',
    '/test/*',
    // Exclude all authenticated app routes (signed-in pages)
    '/en/billing',
    '/es/billing',
    '/en/home',
    '/es/home',
    '/en/onboarding',
    '/es/onboarding',
    '/en/onboarding/*',
    '/es/onboarding/*',
    '/en/settings',
    '/es/settings',
    '/en/settings/*',
    '/es/settings/*',
    '/en/workspace/*',
    '/es/workspace/*',
    '/en/brand-setup/*',
    '/es/brand-setup/*',
    '/en/data-deletion-status',
    '/es/data-deletion-status',
    '/en/usage',
    '/es/usage',
    // Also exclude non-locale paths (will be redirected)
    '/billing',
    '/home',
    '/onboarding',
    '/onboarding/*',
    '/settings',
    '/settings/*',
    '/workspace/*',
    '/brand-setup/*',
    '/data-deletion-status',
    '/usage',
    // Exclude /en/* public routes since English is the default locale (localePrefix: 'as-needed')
    // These URLs redirect to the non-prefixed versions and should not be in sitemap
    '/en',
    '/en/',
    '/en/login',
    '/en/pricing',
    '/en/privacy',
    '/en/terms',
    '/en/data-deletion-request',
    '/en/blog',
    '/en/blog/*',
  ],
  robotsTxtOptions: {
    policies: [
      // Allow facebookexternalhit in staging environment
      ...(process.env.NEXT_PUBLIC_ENV === 'stg' ? [{
        userAgent: 'facebookexternalhit',
        allow: ['/'],
        disallow: [
          '/api/*',
          '/admin/*',
          '/private/*',
          '/temp/*',
          '/draft/*',
          '/test/*',
          '/_next/*',
          '/billing',
          '/home',
          '/onboarding',
          '/workspace/*',
          '/brand-setup/*',
          '/settings',
          '/settings/*',
          '/usage',
          '/data-deletion-status',
        ],
      }] : []),
      {
        userAgent: '*',
        // For dev and stg environments: disallow all crawling
        ...(process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' ? {
          disallow: ['/'],
          noindex: true,
        } : {
          // For production: allow crawling with some restrictions
          allow: ['/'],
          disallow: [
            '/api/*',
            '/admin/*',
            '/private/*',
            '/temp/*',
            '/draft/*',
            '/test/*',
            '/_next/*',
            '/billing',
            '/home',
            '/onboarding',
            '/workspace/*',
            '/brand-setup/*',
            '/settings',
            '/settings/*',
            '/usage',
            '/data-deletion-status',
          ],
        }),
      },
    ],
    // For dev and stg environments: add noindex meta tag
    additionalSitemaps: process.env.NEXT_PUBLIC_ENV === 'prd' ? [
      'https://antwork.io/sitemap.xml',
    ] : [],
  },
  // Environment-specific configurations
  ...(process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' ? {
    // Dev and stg environments: generate blocking robots.txt but no sitemap
    generateRobotsTxt: true, // Generate robots.txt that blocks all crawling
    generateIndexSitemap: false, // Don't generate sitemap for dev/stg
    outDir: 'public', // Generate in public directory for dev/stg
    // Completely disable sitemap generation for dev/stg
    exclude: ['/*'], // Exclude all routes from sitemap
    sitemapSize: 0, // No sitemap entries
  } : {
    // Production environment: full sitemap generation
    generateRobotsTxt: true,
    generateIndexSitemap: false,
    outDir: 'public', // Generate in public directory for production
    // Additional production-specific options
    changefreq: 'weekly',
    priority: 0.7,
    sitemapSize: 5000,
    // Explicitly define paths for dynamic routes
    additionalPaths: async (config) => {
      const baseUrl = config.siteUrl || 'https://antwork.io';
      const locales = ['en', 'es'];
      const publicRoutes = [
        '', // root
        '/login',
        '/pricing',
        '/privacy',
        '/terms',
        '/data-deletion-request',
        '/blog', // Add blog listing page
      ];
      
      const paths = [];
      for (const locale of locales) {
        for (const route of publicRoutes) {
          const path = locale === 'en' ? route : `/${locale}${route}`;
          paths.push({
            loc: path === '' ? '/' : path,
            changefreq: 'weekly',
            priority: route === '' ? 1.0 : 0.7,
            lastmod: new Date().toISOString(),
          });
        }
      }
      
      // Add blog posts dynamically
      try {
        const fs = require('fs');
        const path = require('path');
        
        for (const locale of locales) {
          const blogDir = path.join(process.cwd(), 'content', 'blog', locale);
          if (fs.existsSync(blogDir)) {
            const files = fs.readdirSync(blogDir).filter(file => file.endsWith('.mdx'));
            for (const file of files) {
              const slug = file.replace(/\.mdx$/, '');
              const urlPath = locale === 'en' ? `/blog/${slug}` : `/${locale}/blog/${slug}`;
              paths.push({
                loc: urlPath,
                lastmod: new Date().toISOString(),
                changefreq: 'monthly',
                priority: 0.7,
              });
            }
          }
        }
      } catch (error) {
        // If blog posts can't be loaded (e.g., first build), skip them
        console.warn('Could not load blog posts for sitemap:', error.message);
      }
      
      return paths;
    },
  }),
  // Transform function to add environment-specific metadata and hreflang
  transform: async (config, path) => {
    const baseUrl = process.env.SITE_URL || 'https://antwork.io';
    
    // For dev and stg environments: add noindex meta
    if (process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg') {
      return {
        loc: path,
        changefreq: 'never',
        priority: 0.0,
        lastmod: new Date().toISOString(),
        noindex: true,
      };
    }
    
    // Filter out /en/* paths since English is the default locale (localePrefix: 'as-needed')
    // These URLs redirect to non-prefixed versions and should not be in sitemap
    // Check both with and without domain prefix
    const pathWithoutDomain = path.replace(baseUrl, '');
    if (pathWithoutDomain.startsWith('/en') || pathWithoutDomain.startsWith('/en/') || pathWithoutDomain === '/en') {
      return null;
    }
    
    // For production: normal sitemap entries
    // Note: hreflang alternates are handled in HTML head via metadata
    // Removing alternates from sitemap to avoid XML validation errors
    // The next-sitemap library doesn't properly serialize alternatesRefs
    return {
      loc: path,
      changefreq: config.changefreq || 'weekly',
      priority: config.priority || 0.7,
      lastmod: new Date().toISOString(),
    };
  },
};
