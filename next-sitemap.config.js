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
    '/en/verify-email',
    '/en/blog',
    '/en/blog/*',
    // Exclude verify-email from all locales
    '/verify-email',
    '/es/verify-email',
    // Exclude OAuth consent pages (noindex)
    '/oauth/*',
    '/en/oauth/*',
    '/es/oauth/*',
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
          '/verify-email',
        ],
      }] : []),
      {
        userAgent: '*',
        // Default-deny: only NEXT_PUBLIC_ENV=prd opens the door. Anything else
        // (dev, stg, undefined, local builds) blocks all crawling.
        ...(process.env.NEXT_PUBLIC_ENV === 'prd' ? {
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
            '/verify-email',
            '/oauth/*',
            '/reset-password',
          ],
        } : {
          disallow: ['/'],
          noindex: true,
        }),
      },
    ],
    // For dev and stg environments: add noindex meta tag
    additionalSitemaps: process.env.NEXT_PUBLIC_ENV === 'prd' ? [
      'https://antwork.io/sitemap.xml',
    ] : [],
  },
  // Environment-specific configurations.
  // Default-deny: only `prd` produces a real sitemap. Anything else (dev, stg,
  // undefined, local builds) generates a blocking robots.txt and an empty sitemap.
  ...(process.env.NEXT_PUBLIC_ENV !== 'prd' ? {
    generateRobotsTxt: true, // Generate robots.txt that blocks all crawling
    generateIndexSitemap: false, // Don't generate sitemap for non-prd
    outDir: 'public', // Generate in public directory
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
      const paths = [];
      
      try {
        const fs = require('fs');
        const path = require('path');
        
        // Automatically discover all public pages by scanning the (public) directory
        const publicDir = path.join(process.cwd(), 'src', 'app', '[locale]', '(public)');
        
        // Function to recursively find all page.tsx files
        function findPages(dir, basePath = '') {
          const routes = [];
          
          if (!fs.existsSync(dir)) {
            return routes;
          }
          
          const entries = fs.readdirSync(dir, { withFileTypes: true });
          
          for (const entry of entries) {
            const fullPath = path.join(dir, entry.name);
            
            if (entry.isDirectory()) {
              // Skip dynamic route segments (starting with [)
              if (entry.name.startsWith('[')) {
                continue;
              }
              
              // Recursively search subdirectories
              const subRoutes = findPages(fullPath, `${basePath}/${entry.name}`);
              routes.push(...subRoutes);
            } else if (entry.isFile() && entry.name === 'page.tsx') {
              // Found a page, add its route
              routes.push(basePath || '/');
            }
          }
          
          return routes;
        }
        
        // Get all public routes
        const publicRoutes = findPages(publicDir);
        
        // Routes to exclude from sitemap (authenticated/private pages)
        const excludedRoutes = [
          '/data-deletion-status',
          '/reset-password',
          '/verify-email',
          '/oauth/consent',
        ];
        
        // Add all public routes for each locale
        for (const locale of locales) {
          for (const route of publicRoutes) {
            // Skip excluded routes
            if (excludedRoutes.includes(route)) {
              continue;
            }
            
            const path = locale === 'en' ? route : `/${locale}${route}`;
            const isRoot = route === '/';
            
            paths.push({
              loc: path,
              changefreq: isRoot ? 'daily' : 'weekly',
              priority: isRoot ? 1.0 : 0.7,
              lastmod: new Date().toISOString(),
            });
          }
        }
        
        // Add blog posts dynamically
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

        // Add blog tag archives dynamically (/blog/tags/[tag])
        for (const locale of locales) {
          const blogDir = path.join(process.cwd(), 'content', 'blog', locale);
          if (fs.existsSync(blogDir)) {
            const matter = require('gray-matter');
            const tagSlugs = new Set();
            const files = fs.readdirSync(blogDir).filter(file => file.endsWith('.mdx'));
            for (const file of files) {
              const { data } = matter(fs.readFileSync(path.join(blogDir, file), 'utf8'));
              if (data.published === false) continue;
              // Mirrors slugifyTag() in src/lib/blog.ts — duplicated because this
              // script runs standalone via the next-sitemap CLI, outside the Next
              // build, so it can't import path-aliased TS modules.
              for (const tag of data.tags || []) {
                const slug = tag.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
                if (slug) tagSlugs.add(slug);
              }
            }
            for (const slug of tagSlugs) {
              const urlPath = locale === 'en' ? `/blog/tags/${slug}` : `/${locale}/blog/tags/${slug}`;
              paths.push({
                loc: urlPath,
                lastmod: new Date().toISOString(),
                changefreq: 'weekly',
                priority: 0.6,
              });
            }
          }
        }

        // Add comparison articles dynamically (/compare/[slug])
        for (const locale of locales) {
          const compareDir = path.join(process.cwd(), 'content', 'compare', locale);
          if (fs.existsSync(compareDir)) {
            const files = fs.readdirSync(compareDir).filter(file => file.endsWith('.mdx'));
            for (const file of files) {
              const slug = file.replace(/\.mdx$/, '');
              const urlPath = locale === 'en' ? `/compare/${slug}` : `/${locale}/compare/${slug}`;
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
        // If pages can't be loaded, fallback to a minimal list
        console.error('Error discovering public pages for sitemap:', error.message);
        console.error('Falling back to minimal sitemap.');
        
        // Minimal fallback routes
        const fallbackRoutes = ['/', '/login', '/pricing', '/privacy', '/terms'];
        for (const locale of locales) {
          for (const route of fallbackRoutes) {
            const path = locale === 'en' ? route : `/${locale}${route}`;
            paths.push({
              loc: path,
              changefreq: 'weekly',
              priority: route === '/' ? 1.0 : 0.7,
              lastmod: new Date().toISOString(),
            });
          }
        }
      }
      
      return paths;
    },
  }),
  // Transform function to add environment-specific metadata and hreflang
  transform: async (config, path) => {
    const baseUrl = process.env.SITE_URL || 'https://antwork.io';

    // Default-deny: only `prd` writes real sitemap entries.
    if (process.env.NEXT_PUBLIC_ENV !== 'prd') {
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
