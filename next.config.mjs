import path from 'path';

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Enable standalone output for Docker builds
  output: 'standalone',
  experimental: {
    // Enable server components directory
    serverComponentsExternalPackages: ['firebase-admin', '@google-cloud/tasks'],
    // Optimize package imports for faster builds
    optimizePackageImports: [
      'lucide-react',
      '@radix-ui/react-icons',
      '@radix-ui/react-avatar',
      '@radix-ui/react-button',
      '@radix-ui/react-dialog',
      '@radix-ui/react-dropdown-menu',
      '@radix-ui/react-select',
      '@radix-ui/react-textarea',
    ],
    // Enable faster refresh
    swcMinify: true,
  },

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
    
    return config;
  },
  
  // Image optimization
  images: {
    // Allow unoptimized images for external domains (needed for brand extraction logos)
    unoptimized: false,
    domains: [
      'api.dicebear.com', 
      'lh3.googleusercontent.com',
      'scontent-bru2-1.cdninstagram.com',
      'scontent.cdninstagram.com',
      'cdninstagram.com',
      'pbs.twimg.com',
      'abs.twimg.com',
      'media.licdn.com',
      'static.licdn.com',
      'platform-lookaside.fbsbx.com',
      'graph.facebook.com',
      'scontent.xx.fbcdn.net',
      'scontent-a.xx.fbcdn.net',
      'scontent-b.xx.fbcdn.net',
      'scontent-c.xx.fbcdn.net',
      'scontent-d.xx.fbcdn.net',
      'scontent-e.xx.fbcdn.net',
      'scontent-f.xx.fbcdn.net',
      'scontent-g.xx.fbcdn.net',
      'scontent-h.xx.fbcdn.net',
      'scontent-i.xx.fbcdn.net',
      'scontent-j.xx.fbcdn.net',
      'scontent-k.xx.fbcdn.net',
      'scontent-l.xx.fbcdn.net',
      'scontent-m.xx.fbcdn.net',
      'scontent-n.xx.fbcdn.net',
      'scontent-o.xx.fbcdn.net',
      'scontent-p.xx.fbcdn.net',
      'scontent-q.xx.fbcdn.net',
      'scontent-r.xx.fbcdn.net',
      'scontent-s.xx.fbcdn.net',
      'scontent-t.xx.fbcdn.net',
      'scontent-u.xx.fbcdn.net',
      'scontent-v.xx.fbcdn.net',
      'scontent-w.xx.fbcdn.net',
      'scontent-x.xx.fbcdn.net',
      'scontent-y.xx.fbcdn.net',
      'scontent-z.xx.fbcdn.net',
      'www.googletagmanager.com',
      'www.google-analytics.com',
      'firebasestorage.googleapis.com',
      'yt3.ggpht.com',
      'www.redditstatic.com',
      'i.redd.it',
      's.pinimg.com',
      'i.pinimg.com',
      'p16-pu-sign-no.tiktokcdn-eu.com',
      'p16.tiktokcdn.com',
      'p77.tiktokcdn.com',
      'cdn.discordapp.com'
    ],
    remotePatterns: [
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
        hostname: 'yt3.ggpht.com',
      },
      {
        protocol: 'https',
        hostname: '*.ggpht.com',
      },
      {
        protocol: 'https',
        hostname: 'www.redditstatic.com',
      },
      {
        protocol: 'https',
        hostname: '*.redditstatic.com',
      },
      {
        protocol: 'https',
        hostname: 'i.redd.it',
      },
      {
        protocol: 'https',
        hostname: '*.redd.it',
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
        hostname: 'cdn.discordapp.com',
      },
    ],
  },
}

export default nextConfig 