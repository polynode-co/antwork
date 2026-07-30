import path from 'path';
import createNextIntlPlugin from 'next-intl/plugin';
import createMDX from '@next/mdx';
import rehypePrettyCode from 'rehype-pretty-code';
import rehypeSlug from 'rehype-slug';
import rehypeAutolinkHeadings from 'rehype-autolink-headings';
import remarkGfm from 'remark-gfm';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

const withMDX = createMDX({
  extension: /\.mdx?$/,
  options: {
    remarkPlugins: [remarkGfm],
    rehypePlugins: [
      rehypeSlug,
      [
        rehypePrettyCode,
        {
          theme: 'github-dark',
          keepBackground: false, // Use custom colors from Tailwind
        },
      ],
      [
        rehypeAutolinkHeadings,
        {
          behavior: 'wrap',
          properties: {
            className: ['anchor-link'],
          },
        },
      ],
    ],
  },
});

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Enable standalone output for Docker builds
  output: 'standalone',

  // Type-checking and linting run as a dedicated parallel `verify` step in Cloud Build
  // (terraform/app/build.tf), which gates the Cloud Run deploy. Running them again here
  // would repeat ~69s of work serially inside the image build for no extra safety.
  // Locally, use `npm run type-check` / `npm run lint`.
  typescript: { ignoreBuildErrors: true },
  eslint: { ignoreDuringBuilds: true },

  // Optimize performance
  swcMinify: true,
  compress: true,
  poweredByHeader: false,

  // Browser source maps, needed for de-minified stack traces in PostHog Error Tracking.
  // Opt-in rather than always-on: enabling this emits .next/static/**/*.js.map, which Next
  // then serves publicly, and it grows the standalone image. Turn it on in Cloud Build
  // (terraform/app/build.tf) together with a `posthog-cli sourcemap upload` + delete step so
  // the maps reach PostHog without shipping in the image.
  productionBrowserSourceMaps: process.env.ENABLE_SOURCE_MAPS === 'true',
  
  // Optimize React for production
  reactStrictMode: true,
  
  experimental: {
    // Enable server components directory
    serverComponentsExternalPackages: ['firebase-admin', '@google-cloud/tasks', 'sharp', 'pdf-to-png-converter', '@napi-rs/canvas', 'pdfjs-dist'],
    // Optimize package imports for faster builds and smaller bundles
    optimizePackageImports: [
      'lucide-react',
      '@radix-ui/react-icons',
      '@radix-ui/react-avatar',
      '@radix-ui/react-button',
      '@radix-ui/react-dialog',
      '@radix-ui/react-dropdown-menu',
      '@radix-ui/react-select',
      '@radix-ui/react-textarea',
      '@radix-ui/react-accordion',
      '@radix-ui/react-tabs',
      '@radix-ui/react-tooltip',
      'framer-motion',
      'recharts',
      'date-fns',
      'react-markdown',
      '@tanstack/react-table',
    ],
    // Optimize CSS loading
    optimizeCss: true,
  },
  
  // Compiler optimizations
  // Note: removeConsole only works in production builds (not with Turbopack dev mode)
  // Only include compiler config in production to avoid Turbopack compatibility issues
  ...(process.env.NODE_ENV === 'production' && {
    compiler: {
      removeConsole: {
        exclude: ['error', 'warn'],
      },
    },
  }),

  webpack: (config, { isServer }) => {
    config.resolve.alias = {
      ...config.resolve.alias,
      '@': path.join(process.cwd(), 'src'),
    };
    
    // Exclude Node.js built-ins from client-side bundles
    if (!isServer) {
      config.resolve.fallback = {
        ...config.resolve.fallback,
        fs: false,
        net: false,
        tls: false,
        child_process: false,
        http2: false,
        crypto: false,
        stream: false,
        url: false,
        zlib: false,
        http: false,
        https: false,
        assert: false,
        os: false,
        path: false,
      };
    }
    
    // Suppress webpack cache warnings for next-intl dynamic imports
    // These warnings are harmless and occur because webpack can't statically 
    // analyze dynamic imports in next-intl's extractor
    config.infrastructureLogging = {
      ...config.infrastructureLogging,
      level: 'error', // Only show errors, suppress warnings
    };
    
    // Suppress specific warnings via webpack's ignoreWarnings (webpack 5 feature)
    if (!config.ignoreWarnings) {
      config.ignoreWarnings = [];
    }
    config.ignoreWarnings.push(
      {
        module: /next-intl/,
        message: /Parsing of .*for build dependencies failed/,
      },
      {
        message: /Build dependencies behind this expression are ignored/,
      }
    );
    
    // Show all errors at once (don't stop on first error)
    config.stats = {
      ...config.stats,
      all: false,
      errors: true,
      errorDetails: true,
      warnings: true,
    };
    
    // Don't bail on first error - continue to show all errors
    config.bail = false;
    
    return config;
  },
  
  // Add HTTP headers for performance
  // Only apply aggressive caching in production (prd) to allow hot reloading in dev/stg
  async headers() {
    // Disable aggressive caching in dev/stg/local development
    const isDev = process.env.NEXT_PUBLIC_ENV === 'dev' || 
                  process.env.NEXT_PUBLIC_ENV === 'stg' || 
                  process.env.NODE_ENV === 'development';
    const isProduction = process.env.NEXT_PUBLIC_ENV === 'prd';
    
    return [
      {
        // Baseline security headers on every response (defense-in-depth).
        source: '/:path*',
        headers: [
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=31536000; includeSubDomains',
          },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=(), browsing-topics=()',
          },
        ],
      },
      {
        source: '/:all*(svg|jpg|jpeg|png|webp|gif|ico)',
        headers: [
          {
            key: 'Cache-Control',
            value: isProduction
              ? 'public, max-age=31536000, immutable'
              : 'public, max-age=0, must-revalidate',
          },
        ],
      },
      {
        source: '/_next/static/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: isProduction 
              ? 'public, max-age=31536000, immutable'
              : 'no-cache, no-store, must-revalidate',
          },
        ],
      },
      {
        source: '/api/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'no-store, max-age=0',
          },
        ],
      },
    ];
  },
  
  // Redirects for renamed routes
  async redirects() {
    return [
      {
        source: '/platforms',
        destination: '/socials',
        permanent: true,
      },
      {
        source: '/platforms/:platform',
        destination: '/socials/:platform',
        permanent: true,
      },
      {
        source: '/:locale/platforms',
        destination: '/:locale/socials',
        permanent: true,
      },
      {
        source: '/:locale/platforms/:platform',
        destination: '/:locale/socials/:platform',
        permanent: true,
      },
      // Blog slug renames (2026-02-16)
      {
        source: '/blog/social-media-management-pricing-the-value-of-ai-for-on',
        destination: '/blog/decoding-social-media-management-pricing',
        permanent: true,
      },
      {
        source: '/blog/free-ai-social-media-post-generators-the-hidden-costs-of',
        destination: '/blog/beyond-generic-how-to-generate-on-brand-social-media-content',
        permanent: true,
      },
      {
        source: '/:locale/blog/las-mejores-herramientas-de-gestion-de-redes-sociales-con',
        destination: '/:locale/blog/software-de-gestion-de-redes-sociales-e-ia-multiplataforma',
        permanent: true,
      },
      {
        source: '/:locale/blog/las-redes-sociales-mas-utilizadas-en-20242025-guia-para',
        destination: '/:locale/blog/las-redes-sociales-mas-utilizadas-en-20242025-guia',
        permanent: true,
      },
      {
        source: '/:locale/blog/las-redes-sociales-mas-utilizadas',
        destination: '/:locale/blog/las-redes-sociales-mas-utilizadas-en-20242025-guia',
        permanent: true,
      },
      // Content consolidation redirects (2026-03-04)
      // Spanish merges
      {
        source: '/:locale/blog/gestion-redes-sociales-ia-empresas-automatizacion',
        destination: '/:locale/blog/gestion-de-redes-sociales-para-empresas-con-ia',
        permanent: true,
      },
      {
        source: '/:locale/blog/las-mejores-herramientas-de-gestion-de-redes-sociales-con-ia',
        destination: '/:locale/blog/software-de-gestion-de-redes-sociales-e-ia-multiplataforma',
        permanent: true,
      },
      {
        source: '/:locale/blog/ia-y-voz-de-marca-en-la-gestion-redes-sociales',
        destination: '/:locale/blog/ia-para-crear-contenido-de-redes-sociales-on-brand-guia',
        permanent: true,
      },
      // English merges
      {
        source: '/blog/ai-social-media-content-generators-for-on-brand-posts',
        destination: '/blog/ai-social-media-content-generator-for-your-brand',
        permanent: true,
      },
      {
        source: '/blog/ai-powered-social-media-management-tips',
        destination: '/blog/ai-social-media-management-for-small-business-antwork',
        permanent: true,
      },
      {
        source: '/blog/free-ai-social-media-post-generators-the-hidden-costs',
        destination: '/blog/beyond-generic-how-to-generate-on-brand-social-media-content',
        permanent: true,
      },
      {
        source: '/blog/ai-social-media-content-editor-on-brand',
        destination: '/blog/best-ai-social-media-content-management-tools-2026',
        permanent: true,
      },
      // Marketing pivot (2026-04-23): /signup → /connect, /features/ai-agent → /features/connect-your-ai.
      // Old blog posts and external backlinks still point at the pre-pivot URLs.
      {
        source: '/signup',
        destination: '/connect',
        permanent: true,
      },
      {
        source: '/:locale/signup',
        destination: '/:locale/connect',
        permanent: true,
      },
      {
        source: '/features/ai-agent',
        destination: '/features/connect-your-ai',
        permanent: true,
      },
      {
        source: '/:locale/features/ai-agent',
        destination: '/:locale/features/connect-your-ai',
        permanent: true,
      },
    ];
  },

  // Allow ngrok dev origins
  allowedDevOrigins: ['*.ngrok-free.dev', '*.ngrok.dev', '*.ngrok.io', '*.ngrok.app'],

  // Image optimization
  images: {
    unoptimized: false,
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'api.dicebear.com',
      },
      {
        protocol: 'https',
        hostname: 'lh3.googleusercontent.com',
      },
      {
        protocol: 'https',
        hostname: 'static.licdn.com',
      },
      {
        protocol: 'https',
        hostname: 'www.googletagmanager.com',
      },
      {
        protocol: 'https',
        hostname: 'www.google-analytics.com',
      },
      {
        protocol: 'https',
        hostname: 'media.licdn.com',
      },
      {
        protocol: 'https',
        hostname: '*.licdn.com',
      },
      {
        protocol: 'https',
        hostname: 'platform-lookaside.fbsbx.com',
      },
      {
        protocol: 'https',
        hostname: '*.fbsbx.com',
      },
      {
        protocol: 'https',
        hostname: '*.cdninstagram.com',
      },
      {
        protocol: 'https',
        hostname: '*.fbcdn.net',
      },
      {
        protocol: 'https',
        hostname: '*.twimg.com',
      },
      {
        protocol: 'https',
        hostname: 'pbs.twimg.com',
      },
      {
        protocol: 'https',
        hostname: 'abs.twimg.com',
      },
      {
        protocol: 'https',
        hostname: 'graph.facebook.com',
      },
      {
        protocol: 'https',
        hostname: 'firebasestorage.googleapis.com',
      },
      {
        protocol: 'https',
        hostname: 'storage.googleapis.com',
      },
      {
        protocol: 'https',
        hostname: 'yt3.ggpht.com',
      },
      {
        protocol: 'https',
        hostname: '*.ggpht.com',
      },
      {
        protocol: 'https',
        hostname: 's.pinimg.com',
      },
      {
        protocol: 'https',
        hostname: '*.pinimg.com',
      },
      {
        protocol: 'https',
        hostname: '*.tiktokcdn.com',
      },
      {
        protocol: 'https',
        hostname: '*.tiktokcdn-eu.com',
      },
      {
        protocol: 'https',
        hostname: '*.tiktokcdn-us.com',
      },
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
      },
      {
        protocol: 'https',
        hostname: 'commondatastorage.googleapis.com',
      },
      {
        protocol: 'https',
        hostname: '*.ngrok-free.dev',
      },
      {
        protocol: 'https',
        hostname: '*.ngrok.dev',
      },
      {
        protocol: 'https',
        hostname: '*.ngrok.io',
      },
      {
        protocol: 'https',
        hostname: '*.ngrok.app',
      },
      {
        protocol: 'http',
        hostname: 'localhost',
      },
      {
        protocol: 'http',
        hostname: '127.0.0.1',
      },
    ],
  },
}

export default withNextIntl(withMDX(nextConfig)) 