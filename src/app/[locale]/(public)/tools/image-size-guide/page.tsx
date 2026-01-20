import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';
import ToolLayout from '@/components/tools/tool-layout';
import ToolHero from '@/components/tools/tool-hero';
import ToolCTA from '@/components/tools/tool-cta';
import RelatedTools from '@/components/tools/related-tools';
import ImageSizeGuide from '@/components/tools/image-size-guide/guide';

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
    title: 'Social Media Image Size Guide 2026 | All Platforms',
    description: 'Complete reference for social media image dimensions: Instagram, LinkedIn, X, Facebook, TikTok, YouTube. Updated for 2026.',
    path: '/tools/image-size-guide',
    noIndex: isDev,
  });
}

export default async function ImageSizeGuidePage({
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
        title="Social Media Image Size Guide"
        description="Complete reference for image dimensions across all major social media platforms. Updated for 2026."
      />

      {/* Top CTA Banner */}
      <ToolCTA
        variant="compact"
        title="Optimize Images Automatically"
        description="Antwork automatically optimizes your images for each platform"
        ctaText="Start Free Trial"
      />

      {/* Image Size Guide Component */}
      <ImageSizeGuide />

      {/* About Section */}
      <section className="py-16 bg-[#222222]">
        <div className="container mx-auto px-4">
          <div className="max-w-4xl mx-auto space-y-8 text-palette-cream/80">
            <div>
              <h2 className="text-2xl font-bold text-palette-cream mb-4">
                Why Image Dimensions Matter
              </h2>
              <p className="mb-4">
                Using the correct image dimensions for each social media platform ensures your content 
                looks professional and displays properly across all devices. Incorrectly sized images can 
                appear cropped, pixelated, or stretched, which can negatively impact engagement and brand perception.
              </p>
              <p>
                Each platform has specific requirements for different types of content - from profile pictures 
                to cover photos, posts, stories, and ads. Using our guide ensures you always upload images 
                with the optimal dimensions.
              </p>
            </div>

            <div>
              <h2 className="text-2xl font-bold text-palette-cream mb-4">
                Best Practices for Social Media Images
              </h2>
              <ul className="list-disc list-inside space-y-2 ml-4">
                <li><strong className="text-palette-cream">Use High Resolution:</strong> Always upload the highest quality images possible within file size limits</li>
                <li><strong className="text-palette-cream">Maintain Aspect Ratios:</strong> Keep consistent aspect ratios for a cohesive feed aesthetic</li>
                <li><strong className="text-palette-cream">Optimize File Size:</strong> Compress images without losing quality to ensure fast loading</li>
                <li><strong className="text-palette-cream">Consider Mobile:</strong> Most users view social media on mobile devices - design accordingly</li>
                <li><strong className="text-palette-cream">Test Before Posting:</strong> Preview how images will look on different devices</li>
                <li><strong className="text-palette-cream">Include Text Carefully:</strong> Ensure text on images is readable at smaller sizes</li>
                <li><strong className="text-palette-cream">Use Safe Zones:</strong> Keep important content away from edges to avoid cropping</li>
              </ul>
            </div>

            <div>
              <h2 className="text-2xl font-bold text-palette-cream mb-4">
                Image Format Recommendations
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-[#2a2a2a] p-4 rounded-lg border border-palette-cream/10">
                  <h3 className="font-bold text-palette-cream mb-2">JPEG/JPG</h3>
                  <p className="text-sm mb-2">Best for: Photos and images with gradients</p>
                  <p className="text-xs text-palette-cream/60">
                    Smaller file sizes, good quality, widely supported
                  </p>
                </div>
                <div className="bg-[#2a2a2a] p-4 rounded-lg border border-palette-cream/10">
                  <h3 className="font-bold text-palette-cream mb-2">PNG</h3>
                  <p className="text-sm mb-2">Best for: Graphics, logos, and transparent backgrounds</p>
                  <p className="text-xs text-palette-cream/60">
                    Lossless compression, supports transparency
                  </p>
                </div>
                <div className="bg-[#2a2a2a] p-4 rounded-lg border border-palette-cream/10">
                  <h3 className="font-bold text-palette-cream mb-2">WebP</h3>
                  <p className="text-sm mb-2">Best for: Modern web optimization</p>
                  <p className="text-xs text-palette-cream/60">
                    Smaller files, better quality, growing support
                  </p>
                </div>
                <div className="bg-[#2a2a2a] p-4 rounded-lg border border-palette-cream/10">
                  <h3 className="font-bold text-palette-cream mb-2">GIF</h3>
                  <p className="text-sm mb-2">Best for: Simple animations</p>
                  <p className="text-xs text-palette-cream/60">
                    Limited colors, larger files for complex images
                  </p>
                </div>
              </div>
            </div>

            <div>
              <h2 className="text-2xl font-bold text-palette-cream mb-4">
                Common Image Size Mistakes to Avoid
              </h2>
              <ul className="list-disc list-inside space-y-2 ml-4">
                <li>Uploading images that are too small, resulting in pixelation</li>
                <li>Using inconsistent aspect ratios across your content</li>
                <li>Not optimizing file sizes, leading to slow loading times</li>
                <li>Ignoring platform-specific requirements for ads and promoted content</li>
                <li>Forgetting to test how images appear on mobile devices</li>
                <li>Using the same image size for all platforms</li>
                <li>Not leaving safe space around important content</li>
              </ul>
            </div>

            <div>
              <h2 className="text-2xl font-bold text-palette-cream mb-4">
                How to Resize Images
              </h2>
              <p className="mb-4">
                There are several ways to resize images for social media:
              </p>
              <ul className="list-disc list-inside space-y-2 ml-4">
                <li><strong className="text-palette-cream">Photo Editing Software:</strong> Adobe Photoshop, GIMP, or Affinity Photo for professional editing</li>
                <li><strong className="text-palette-cream">Online Tools:</strong> Canva, Adobe Express, or dedicated image resizers</li>
                <li><strong className="text-palette-cream">Mobile Apps:</strong> Snapseed, VSCO, or platform-specific apps</li>
                <li><strong className="text-palette-cream">Social Media Management Tools:</strong> Tools like Antwork automatically optimize images for each platform</li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* Bottom CTA */}
      <ToolCTA
        title="Never Worry About Image Sizes Again"
        description="Antwork automatically resizes and optimizes your images for every platform. Schedule posts with perfectly-sized images across 8+ social networks."
        ctaText="Start Your Free Trial"
      />

      {/* Related Tools */}
      <RelatedTools currentTool="image-size-guide" />
    </ToolLayout>
  );
}
