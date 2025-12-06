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
    '/billing',
    '/home',
    '/onboarding',
    '/settings',
    '/settings/*',
    '/workspace/*',
    '/data-deletion-status',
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
          ],
        }),
      },
      // Block specific bots that might cause issues
      {
        userAgent: 'GPTBot',
        disallow: ['/'],
      },
      {
        userAgent: 'ChatGPT-User',
        disallow: ['/'],
      },
      {
        userAgent: 'CCBot',
        disallow: ['/'],
      },
      {
        userAgent: 'anthropic-ai',
        disallow: ['/'],
      },
      {
        userAgent: 'Claude-Web',
        disallow: ['/'],
      },
      {
        userAgent: 'Google-Extended',
        disallow: ['/'],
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
  }),
  // Transform function to add environment-specific metadata
  transform: async (config, path) => {
    // For dev and stg environments: add noindex meta
    if (process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg') {
      return {
        loc: path,
        changefreq: 'never',
        priority: 0.0,
        lastmod: new Date().toISOString(),
        // Add noindex directive for dev/stg
        noindex: true,
      };
    }
    
    // For production: normal sitemap entries
    return {
      loc: path,
      changefreq: config.changefreq || 'weekly',
      priority: config.priority || 0.7,
      lastmod: new Date().toISOString(),
    };
  },
};
