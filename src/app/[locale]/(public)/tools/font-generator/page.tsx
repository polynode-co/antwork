import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';
import ToolLayout from '@/components/tools/tool-layout';
import ToolHero from '@/components/tools/tool-hero';
import ToolCTA from '@/components/tools/tool-cta';
import RelatedTools from '@/components/tools/related-tools';
import FontGenerator from '@/components/tools/font-generator/generator';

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
    title: 'Free Instagram Font Generator | 20+ Fancy Text Styles',
    description: 'Generate fancy Unicode fonts for Instagram bios and posts. Copy and paste stylish text instantly. Works for all social media platforms.',
    path: '/tools/font-generator',
    noIndex: isDev,
  });
}

export default async function FontGeneratorPage({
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
        title="Instagram Font Generator"
        description="Convert your text to fancy Unicode fonts. Perfect for Instagram bios, captions, and posts. Works on all social media platforms."
      />

      {/* Top CTA Banner */}
      <ToolCTA
        variant="compact"
        title="Create Branded Content at Scale"
        description="Create branded content at scale with Antwork's AI-powered design tools"
        ctaText="Start Free Trial"
      />

      {/* Font Generator Component */}
      <FontGenerator />

      {/* About Section */}
      <section className="py-16 bg-[#222222]">
        <div className="container mx-auto px-4">
          <div className="max-w-4xl mx-auto space-y-8 text-palette-cream/80">
            <div>
              <h2 className="text-2xl font-bold text-palette-cream mb-4">
                How to Use Fancy Fonts on Instagram
              </h2>
              <p className="mb-4">
                Instagram doesn&apos;t have built-in support for different fonts, but you can use Unicode 
                characters to create stylish text. Our font generator converts your plain text into 
                various Unicode font styles that you can copy and paste anywhere.
              </p>
              <p>
                These fancy fonts work on Instagram, Facebook, Twitter/X, TikTok, and any platform 
                that supports Unicode characters.
              </p>
            </div>

            <div>
              <h2 className="text-2xl font-bold text-palette-cream mb-4">
                Where to Use Fancy Fonts
              </h2>
              <ul className="list-disc list-inside space-y-2 ml-4">
                <li><strong className="text-palette-cream">Instagram Bio:</strong> Stand out with a unique bio font that catches attention</li>
                <li><strong className="text-palette-cream">Captions:</strong> Make your captions more engaging and eye-catching</li>
                <li><strong className="text-palette-cream">Stories:</strong> Add stylish text to your Instagram stories</li>
                <li><strong className="text-palette-cream">Comments:</strong> Make your comments stand out from the crowd</li>
                <li><strong className="text-palette-cream">X/Twitter:</strong> Create memorable tweets with unique fonts</li>
                <li><strong className="text-palette-cream">Facebook:</strong> Enhance your posts and profile information</li>
                <li><strong className="text-palette-cream">TikTok:</strong> Add personality to your bio and comments</li>
                <li><strong className="text-palette-cream">LinkedIn:</strong> Make your professional profile stand out</li>
              </ul>
            </div>

            <div>
              <h2 className="text-2xl font-bold text-palette-cream mb-4">
                Popular Font Styles
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-[#2a2a2a] p-4 rounded-lg border border-palette-cream/10">
                  <h3 className="font-bold text-palette-cream mb-2">Bold & Italic</h3>
                  <p className="text-sm">Perfect for emphasizing key words or creating impactful headlines</p>
                </div>
                <div className="bg-[#2a2a2a] p-4 rounded-lg border border-palette-cream/10">
                  <h3 className="font-bold text-palette-cream mb-2">Monospace</h3>
                  <p className="text-sm">Great for code snippets or creating a technical, minimalist look</p>
                </div>
                <div className="bg-[#2a2a2a] p-4 rounded-lg border border-palette-cream/10">
                  <h3 className="font-bold text-palette-cream mb-2">Cursive & Script</h3>
                  <p className="text-sm">Elegant and sophisticated, ideal for beauty and fashion brands</p>
                </div>
                <div className="bg-[#2a2a2a] p-4 rounded-lg border border-palette-cream/10">
                  <h3 className="font-bold text-palette-cream mb-2">Outlined & Bubble</h3>
                  <p className="text-sm">Fun and playful, perfect for casual and creative content</p>
                </div>
              </div>
            </div>

            <div>
              <h2 className="text-2xl font-bold text-palette-cream mb-4">
                Tips for Using Fancy Fonts
              </h2>
              <ul className="list-disc list-inside space-y-2 ml-4">
                <li>Don&apos;t overuse fancy fonts - use them strategically for maximum impact</li>
                <li>Ensure readability - some fonts are harder to read than others</li>
                <li>Test on mobile devices - most Instagram users browse on mobile</li>
                <li>Match your brand aesthetic - choose fonts that align with your brand personality</li>
                <li>Use sparingly in captions - too much fancy text can look cluttered</li>
                <li>Combine with emojis for added visual interest</li>
                <li>Save your favorite combinations for consistent branding</li>
              </ul>
            </div>

            <div>
              <h2 className="text-2xl font-bold text-palette-cream mb-4">
                Are These Fonts Safe to Use?
              </h2>
              <p className="mb-4">
                Yes! These fonts are simply Unicode characters that are part of the standard character set. 
                They&apos;re not &quot;hacks&quot; or modifications to Instagram - they&apos;re legitimate characters that work 
                across all platforms and devices.
              </p>
              <p>
                All major social media platforms support Unicode, so your fancy text will display correctly 
                for all your followers. However, very old devices or browsers might not support all Unicode 
                characters.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Bottom CTA */}
      <ToolCTA
        title="Take Your Social Media to the Next Level"
        description="Antwork helps you create stunning, on-brand content with AI-powered tools, schedule posts across 8+ platforms, and track performance automatically."
        ctaText="Start Your Free Trial"
      />

      {/* Related Tools */}
      <RelatedTools currentTool="font-generator" />
    </ToolLayout>
  );
}
