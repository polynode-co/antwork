import path from 'path';

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Enable standalone output for Docker builds
  output: 'standalone',

  webpack: (config, { isServer }) => {
    config.resolve.alias = {
      ...config.resolve.alias,
      '@': path.join(process.cwd(), 'src'),
    };
    
    // Fix for Google Cloud Tasks dynamic imports
    if (isServer) {
      config.externals = config.externals || [];
      config.externals.push({
        '@google-cloud/tasks': 'commonjs @google-cloud/tasks',
      });
    }
    
    return config;
  },
  
  // Experimental features for better dev performance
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
  
  // Image optimization
  images: {
    domains: ['api.dicebear.com', 'lh3.googleusercontent.com'],
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'media.licdn.com',
      },
      {
        protocol: 'https',
        hostname: '*.licdn.com',
      },
    ],
  },
}

export default nextConfig 