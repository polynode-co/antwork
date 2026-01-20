import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';
import ToolLayout from '@/components/tools/tool-layout';
import ToolHero from '@/components/tools/tool-hero';
import ToolCTA from '@/components/tools/tool-cta';
import RelatedTools from '@/components/tools/related-tools';
import CharacterCounter from '@/components/tools/character-counter/counter';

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
    title: 'Free Twitter/X Character Counter | Thread Splitter Tool',
    description: 'Count characters for X (Twitter), LinkedIn, Instagram posts. Automatically split long text into threads. Real-time character counting for all platforms.',
    path: '/tools/character-counter',
    noIndex: isDev,
  });
}

export default async function CharacterCounterPage({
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
        title="Twitter/X Character Counter"
        description="Count characters and split threads for X (Twitter), LinkedIn, Instagram, and Facebook. Real-time character counting with platform-specific limits."
      />

      {/* Top CTA Banner */}
      <ToolCTA
        variant="compact"
        title="Schedule Optimized Posts"
        description="Schedule optimized posts to X and 7 other platforms with Antwork"
        ctaText="Start Free Trial"
      />

      {/* Counter Component */}
      <CharacterCounter />

      {/* Character Limits Reference */}
      <section className="py-16 bg-[#222222]">
        <div className="container mx-auto px-4">
          <div className="max-w-4xl mx-auto">
            <h2 className="text-2xl font-bold text-palette-cream mb-6 text-center">
              Social Media Character Limits
            </h2>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-[#2a2a2a] p-6 rounded-lg border border-palette-cream/10">
                <h3 className="font-bold text-palette-cream mb-3">X (Twitter)</h3>
                <div className="space-y-2 text-sm text-palette-cream/80">
                  <div className="flex justify-between">
                    <span>Post (Regular):</span>
                    <span className="text-[#ff6d1f] font-semibold">280 characters</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Post (Premium):</span>
                    <span className="text-[#ff6d1f] font-semibold">25,000 characters</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Username:</span>
                    <span className="text-[#ff6d1f] font-semibold">15 characters</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Display Name:</span>
                    <span className="text-[#ff6d1f] font-semibold">50 characters</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Bio:</span>
                    <span className="text-[#ff6d1f] font-semibold">160 characters</span>
                  </div>
                </div>
              </div>

              <div className="bg-[#2a2a2a] p-6 rounded-lg border border-palette-cream/10">
                <h3 className="font-bold text-palette-cream mb-3">Instagram</h3>
                <div className="space-y-2 text-sm text-palette-cream/80">
                  <div className="flex justify-between">
                    <span>Caption:</span>
                    <span className="text-[#ff6d1f] font-semibold">2,200 characters</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Username:</span>
                    <span className="text-[#ff6d1f] font-semibold">30 characters</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Bio:</span>
                    <span className="text-[#ff6d1f] font-semibold">150 characters</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Hashtags per post:</span>
                    <span className="text-[#ff6d1f] font-semibold">30 hashtags</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Comment:</span>
                    <span className="text-[#ff6d1f] font-semibold">2,200 characters</span>
                  </div>
                </div>
              </div>

              <div className="bg-[#2a2a2a] p-6 rounded-lg border border-palette-cream/10">
                <h3 className="font-bold text-palette-cream mb-3">LinkedIn</h3>
                <div className="space-y-2 text-sm text-palette-cream/80">
                  <div className="flex justify-between">
                    <span>Post:</span>
                    <span className="text-[#ff6d1f] font-semibold">3,000 characters</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Article:</span>
                    <span className="text-[#ff6d1f] font-semibold">125,000 characters</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Headline:</span>
                    <span className="text-[#ff6d1f] font-semibold">220 characters</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Summary:</span>
                    <span className="text-[#ff6d1f] font-semibold">2,600 characters</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Comment:</span>
                    <span className="text-[#ff6d1f] font-semibold">1,250 characters</span>
                  </div>
                </div>
              </div>

              <div className="bg-[#2a2a2a] p-6 rounded-lg border border-palette-cream/10">
                <h3 className="font-bold text-palette-cream mb-3">Facebook</h3>
                <div className="space-y-2 text-sm text-palette-cream/80">
                  <div className="flex justify-between">
                    <span>Post:</span>
                    <span className="text-[#ff6d1f] font-semibold">63,206 characters</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Username:</span>
                    <span className="text-[#ff6d1f] font-semibold">50 characters</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Bio:</span>
                    <span className="text-[#ff6d1f] font-semibold">101 characters</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Comment:</span>
                    <span className="text-[#ff6d1f] font-semibold">8,000 characters</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Tips Section */}
      <section className="py-16 bg-[#2a2a2a]">
        <div className="container mx-auto px-4">
          <div className="max-w-4xl mx-auto space-y-8 text-palette-cream/80">
            <div>
              <h2 className="text-2xl font-bold text-palette-cream mb-4">How to Write Effective Twitter/X Threads</h2>
              <ul className="list-disc list-inside space-y-2 ml-4">
                <li>Start with a hook that grabs attention in the first tweet</li>
                <li>Keep each tweet focused on one main point</li>
                <li>Use numbered tweets (1/10, 2/10) to show thread length</li>
                <li>End with a call-to-action (follow, retweet, visit link)</li>
                <li>Add relevant hashtags to the last tweet for better reach</li>
                <li>Use line breaks to improve readability</li>
                <li>Preview your thread before posting to check flow</li>
              </ul>
            </div>

            <div>
              <h2 className="text-2xl font-bold text-palette-cream mb-4">Character Count Tips</h2>
              <ul className="list-disc list-inside space-y-2 ml-4">
                <li>Links count as 23 characters on X, regardless of actual length</li>
                <li>Mentions (@username) count toward character limit</li>
                <li>Hashtags (#) count as characters, use them wisely</li>
                <li>Emojis typically count as 1-2 characters depending on type</li>
                <li>Save space by using abbreviations where appropriate</li>
                <li>Break long content into multiple posts or threads</li>
              </ul>
            </div>

            <div>
              <h2 className="text-2xl font-bold text-palette-cream mb-4">Why Character Count Matters</h2>
              <p className="mb-4">
                Each social media platform has specific character limits designed to encourage concise, 
                engaging content. Staying within these limits ensures your message is displayed properly 
                and reaches your audience as intended.
              </p>
              <p>
                Understanding character limits helps you craft more effective posts, avoid truncation, 
                and optimize your content strategy for each platform.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Bottom CTA */}
      <ToolCTA
        title="Schedule Your Perfectly-Sized Posts"
        description="Antwork automatically optimizes your content for each platform and schedules posts at the best times. Never worry about character limits again."
        ctaText="Start Your Free Trial"
      />

      {/* Related Tools */}
      <RelatedTools currentTool="character-counter" />
    </ToolLayout>
  );
}
