'use client';

import React, { useState, useEffect } from 'react';
import { Instagram, Linkedin, Facebook, Youtube } from 'lucide-react';
import { trackToolView, trackToolUsage } from '@/lib/tool-analytics';

type Platform = 'instagram' | 'linkedin' | 'x' | 'facebook' | 'tiktok' | 'youtube' | 'pinterest';

interface ImageSize {
  name: string;
  width: number;
  height: number;
  aspectRatio: string;
  note?: string;
}

const platformSizes: Record<Platform, { name: string; icon: React.ReactNode; sizes: ImageSize[] }> = {
  instagram: {
    name: 'Instagram',
    icon: <Instagram className="w-6 h-6" />,
    sizes: [
      { name: 'Profile Picture', width: 320, height: 320, aspectRatio: '1:1', note: 'Displays as 110x110' },
      { name: 'Feed Post (Square)', width: 1080, height: 1080, aspectRatio: '1:1' },
      { name: 'Feed Post (Landscape)', width: 1080, height: 566, aspectRatio: '1.91:1' },
      { name: 'Feed Post (Portrait)', width: 1080, height: 1350, aspectRatio: '4:5' },
      { name: 'Stories', width: 1080, height: 1920, aspectRatio: '9:16' },
      { name: 'Reels', width: 1080, height: 1920, aspectRatio: '9:16' },
      { name: 'IGTV Cover', width: 420, height: 654, aspectRatio: '1:1.55' },
      { name: 'Carousel', width: 1080, height: 1080, aspectRatio: '1:1' },
    ],
  },
  linkedin: {
    name: 'LinkedIn',
    icon: <Linkedin className="w-6 h-6" />,
    sizes: [
      { name: 'Profile Picture', width: 400, height: 400, aspectRatio: '1:1', note: 'Displays as 300x300' },
      { name: 'Cover Photo', width: 1584, height: 396, aspectRatio: '4:1' },
      { name: 'Feed Post', width: 1200, height: 627, aspectRatio: '1.91:1' },
      { name: 'Company Logo', width: 300, height: 300, aspectRatio: '1:1' },
      { name: 'Company Cover', width: 1128, height: 191, aspectRatio: '5.9:1' },
      { name: 'Link Preview', width: 1200, height: 627, aspectRatio: '1.91:1' },
      { name: 'Blog Post', width: 1200, height: 627, aspectRatio: '1.91:1' },
      { name: 'Carousel', width: 1080, height: 1080, aspectRatio: '1:1' },
    ],
  },
  x: {
    name: 'X (Twitter)',
    icon: <div className="w-6 h-6 font-bold flex items-center justify-center">𝕏</div>,
    sizes: [
      { name: 'Profile Picture', width: 400, height: 400, aspectRatio: '1:1', note: 'Displays as 48x48-200x200' },
      { name: 'Header Photo', width: 1500, height: 500, aspectRatio: '3:1' },
      { name: 'In-Stream Photo', width: 1600, height: 900, aspectRatio: '16:9', note: 'Max 5MB' },
      { name: 'In-Stream Photo (Mobile)', width: 1200, height: 675, aspectRatio: '16:9' },
      { name: 'Card Image', width: 800, height: 418, aspectRatio: '1.91:1' },
      { name: 'Card Image (App)', width: 800, height: 800, aspectRatio: '1:1' },
    ],
  },
  facebook: {
    name: 'Facebook',
    icon: <Facebook className="w-6 h-6" />,
    sizes: [
      { name: 'Profile Picture', width: 180, height: 180, aspectRatio: '1:1', note: 'Displays as 170x170' },
      { name: 'Cover Photo', width: 820, height: 312, aspectRatio: '2.7:1', note: 'Desktop: 820x312, Mobile: 640x360' },
      { name: 'Feed Post', width: 1200, height: 630, aspectRatio: '1.91:1' },
      { name: 'Stories', width: 1080, height: 1920, aspectRatio: '9:16' },
      { name: 'Event Cover', width: 1920, height: 1080, aspectRatio: '16:9' },
      { name: 'Link Preview', width: 1200, height: 630, aspectRatio: '1.91:1' },
      { name: 'Video Upload', width: 1280, height: 720, aspectRatio: '16:9', note: 'Min 1080x1080' },
    ],
  },
  tiktok: {
    name: 'TikTok',
    icon: <div className="w-6 h-6 font-bold flex items-center justify-center text-lg">♪</div>,
    sizes: [
      { name: 'Profile Picture', width: 200, height: 200, aspectRatio: '1:1' },
      { name: 'Video', width: 1080, height: 1920, aspectRatio: '9:16', note: 'Max 287MB' },
      { name: 'Video (Alternative)', width: 720, height: 1280, aspectRatio: '9:16' },
      { name: 'Thumbnail', width: 1080, height: 1920, aspectRatio: '9:16' },
    ],
  },
  youtube: {
    name: 'YouTube',
    icon: <Youtube className="w-6 h-6" />,
    sizes: [
      { name: 'Profile Picture', width: 800, height: 800, aspectRatio: '1:1', note: 'Displays as 98x98-900x900' },
      { name: 'Channel Art', width: 2560, height: 1440, aspectRatio: '16:9', note: 'Safe area: 1546x423' },
      { name: 'Video Thumbnail', width: 1280, height: 720, aspectRatio: '16:9', note: 'Min 640x360' },
      { name: 'Video Upload', width: 1920, height: 1080, aspectRatio: '16:9', note: 'Max 128GB' },
      { name: 'Shorts', width: 1080, height: 1920, aspectRatio: '9:16', note: 'Max 60 seconds' },
      { name: 'Story', width: 1080, height: 1920, aspectRatio: '9:16' },
    ],
  },
  pinterest: {
    name: 'Pinterest',
    icon: <div className="w-6 h-6 font-bold flex items-center justify-center text-lg">℗</div>,
    sizes: [
      { name: 'Profile Picture', width: 165, height: 165, aspectRatio: '1:1' },
      { name: 'Standard Pin', width: 1000, height: 1500, aspectRatio: '2:3', note: 'Optimal ratio' },
      { name: 'Square Pin', width: 1000, height: 1000, aspectRatio: '1:1' },
      { name: 'Long Pin', width: 1000, height: 2100, aspectRatio: '1:2.1', note: 'Max recommended' },
      { name: 'Board Cover', width: 600, height: 600, aspectRatio: '1:1' },
      { name: 'Story Pin', width: 1080, height: 1920, aspectRatio: '9:16' },
    ],
  },
};

