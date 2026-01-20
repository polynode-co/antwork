import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';
import ToolLayout from '@/components/tools/tool-layout';
import ToolHero from '@/components/tools/tool-hero';
import ToolCTA from '@/components/tools/tool-cta';
import RelatedTools from '@/components/tools/related-tools';
import EngagementCalculator from '@/components/tools/engagement-calculator/calculator';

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
    title: 'Free Engagement Rate Calculator | Instagram, TikTok, LinkedIn, X',
    description: 'Calculate your social media engagement rate instantly. Compare with industry benchmarks for Instagram, TikTok, LinkedIn, and X. Free tool, no signup required.',
    path: '/tools/engagement-calculator',
    noIndex: isDev,
  });
}

export default async function EngagementCalculatorPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  return (
    <ToolLayout>
      <ToolHero
        badge="Free Tool"
        title="Engagement Rate Calculator"
        description="Calculate your social media engagement rate and compare with industry benchmarks. Works for Instagram, TikTok, LinkedIn, and X (Twitter)."
      />

      {/* Top CTA Banner */}
      <ToolCTA
        variant="compact"
        title="Track Engagement Automatically"
        description="Antwork users track engagement automatically across all platforms"
        ctaText="Start Free Trial"
      />

      {/* Calculator Component */}
      <EngagementCalculator />

      {/* About Section */}
      <section className="py-16 bg-[#222222]">
        <div className="container mx-auto px-4">
          <div className="max-w-4xl mx-auto space-y-8 text-palette-cream/80">
            <div>
              <h2 className="text-2xl font-bold text-palette-cream mb-4">What is Engagement Rate?</h2>
              <p className="mb-4">
                Engagement rate is a metric used to assess the level of interaction on your social media content. 
                It measures how actively your audience engages with your posts through likes, comments, shares, and saves.
              </p>
              <p>
                A higher engagement rate indicates that your content resonates with your audience and encourages interaction, 
                which is crucial for building a loyal community and improving your reach on social media platforms.
              </p>
            </div>

            <div>
              <h2 className="text-2xl font-bold text-palette-cream mb-4">How to Calculate Engagement Rate</h2>
              <p className="mb-4">
                There are three common methods to calculate engagement rate:
              </p>
              <ul className="list-disc list-inside space-y-2 ml-4">
                <li>
                  <strong className="text-palette-cream">By Followers:</strong> (Total Engagements / Followers) × 100
                  <br />
                  <span className="text-sm text-palette-cream/60">Best for: Comparing accounts of different sizes</span>
                </li>
                <li>
                  <strong className="text-palette-cream">By Reach:</strong> (Total Engagements / Reach) × 100
                  <br />
                  <span className="text-sm text-palette-cream/60">Best for: Understanding content effectiveness</span>
                </li>
                <li>
                  <strong className="text-palette-cream">By Impressions:</strong> (Total Engagements / Impressions) × 100
                  <br />
                  <span className="text-sm text-palette-cream/60">Best for: Measuring content quality</span>
                </li>
              </ul>
            </div>

            <div>
              <h2 className="text-2xl font-bold text-palette-cream mb-4">Industry Benchmarks by Platform</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-[#2a2a2a] p-4 rounded-lg border border-palette-cream/10">
                  <h3 className="font-bold text-palette-cream mb-2">Instagram</h3>
                  <p className="text-sm">Average: 1-3%</p>
                  <p className="text-sm text-palette-cream/60">Good: 3-6% • Excellent: 6%+</p>
                </div>
                <div className="bg-[#2a2a2a] p-4 rounded-lg border border-palette-cream/10">
                  <h3 className="font-bold text-palette-cream mb-2">TikTok</h3>
                  <p className="text-sm">Average: 4-9%</p>
                  <p className="text-sm text-palette-cream/60">Good: 9-15% • Excellent: 15%+</p>
                </div>
                <div className="bg-[#2a2a2a] p-4 rounded-lg border border-palette-cream/10">
                  <h3 className="font-bold text-palette-cream mb-2">LinkedIn</h3>
                  <p className="text-sm">Average: 2-5%</p>
                  <p className="text-sm text-palette-cream/60">Good: 5-8% • Excellent: 8%+</p>
                </div>
                <div className="bg-[#2a2a2a] p-4 rounded-lg border border-palette-cream/10">
                  <h3 className="font-bold text-palette-cream mb-2">X (Twitter)</h3>
                  <p className="text-sm">Average: 0.5-1%</p>
                  <p className="text-sm text-palette-cream/60">Good: 1-2% • Excellent: 2%+</p>
                </div>
              </div>
            </div>

            <div>
              <h2 className="text-2xl font-bold text-palette-cream mb-4">Tips to Improve Engagement Rate</h2>
              <ul className="list-disc list-inside space-y-2 ml-4">
                <li>Post consistently at optimal times when your audience is most active</li>
                <li>Create high-quality, visually appealing content that adds value</li>
                <li>Use relevant hashtags to increase discoverability</li>
                <li>Engage with your audience by responding to comments and messages</li>
                <li>Experiment with different content formats (videos, carousels, stories)</li>
                <li>Ask questions and encourage discussions in your captions</li>
                <li>Collaborate with other creators or brands in your niche</li>
                <li>Analyze your top-performing content and create similar posts</li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* Bottom CTA */}
      <ToolCTA
        title="Ready to Boost Your Engagement?"
        description="Antwork helps you schedule posts at optimal times, generate engaging content with AI, and track performance across all platforms automatically."
        ctaText="Start Your Free Trial"
      />

      {/* Related Tools */}
      <RelatedTools currentTool="engagement-calculator" />
    </ToolLayout>
  );
}
