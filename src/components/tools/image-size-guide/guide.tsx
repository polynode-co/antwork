'use client';

import React, { useState, useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { trackToolView, trackToolUsage } from '@/lib/tool-analytics';
import { Platform, platformIcons, platformSizesData } from './size-data';

const platformKeys: Platform[] = ['instagram', 'linkedin', 'x', 'facebook', 'tiktok', 'youtube', 'pinterest'];

export default function ImageSizeGuide() {
  const t = useTranslations('tools.imageSizeGuide.component');
  const tTypes = useTranslations('tools.imageSizeGuide.component.imageTypes');
  const tNotes = useTranslations('tools.imageSizeGuide.component.notes');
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

  const getTranslatedNote = (noteKey: string, params?: Record<string, string>): string => {
    if (!noteKey) return '';
    return tNotes(noteKey as string, params);
  };

  return (
    <section className="py-16 bg-[#141414]">
      <div className="container mx-auto px-4">
        <div className="max-w-6xl mx-auto">
          {/* Platform Tabs */}
          <div className="bg-[#0A0A0A] border border-[#222222] rounded-2xl p-6 mb-8">
            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3">
              {platformKeys.map((platform) => (
                <button
                  key={platform}
                  onClick={() => handlePlatformChange(platform)}
                  className={`flex flex-col items-center justify-center gap-2 px-4 py-4 rounded-lg font-medium transition-all ${
                    selectedPlatform === platform
                      ? 'bg-palette-orange text-white'
                      : 'bg-[#141414] text-[#777777] border border-[#222222] hover:border-[#333333]'
                  }`}
                >
                  {platformIcons[platform]}
                  <span className="text-sm">{t(`platforms.${platform}`)}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Size Cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {platformSizesData[selectedPlatform].map((size, index) => (
              <div
                key={index}
                className="bg-[#0A0A0A] border border-[#222222] rounded-xl p-6 hover:border-[#333333] transition-all"
              >
                <h3 className="text-lg font-bold text-white mb-4">
                  {tTypes(size.nameKey as string)}
                </h3>

                <div className="space-y-3 mb-4">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-[#777777]">{t('width')} × {t('height')}:</span>
                    <span className="text-white font-semibold">
                      {size.width} × {size.height}px
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-sm">
                    <span className="text-[#777777]">{t('aspectRatio')}:</span>
                    <span className="text-palette-orange font-semibold">
                      {size.aspectRatio}
                    </span>
                  </div>
                </div>

                {size.noteKey && (
                  <div className="bg-[#141414] border border-palette-orange/20 rounded-lg p-3">
                    <p className="text-xs text-[#777777]">
                      <strong className="text-white">{t('note')}:</strong> {getTranslatedNote(size.noteKey, size.noteParams)}
                    </p>
                  </div>
                )}

                {/* Visual Representation */}
                <div className="mt-4 bg-[#141414] rounded-lg p-4 flex items-center justify-center">
                  <div
                    className="border-2 border-palette-orange/30"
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
          <div className="mt-12 bg-[#0A0A0A] border border-[#222222] rounded-2xl p-8">
            <h3 className="text-2xl font-bold text-white mb-6">
              {t('quickReference', { platform: t(`platforms.${selectedPlatform}`) })}
            </h3>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[#333333]">
                    <th className="text-left py-3 px-4 text-white font-semibold">{t('type')}</th>
                    <th className="text-left py-3 px-4 text-white font-semibold">{t('dimensions')}</th>
                    <th className="text-left py-3 px-4 text-white font-semibold">{t('aspectRatio')}</th>
                  </tr>
                </thead>
                <tbody>
                  {platformSizesData[selectedPlatform].map((size, index) => (
                    <tr
                      key={index}
                      className="border-b border-[#222222] hover:bg-[#141414] transition-colors"
                    >
                      <td className="py-3 px-4 text-[#BBBBBB]">{tTypes(size.nameKey as string)}</td>
                      <td className="py-3 px-4 text-[#BBBBBB] font-mono">
                        {size.width} × {size.height}px
                      </td>
                      <td className="py-3 px-4 text-palette-orange font-semibold">{size.aspectRatio}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Download Tip */}
          <div className="mt-8 p-6 bg-[#0A0A0A] border border-palette-orange/20 rounded-xl">
            <p className="text-sm text-[#BBBBBB]">
              {t('lastUpdated')}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
