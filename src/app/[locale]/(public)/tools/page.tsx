import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';
import Link from 'next/link';
import { Calculator, Type, Hash, Image as ImageIcon, Wand2 } from 'lucide-react';
import ToolLayout from '@/components/tools/tool-layout';
import ToolHero from '@/components/tools/tool-hero';
import { Container } from '@/components/tools/tool-layout';

export const revalidate = 3600;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params;
  setRequestLocale(locale);
  
  const isDev = process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development';
  
  return generatePageMetadata({
    locale,
    title: 'Free Social Media Tools | Antwork',
    description: 'Free tools for social media managers: engagement calculator, caption generator, character counter, font generator, and image size guide. Sign up for AI-powered tools.',
    path: '/tools',
    noIndex: isDev,
  });
}

const tools = [
  {
    slug: 'engagement-calculator',
    title: 'Engagement Rate Calculator',
    description: 'Calculate engagement rates for Instagram, TikTok, LinkedIn, and X. Compare against industry benchmarks.',
    icon: Calculator,
    badge: 'Most Popular',
    searches: '18.1K/mo',
  },
  {
    slug: 'character-counter',
    title: 'Twitter/X Character Counter',
    description: 'Count characters and split threads for X, LinkedIn, and Instagram. Real-time character counting.',
    icon: Hash,
    searches: '3.6K/mo',
  },
  {
    slug: 'caption-generator',
    title: 'Instagram Caption Generator',
    description: 'Generate AI-powered captions with hashtags and emojis. Free account includes 3 generations/day.',
    icon: Wand2,
    badge: 'AI-Powered',
    searches: '22.2K/mo',
  },
  {
    slug: 'font-generator',
    title: 'Instagram Font Generator',
    description: 'Convert text to fancy Unicode fonts for Instagram bios and posts. 20+ font styles available.',
    icon: Type,
    searches: '60.5K/mo',
  },
  {
    slug: 'image-size-guide',
    title: 'Social Media Image Size Guide',
    description: 'Complete reference and resizer for all platform image dimensions. Includes Instagram, LinkedIn, X, Facebook, TikTok.',
    icon: ImageIcon,
    searches: '1.9K/mo',
  },
];

export default async function ToolsPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  return (
    <ToolLayout>
      <ToolHero
        title="Free Social Media Tools"
        description="Professional-grade tools for social media managers, marketers, and creators. Most tools are free with no signup. AI tools require a free account."
      />

      <section className="py-16 md:py-24 bg-[#2a2a2a]">
        <Container>
          <div className="max-w-6xl mx-auto">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {tools.map((tool) => {
                const Icon = tool.icon;
                return (
                  <Link
                    key={tool.slug}
                    href={`/tools/${tool.slug}`}
                    className="group bg-[#222222] border border-palette-cream/10 rounded-xl p-6 hover:border-[#ff6d1f]/30 transition-all duration-300 hover:shadow-xl"
                  >
                    {tool.badge && (
                      <span className="inline-block px-3 py-1 bg-[#ff6d1f]/10 text-[#ff6d1f] text-xs font-semibold rounded-full mb-4">
                        {tool.badge}
                      </span>
                    )}

                    <div className="w-12 h-12 bg-[#ff6d1f]/10 rounded-lg flex items-center justify-center mb-4 group-hover:bg-[#ff6d1f]/20 transition-colors">
                      <Icon className="w-6 h-6 text-[#ff6d1f]" />
                    </div>

                    <h3 className="text-xl font-bold text-palette-cream mb-2">
                      {tool.title}
                    </h3>
                    
                    <p className="text-sm text-palette-cream/70 mb-4">
                      {tool.description}
                    </p>

                    <div className="flex items-center justify-between text-xs text-palette-cream/50">
                      <span>{tool.searches} searches</span>
                      <span className="text-[#ff6d1f] group-hover:translate-x-1 transition-transform">→</span>
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>
        </Container>
      </section>

      {/* Why Use Our Tools */}
      <section className="py-16 md:py-24 bg-[#222222]">
        <Container>
          <div className="max-w-6xl mx-auto">
            <div className="text-center mb-12">
              <h2 className="text-3xl md:text-4xl font-bold text-palette-cream mb-4">
                Why Use Antwork&apos;s Free Tools?
              </h2>
              <p className="text-lg text-palette-cream/70 max-w-2xl mx-auto">
                Built by social media experts, designed for professionals
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
              <div className="text-center">
                <div className="w-16 h-16 bg-[#ff6d1f]/10 rounded-xl flex items-center justify-center mx-auto mb-4">
                  <span className="text-2xl">🚀</span>
                </div>
                <h3 className="text-xl font-bold text-palette-cream mb-2">Always Free</h3>
                <p className="text-palette-cream/70">No hidden paywalls. Use all tools unlimited times without signup.</p>
              </div>

              <div className="text-center">
                <div className="w-16 h-16 bg-[#ff6d1f]/10 rounded-xl flex items-center justify-center mx-auto mb-4">
                  <span className="text-2xl">⚡</span>
                </div>
                <h3 className="text-xl font-bold text-palette-cream mb-2">Fast & Modern</h3>
                <p className="text-palette-cream/70">Built with latest tech. No ads, no clutter, just tools that work.</p>
              </div>

              <div className="text-center">
                <div className="w-16 h-16 bg-[#ff6d1f]/10 rounded-xl flex items-center justify-center mx-auto mb-4">
                  <span className="text-2xl">🎯</span>
                </div>
                <h3 className="text-xl font-bold text-palette-cream mb-2">Multi-Platform</h3>
                <p className="text-palette-cream/70">Optimized for all major platforms: Instagram, TikTok, LinkedIn, X, Facebook.</p>
              </div>
            </div>
          </div>
        </Container>
      </section>
    </ToolLayout>
  );
}
