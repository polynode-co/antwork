'use client';

import React, { useState, useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { RaisedButton } from '@/components/ui/raised-button';
import { Copy, Scissors } from 'lucide-react';
import { trackToolView, trackToolUsage, trackResultCopy } from '@/lib/tool-analytics';
import { PLATFORM_TEXT_LIMITS } from '@/lib/platforms/common/text-validations';

type Platform = 'x' | 'instagram' | 'linkedin' | 'facebook';

interface PlatformLimit {
  limit: number;
  color: string;
}

// Limits come from the publisher's source of truth so this public tool can't
// drift from what the app will actually accept. Colours are presentation-only.
const platformLimitsConfig: Record<Platform, PlatformLimit> = {
  x: { limit: PLATFORM_TEXT_LIMITS.x, color: 'text-blue-500' },
  instagram: { limit: PLATFORM_TEXT_LIMITS.instagram, color: 'text-pink-500' },
  linkedin: { limit: PLATFORM_TEXT_LIMITS.linkedin, color: 'text-blue-600' },
  facebook: { limit: PLATFORM_TEXT_LIMITS.facebook, color: 'text-blue-700' },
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
      // A property, not part of the event name. Passing `action` used to
      // override the helper's own and mint a `tool_split_thread` event.
      tool_action: 'split_thread',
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
      // error-reporting: log-only — clipboard access is permission-gated; the
      // text is on screen to copy by hand.
      console.error('Failed to copy:', err);
    }
  };

  const copyThread = async () => {
    const threadText = thread.join('\n\n---\n\n');
    await copyToClipboard(threadText);
  };

  return (
    <section className="py-16 bg-[#FAF7F1]">
      <div className="container mx-auto px-4">
        <div className="max-w-4xl mx-auto">
          <div className="bg-[#FDFCF9] border border-[#E5E2DC] rounded-2xl p-8 md:p-12">
            {/* Platform Selection */}
            <div className="mb-6">
              <label className="block text-sm font-semibold text-[#1A1A1A] mb-3">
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
                        ? 'bg-[#FF6D1F] text-[#FDFCF9]'
                        : 'bg-[#FAF7F1] text-[#777777] border border-[#E5E2DC] hover:border-[#E5E2DC]'
                    }`}
                  >
                    {getPlatformName(p)}
                  </button>
                ))}
              </div>
            </div>

            {/* Text Input */}
            <div className="mb-6">
              <label className="block text-sm font-semibold text-[#1A1A1A] mb-2">
                {t('enterText')}
              </label>
              <textarea
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  setShowThread(false);
                }}
                placeholder={t('placeholder', { platform: getPlatformName(platform) })}
                className="w-full h-48 px-4 py-3 bg-[#FAF7F1] border border-[#E5E2DC] rounded-lg text-[#1A1A1A] placeholder:text-[#1A1A1A]/40 focus:outline-none focus:border-[#FF6D1F] transition-colors resize-none"
              />
            </div>

            {/* Character Count Display */}
            <div className="bg-[#FAF7F1] border border-[#E5E2DC] rounded-xl p-6 mb-6">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <p className="text-sm text-[#555555] mb-1">{t('characterCount')}</p>
                  <p className={`text-3xl font-bold ${getColor()}`}>
                    {charCount.toLocaleString()}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-sm text-[#555555] mb-1">{t('remaining')}</p>
                  <p className={`text-3xl font-bold ${getColor()}`}>
                    {remaining >= 0 ? remaining.toLocaleString() : `+${Math.abs(remaining).toLocaleString()}`}
                  </p>
                </div>
              </div>

              {/* Progress Bar */}
              <div className="w-full bg-[#F0EBE0] rounded-full h-3 overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${
                    percentage >= 100
                      ? 'bg-red-500'
                      : percentage >= 90
                      ? 'bg-orange-500'
                      : percentage >= 75
                      ? 'bg-yellow-500'
                      : 'bg-[#FF6D1F]'
                  }`}
                  style={{ width: `${Math.min(percentage, 100)}%` }}
                />
              </div>

              <div className="flex items-center justify-between mt-2 text-xs text-[#555555]">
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
                className="flex-1 border-[#E5E2DC] text-[#1A1A1A] hover:bg-[#F0EBE0]"
              >
                <Copy className="w-4 h-4 mr-2" />
                {copySuccess ? t('copied') : t('copyText')}
              </Button>

              {platform === 'x' && text.length > limit && (
                <RaisedButton
                  variant="primary"
                  onClick={splitIntoThread}
                  className="flex-1 justify-center py-2 font-semibold"
                >
                  <Scissors className="w-4 h-4 mr-2" />
                  {t('splitIntoThread')}
                </RaisedButton>
              )}
            </div>

            {/* Thread Display */}
            {showThread && thread.length > 0 && (
              <div className="mt-8 bg-[#FAF7F1] border border-[#FF6D1F]/30 rounded-xl p-6 animate-in fade-in duration-500">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-lg font-bold text-[#1A1A1A]">
                    {t('threadPreview', { count: thread.length.toString() })}
                  </h3>
                  <Button
                    onClick={copyThread}
                    size="sm"
                    variant="outline"
                    className="border-[#E5E2DC] text-[#1A1A1A] hover:bg-[#F0EBE0]"
                  >
                    <Copy className="w-4 h-4 mr-2" />
                    {t('copyAll')}
                  </Button>
                </div>

                <div className="space-y-4 max-h-96 overflow-y-auto">
                  {thread.map((tweet, index) => (
                    <div
                      key={index}
                      className="bg-[#F0EBE0] border border-[#E5E2DC] rounded-lg p-4"
                    >
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-semibold text-[#FF6D1F]">
                          {t('tweet', { number: (index + 1).toString() })}
                        </span>
                        <button
                          onClick={() => copyToClipboard(tweet)}
                          className="text-xs text-[#555555] hover:text-[#FF6D1F] transition-colors"
                        >
                          {t('copy')}
                        </button>
                      </div>
                      <p className="text-sm text-[#555555] whitespace-pre-wrap">
                        {tweet}
                      </p>
                      <p className="text-xs text-[#555555] mt-2">
                        {tweet.length} {t('characters')}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Tips */}
            <div className="mt-6 p-4 bg-[#FAF7F1]/50 border border-[#FF6D1F]/10 rounded-lg">
              <p className="text-xs text-[#555555]">
                <strong className="text-[#1A1A1A]">💡</strong> {t('tipText')}
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
