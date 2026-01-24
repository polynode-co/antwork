'use client';

import React, { useState, useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Copy, Scissors } from 'lucide-react';
import { trackToolView, trackToolUsage, trackResultCopy } from '@/lib/tool-analytics';

type Platform = 'x' | 'instagram' | 'linkedin' | 'facebook';

interface PlatformLimit {
  limit: number;
  color: string;
}

const platformLimitsConfig: Record<Platform, PlatformLimit> = {
  x: { limit: 280, color: 'text-blue-500' },
  instagram: { limit: 2200, color: 'text-pink-500' },
  linkedin: { limit: 3000, color: 'text-blue-600' },
  facebook: { limit: 63206, color: 'text-blue-700' },
};

export default function CharacterCounter() {
  const t = useTranslations('tools.characterCounter.component');
  const [text, setText] = useState<string>('');
  const [platform, setPlatform] = useState<Platform>('x');
  const [thread, setThread] = useState<string[]>([]);
  const [showThread, setShowThread] = useState(false);
  const [copySuccess, setCopySuccess] = useState(false);

  // Track tool view on mount
  useEffect(() => {
    trackToolView('character-counter');
  }, []);

  const charCount = text.length;
  const limit = platformLimitsConfig[platform].limit;
  const remaining = limit - charCount;
  const percentage = (charCount / limit) * 100;

  useEffect(() => {
    if (copySuccess) {
      const timer = setTimeout(() => setCopySuccess(false), 2000);
      return () => clearTimeout(timer);
    }
  }, [copySuccess]);

  const getColor = (): string => {
    if (percentage >= 100) return 'text-red-500';
    if (percentage >= 90) return 'text-orange-500';
    if (percentage >= 75) return 'text-yellow-500';
    return platformLimitsConfig[platform].color;
  };

  const getPlatformName = (p: Platform): string => {
    return t(`platforms.${p}`);
  };

  const splitIntoThread = () => {
    if (!text.trim() || platform !== 'x') return;

    const sentences = text.match(/[^.!?]+[.!?]+/g) || [text];
    const tweets: string[] = [];
    let currentTweet = '';

    for (const sentence of sentences) {
      const trimmedSentence = sentence.trim();
      
      if ((currentTweet + ' ' + trimmedSentence).length <= 270) {
        currentTweet = currentTweet ? currentTweet + ' ' + trimmedSentence : trimmedSentence;
      } else {
        if (currentTweet) tweets.push(currentTweet);
        currentTweet = trimmedSentence;
      }
    }

    if (currentTweet) tweets.push(currentTweet);

    const numberedTweets = tweets.map((tweet, index) => 
      `${index + 1}/${tweets.length}\n\n${tweet}`
    );

    setThread(numberedTweets);
    setShowThread(true);

    // Track thread splitting usage
    trackToolUsage('character-counter', {
      action: 'split_thread',
      platform,
      thread_count: numberedTweets.length,
      original_length: text.length,
    });
  };

  const copyToClipboard = async (textToCopy: string) => {
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopySuccess(true);
      trackResultCopy('character-counter');
    } catch (err) {
      console.error('Failed to copy:', err);
    }
  };

  const copyThread = async () => {
    const threadText = thread.join('\n\n---\n\n');
    await copyToClipboard(threadText);
  };

  return (
    <section className="py-16 bg-palette-dark-lighter">
      <div className="container mx-auto px-4">
        <div className="max-w-4xl mx-auto">
          <div className="bg-palette-dark border border-palette-cream/10 rounded-2xl p-8 md:p-12">
            {/* Platform Selection */}
            <div className="mb-6">
              <label className="block text-sm font-semibold text-palette-cream mb-3">
                {t('selectPlatform')}
              </label>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {(Object.keys(platformLimitsConfig) as Platform[]).map((p) => (
                  <button
                    key={p}
                    onClick={() => {
                      setPlatform(p);
                      setShowThread(false);
                    }}
                    className={`px-4 py-3 rounded-lg font-medium transition-all ${
                      platform === p
                        ? 'bg-palette-orange text-white'
                        : 'bg-palette-dark-lighter text-palette-cream/70 border border-palette-cream/10 hover:border-palette-orange/30'
                    }`}
                  >
                    {getPlatformName(p)}
                  </button>
                ))}
              </div>
            </div>

            {/* Text Input */}
            <div className="mb-6">
              <label className="block text-sm font-semibold text-palette-cream mb-2">
                {t('enterText')}
              </label>
              <textarea
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  setShowThread(false);
                }}
                placeholder={t('placeholder', { platform: getPlatformName(platform) })}
                className="w-full h-48 px-4 py-3 bg-palette-dark-lighter border border-palette-cream/20 rounded-lg text-palette-cream placeholder:text-palette-cream/40 focus:outline-none focus:border-palette-orange transition-colors resize-none"
              />
            </div>

            {/* Character Count Display */}
            <div className="bg-palette-dark-lighter border border-palette-cream/10 rounded-xl p-6 mb-6">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <p className="text-sm text-palette-cream/60 mb-1">{t('characterCount')}</p>
                  <p className={`text-3xl font-bold ${getColor()}`}>
                    {charCount.toLocaleString()}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-sm text-palette-cream/60 mb-1">{t('remaining')}</p>
                  <p className={`text-3xl font-bold ${getColor()}`}>
                    {remaining >= 0 ? remaining.toLocaleString() : `+${Math.abs(remaining).toLocaleString()}`}
                  </p>
                </div>
              </div>

              {/* Progress Bar */}
              <div className="w-full bg-[#1a1a1a] rounded-full h-3 overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${
                    percentage >= 100
                      ? 'bg-red-500'
                      : percentage >= 90
                      ? 'bg-orange-500'
                      : percentage >= 75
                      ? 'bg-yellow-500'
                      : 'bg-palette-orange'
                  }`}
                  style={{ width: `${Math.min(percentage, 100)}%` }}
                />
              </div>

              <div className="flex items-center justify-between mt-2 text-xs text-palette-cream/60">
                <span>0</span>
                <span>{percentage.toFixed(1)}%</span>
                <span>{limit.toLocaleString()}</span>
              </div>
            </div>

            {/* Actions */}
            <div className="flex flex-col sm:flex-row gap-3">
              <Button
                onClick={() => copyToClipboard(text)}
                disabled={!text}
                variant="outline"
                className="flex-1 border-palette-cream/20 text-palette-cream hover:bg-palette-cream/10"
              >
                <Copy className="w-4 h-4 mr-2" />
                {copySuccess ? t('copied') : t('copyText')}
              </Button>

              {platform === 'x' && text.length > limit && (
                <Button
                  onClick={splitIntoThread}
                  className="flex-1 bg-palette-orange hover:bg-palette-orange/90 text-white"
                >
                  <Scissors className="w-4 h-4 mr-2" />
                  {t('splitIntoThread')}
                </Button>
              )}
            </div>

            {/* Thread Display */}
            {showThread && thread.length > 0 && (
              <div className="mt-8 bg-palette-dark-lighter border border-palette-orange/30 rounded-xl p-6 animate-in fade-in duration-500">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-lg font-bold text-palette-cream">
                    {t('threadPreview', { count: thread.length.toString() })}
                  </h3>
                  <Button
                    onClick={copyThread}
                    size="sm"
                    variant="outline"
                    className="border-palette-cream/20 text-palette-cream hover:bg-palette-cream/10"
                  >
                    <Copy className="w-4 h-4 mr-2" />
                    {t('copyAll')}
                  </Button>
                </div>

                <div className="space-y-4 max-h-96 overflow-y-auto">
                  {thread.map((tweet, index) => (
                    <div
                      key={index}
                      className="bg-[#1a1a1a] border border-palette-cream/10 rounded-lg p-4"
                    >
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-semibold text-palette-orange">
                          {t('tweet', { number: (index + 1).toString() })}
                        </span>
                        <button
                          onClick={() => copyToClipboard(tweet)}
                          className="text-xs text-palette-cream/60 hover:text-palette-orange transition-colors"
                        >
                          {t('copy')}
                        </button>
                      </div>
                      <p className="text-sm text-palette-cream/80 whitespace-pre-wrap">
                        {tweet}
                      </p>
                      <p className="text-xs text-palette-cream/50 mt-2">
                        {tweet.length} {t('characters')}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Tips */}
            <div className="mt-6 p-4 bg-palette-dark-lighter/50 border border-palette-orange/10 rounded-lg">
              <p className="text-xs text-palette-cream/60">
                <strong className="text-palette-cream">💡</strong> {t('tipText')}
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