export default function ImageSizeGuide() {
  const [selectedPlatform, setSelectedPlatform] = useState<Platform>('instagram');

  // Track tool view on mount
  useEffect(() => {
    trackToolView('image-size-guide');
  }, []);

  // Track platform selection
  const handlePlatformChange = (platform: Platform) => {
    setSelectedPlatform(platform);
    trackToolUsage('image-size-guide', {
      action: 'platform_selected',
      platform,
    });
  };

  return (
    <section className="py-16 bg-[#2a2a2a]">
      <div className="container mx-auto px-4">
        <div className="max-w-6xl mx-auto">
          {/* Platform Tabs */}
          <div className="bg-[#222222] border border-palette-cream/10 rounded-2xl p-6 mb-8">
            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3">
              {(Object.keys(platformSizes) as Platform[]).map((platform) => (
                <button
                  key={platform}
                  onClick={() => handlePlatformChange(platform)}
                  className={`flex flex-col items-center justify-center gap-2 px-4 py-4 rounded-lg font-medium transition-all ${
                    selectedPlatform === platform
                      ? 'bg-[#ff6d1f] text-white'
                      : 'bg-[#2a2a2a] text-palette-cream/70 border border-palette-cream/10 hover:border-[#ff6d1f]/30'
                  }`}
                >
                  {platformSizes[platform].icon}
                  <span className="text-sm">{platformSizes[platform].name}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Size Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {platformSizes[selectedPlatform].sizes.map((size, index) => (
              <div
                key={index}
                className="bg-[#222222] border border-palette-cream/10 rounded-xl p-6 hover:border-[#ff6d1f]/30 transition-all"
              >
                <h3 className="text-lg font-bold text-palette-cream mb-4">
                  {size.name}
                </h3>

                <div className="space-y-3 mb-4">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-palette-cream/70">Dimensions:</span>
                    <span className="text-palette-cream font-semibold">
                      {size.width} × {size.height}px
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-sm">
                    <span className="text-palette-cream/70">Aspect Ratio:</span>
                    <span className="text-[#ff6d1f] font-semibold">
                      {size.aspectRatio}
                    </span>
                  </div>
                </div>

                {size.note && (
                  <div className="bg-[#2a2a2a] border border-[#ff6d1f]/20 rounded-lg p-3">
                    <p className="text-xs text-palette-cream/70">
                      <strong className="text-palette-cream">Note:</strong> {size.note}
                    </p>
                  </div>
                )}

                {/* Visual Representation */}
                <div className="mt-4 bg-[#2a2a2a] rounded-lg p-4 flex items-center justify-center">
                  <div
                    className="border-2 border-[#ff6d1f]/30"
                    style={{
                      width: '100%',
                      maxWidth: '100px',
                      aspectRatio: `${size.width} / ${size.height}`,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>

          {/* Quick Reference Table */}
          <div className="mt-12 bg-[#222222] border border-palette-cream/10 rounded-2xl p-8">
            <h3 className="text-2xl font-bold text-palette-cream mb-6">
              Quick Reference: {platformSizes[selectedPlatform].name}
            </h3>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-palette-cream/20">
                    <th className="text-left py-3 px-4 text-palette-cream font-semibold">Type</th>
                    <th className="text-left py-3 px-4 text-palette-cream font-semibold">Dimensions</th>
                    <th className="text-left py-3 px-4 text-palette-cream font-semibold">Aspect Ratio</th>
                  </tr>
                </thead>
                <tbody>
                  {platformSizes[selectedPlatform].sizes.map((size, index) => (
                    <tr
                      key={index}
                      className="border-b border-palette-cream/10 hover:bg-[#2a2a2a] transition-colors"
                    >
                      <td className="py-3 px-4 text-palette-cream/80">{size.name}</td>
                      <td className="py-3 px-4 text-palette-cream/80 font-mono">
                        {size.width} × {size.height}px
                      </td>
                      <td className="py-3 px-4 text-[#ff6d1f] font-semibold">{size.aspectRatio}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Download Tip */}
          <div className="mt-8 p-6 bg-[#222222] border border-[#ff6d1f]/20 rounded-xl">
            <p className="text-sm text-palette-cream/80">
              <strong className="text-palette-cream">💡 Pro Tip:</strong> Bookmark this page for quick reference! 
              We update these dimensions whenever platforms make changes. Last updated: January 2026.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
