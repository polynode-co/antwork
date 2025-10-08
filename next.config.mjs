import path from 'path';

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Enable standalone output for Docker builds
  output: 'standalone',
  experimental: {
    // Enable server components directory
    // Don't externalize @google-cloud/tasks - we need webpack to bundle it
    serverComponentsExternalPackages: ['firebase-admin'],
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
    
    // Don't externalize @google-cloud/tasks - let webpack bundle it
    // This ensures JSON config files are included
    if (isServer) {
      // Remove @google-cloud/tasks from externals if it exists
      config.externals = config.externals || [];
    }
    
    return config;
  },
  
  // Ensure Cloud Tasks ESM JSON config is included in standalone output
  outputFileTracingIncludes: {
    '/api/posts/create': ['node_modules/@google-cloud/tasks/build/esm/src/v2/cloud_tasks_client_config.json'],
    '/api/posts/update': ['node_modules/@google-cloud/tasks/build/esm/src/v2/cloud_tasks_client_config.json'],
    '/api/posts/delete': ['node_modules/@google-cloud/tasks/build/esm/src/v2/cloud_tasks_client_config.json'],
    '/api/posts/publish': ['node_modules/@google-cloud/tasks/build/esm/src/v2/cloud_tasks_client_config.json'],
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