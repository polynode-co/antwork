import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';
import ToolLayout from '@/components/tools/tool-layout';
import ToolHero from '@/components/tools/tool-hero';
import ToolCTA from '@/components/tools/tool-cta';
import RelatedTools from '@/components/tools/related-tools';
import CaptionGenerator from '@/components/tools/caption-generator/generator';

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
    title: 'Free Instagram Caption Generator | AI-Powered Captions with Hashtags',
    description: 'Generate engaging Instagram captions with AI. Includes hashtags and emojis. Perfect for businesses, creators, and influencers. Sign up for 3 free captions per day.',
    path: '/tools/caption-generator',
    noIndex: isDev,
  });
}

export default async function CaptionGeneratorPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale} = await params;
  setRequestLocale(locale);

  return (
    <ToolLayout>
      <ToolHero
        badge="AI-Powered"
        title="Instagram Caption Generator"
        description="Generate engaging Instagram captions with AI. Includes relevant hashtags and emojis. Sign up for 3 free captions per day."
      />

      {/* Top CTA Banner */}
      <ToolCTA
        variant="compact"
        title="Generate Unlimited Captions"
        description="Save 10+ hours per week - Let Antwork AI generate all your social media captions automatically"
        ctaText="Start Free Trial"
      />

      {/* Caption Generator Component */}
      <CaptionGenerator />

      {/* About Section */}
      <section className="py-16 bg-[#222222]">
        <div className="container mx-auto px-4">
          <div className="max-w-4xl mx-auto space-y-8 text-palette-cream/80">
            <div>
              <h2 className="text-2xl font-bold text-palette-cream mb-4">
                How to Write Great Instagram Captions
              </h2>
              <p className="mb-4">
                A great Instagram caption can be the difference between a scroll-by and a stop-and-engage. 
                The best captions tell a story, evoke emotion, and encourage interaction with your audience.
              </p>
              <p>
                Our AI caption generator creates authentic, engaging captions tailored to your content. 
                It understands different tones, includes relevant hashtags, and adds emojis naturally to 
                make your posts stand out.
              </p>
            </div>

            <div>
              <h2 className="text-2xl font-bold text-palette-cream mb-4">
                Caption Writing Best Practices
              </h2>
              <ul className="list-disc list-inside space-y-2 ml-4">
                <li><strong className="text-palette-cream">Start with a Hook:</strong> Grab attention in the first line - it&apos;s what shows in the feed</li>
                <li><strong className="text-palette-cream">Tell a Story:</strong> People engage with narratives, not just product descriptions</li>
                <li><strong className="text-palette-cream">Show Personality:</strong> Let your brand voice shine through authentically</li>
                <li><strong className="text-palette-cream">Include a CTA:</strong> End with a question or call-to-action to encourage comments</li>
                <li><strong className="text-palette-cream">Use Line Breaks:</strong> Break up text for easier reading on mobile</li>
                <li><strong className="text-palette-cream">Add Value:</strong> Educate, entertain, or inspire - give people a reason to engage</li>
                <li><strong className="text-palette-cream">Stay Authentic:</strong> Don&apos;t force trends or tones that don&apos;t match your brand</li>
              </ul>
            </div>

            <div>
              <h2 className="text-2xl font-bold text-palette-cream mb-4">
                Hashtag Strategy
              </h2>
              <p className="mb-4">
                Hashtags help your content get discovered by new audiences. Here&apos;s how to use them effectively:
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-[#2a2a2a] p-4 rounded-lg border border-palette-cream/10">
                  <h3 className="font-bold text-palette-cream mb-2">Mix Sizes</h3>
                  <p className="text-sm">Use a mix of popular (100K-1M posts), medium (10K-100K), and niche (1K-10K) hashtags</p>
                </div>
                <div className="bg-[#2a2a2a] p-4 rounded-lg border border-palette-cream/10">
                  <h3 className="font-bold text-palette-cream mb-2">Be Specific</h3>
                  <p className="text-sm">Niche hashtags often perform better than ultra-popular ones</p>
                </div>
                <div className="bg-[#2a2a2a] p-4 rounded-lg border border-palette-cream/10">
                  <h3 className="font-bold text-palette-cream mb-2">Stay Relevant</h3>
                  <p className="text-sm">Only use hashtags directly related to your content</p>
                </div>
                <div className="bg-[#2a2a2a] p-4 rounded-lg border border-palette-cream/10">
                  <h3 className="font-bold text-palette-cream mb-2">Optimal Count</h3>
                  <p className="text-sm">Use 5-10 hashtags per post for best engagement</p>
                </div>
              </div>
            </div>

            <div>
              <h2 className="text-2xl font-bold text-palette-cream mb-4">
                Caption Tones Explained
              </h2>
              <div className="space-y-4">
                <div className="bg-[#2a2a2a] p-4 rounded-lg border border-palette-cream/10">
                  <h3 className="font-bold text-palette-cream mb-2">Professional</h3>
                  <p className="text-sm mb-2">
                    Polished, authoritative, and informative. Perfect for B2B, corporate accounts, 
                    and thought leadership content.
                  </p>
                  <p className="text-xs text-palette-cream/60 italic">
                    Example: &quot;In today&apos;s digital landscape, authentic storytelling drives meaningful 
                    engagement. Here&apos;s how we approach content strategy...&quot;
                  </p>
                </div>

                <div className="bg-[#2a2a2a] p-4 rounded-lg border border-palette-cream/10">
                  <h3 className="font-bold text-palette-cream mb-2">Casual</h3>
                  <p className="text-sm mb-2">
                    Friendly, conversational, and relatable. Great for lifestyle brands, personal 
                    accounts, and community-focused content.
                  </p>
                  <p className="text-xs text-palette-cream/60 italic">
                    Example: &quot;Can we talk about how game-changing this is? Seriously, this might be 
                    my favorite discovery of the year...&quot;
                  </p>
                </div>

                <div className="bg-[#2a2a2a] p-4 rounded-lg border border-palette-cream/10">
                  <h3 className="font-bold text-palette-cream mb-2">Funny</h3>
                  <p className="text-sm mb-2">
                    Witty, playful, and entertaining. Works well for memes, light-hearted brands, 
                    and entertainment content.
                  </p>
                  <p className="text-xs text-palette-cream/60 italic">
                    Example: &quot;Me: I&apos;ll just check Instagram for a minute. Also me: *three hours later* 
                    Wait, why am I watching a tutorial on how to fold fitted sheets?&quot;
                  </p>
                </div>

                <div className="bg-[#2a2a2a] p-4 rounded-lg border border-palette-cream/10">
                  <h3 className="font-bold text-palette-cream mb-2">Inspirational</h3>
                  <p className="text-sm mb-2">
                    Motivating, uplifting, and aspirational. Ideal for fitness, personal development, 
                    and wellness brands.
                  </p>
                  <p className="text-xs text-palette-cream/60 italic">
                    Example: &quot;Every great achievement started with the decision to try. Your journey 
                    doesn&apos;t need to be perfect—it just needs to be yours...&quot;
                  </p>
                </div>
              </div>
            </div>

            <div>
              <h2 className="text-2xl font-bold text-palette-cream mb-4">
                Tips for Using AI-Generated Captions
              </h2>
              <ul className="list-disc list-inside space-y-2 ml-4">
                <li>Use the generated caption as a starting point and add your personal touch</li>
                <li>Edit to match your exact brand voice and specific situation</li>
                <li>Add context-specific details that only you would know</li>
                <li>Test different tones to see what resonates with your audience</li>
                <li>Combine the best parts from multiple generations</li>
                <li>Keep captions authentic - don&apos;t use something that doesn&apos;t feel like &quot;you&quot;</li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* Bottom CTA */}
      <ToolCTA
        title="Generate Unlimited Captions with Antwork"
        description="Stop spending hours on captions. Antwork's AI learns your brand voice and generates authentic, engaging captions for all your posts automatically."
        ctaText="Start Your Free Trial"
      />

      {/* Related Tools */}
      <RelatedTools currentTool="caption-generator" />
    </ToolLayout>
  );
}
