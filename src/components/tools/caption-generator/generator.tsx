'use client';

import React, { useState, useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/routing';
import { Button } from '@/components/ui/button';
import { Wand2, Copy, RefreshCw, Check, Lock } from 'lucide-react';
import { trackToolView, trackGeneration, trackResultCopy, trackToolSignupInitiated } from '@/lib/tool-analytics';
import { useAuth } from '@/components/auth/auth-context';

type Tone = 'professional' | 'casual' | 'funny' | 'inspirational';
type Platform = 'instagram' | 'tiktok' | 'facebook' | 'linkedin';

export default function CaptionGenerator() {
  const t = useTranslations('tools.captionGenerator.component');
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  const [topic, setTopic] = useState<string>('');
  const [tone, setTone] = useState<Tone>('casual');
  const [platform, setPlatform] = useState<Platform>('instagram');
  const [includeHashtags, setIncludeHashtags] = useState(true);
  const [includeEmojis, setIncludeEmojis] = useState(true);
  const [caption, setCaption] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>('');
  const [remaining, setRemaining] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);

  // Track tool view on mount
  useEffect(() => {
    trackToolView('caption-generator');
  }, []);

  const handleSignInClick = () => {
    trackToolSignupInitiated('caption-generator', 'generator_form');
    router.push('/login?redirect=/tools/caption-generator');
  };

  const generateCaption = async () => {
    // Check authentication first
    if (!user) {
      setError('Please sign in to generate captions');
      return;
    }

    if (!topic.trim()) {
      setError('Please enter a topic or description');
      return;
    }

    setLoading(true);
    setError('');

    // Track generation request
    trackGeneration('caption-generator', 'requested', {
      platform,
      tone,
      include_hashtags: includeHashtags,
      include_emojis: includeEmojis,
    });

    try {
      const token = user ? await user.getIdToken() : null;
      const response = await fetch('/api/tools/generate-caption', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token && { 'Authorization': `Bearer ${token}` }),
        },
        body: JSON.stringify({
          topic: topic.trim(),
          tone,
          platform,
          includeHashtags,
          includeEmojis,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        if (response.status === 429) {
          setError(data.message || 'Rate limit exceeded. Try again tomorrow or sign up for unlimited generations.');
          setRemaining(0);
          trackGeneration('caption-generator', 'rate_limited', { platform, tone });
        } else {
          setError(data.error || 'Failed to generate caption');
          trackGeneration('caption-generator', 'failed', { 
            platform, 
            tone,
            error: data.error 
          });
        }
        return;
      }

      setCaption(data.caption);
      setRemaining(data.remaining);
      setError('');
      
      // Track successful generation
      trackGeneration('caption-generator', 'completed', {
        platform,
        tone,
        caption_length: data.caption.length,
        remaining_generations: data.remaining,
      });
    } catch (err) {
      setError('Failed to generate caption. Please try again.');
      trackGeneration('caption-generator', 'failed', { 
        platform, 
        tone,
        error: 'network_error' 
      });
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const copyCaption = async () => {
    try {
      await navigator.clipboard.writeText(caption);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      trackResultCopy('caption-generator');
    } catch (err) {
      console.error('Failed to copy:', err);
    }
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
                {(['instagram', 'tiktok', 'facebook', 'linkedin'] as Platform[]).map((p) => (
                  <button
                    key={p}
                    onClick={() => setPlatform(p)}
                    className={`px-4 py-3 rounded-lg font-medium transition-all ${
                      platform === p
                        ? 'bg-palette-orange text-white'
                        : 'bg-palette-dark-lighter text-palette-cream/70 border border-palette-cream/10 hover:border-palette-orange/30'
                    }`}
                  >
                    {t(`platforms.${p}`)}
                  </button>
                ))}
              </div>
            </div>

            {/* Topic Input */}
            <div className="mb-6">
              <label className="block text-sm font-semibold text-palette-cream mb-2">
                {t('whatsYourPostAbout')}
              </label>
              <textarea
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder={t('placeholder')}
                className="w-full h-32 px-4 py-3 bg-palette-dark-lighter border border-palette-cream/20 rounded-lg text-palette-cream placeholder:text-palette-cream/40 focus:outline-none focus:border-palette-orange transition-colors resize-none"
              />
            </div>

            {/* Tone Selection */}
            <div className="mb-6">
              <label className="block text-sm font-semibold text-palette-cream mb-3">
                {t('chooseTone')}
              </label>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {(['professional', 'casual', 'funny', 'inspirational'] as Tone[]).map((toneOption) => (
                  <button
                    key={toneOption}
                    onClick={() => setTone(toneOption)}
                    className={`px-4 py-3 rounded-lg font-medium transition-all ${
                      tone === toneOption
                        ? 'bg-palette-orange text-white'
                        : 'bg-palette-dark-lighter text-palette-cream/70 border border-palette-cream/10 hover:border-palette-orange/30'
                    }`}
                  >
                    {t(`tones.${toneOption}`)}
                  </button>
                ))}
              </div>
            </div>

            {/* Options */}
            <div className="mb-8 space-y-3">
              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeHashtags}
                  onChange={(e) => setIncludeHashtags(e.target.checked)}
                  className="w-5 h-5 rounded border-palette-cream/20 bg-palette-dark-lighter checked:bg-palette-orange checked:border-palette-orange"
                />
                <span className="text-sm text-palette-cream">{t('includeHashtags')}</span>
              </label>

              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeEmojis}
                  onChange={(e) => setIncludeEmojis(e.target.checked)}
                  className="w-5 h-5 rounded border-palette-cream/20 bg-palette-dark-lighter checked:bg-palette-orange checked:border-palette-orange"
                />
                <span className="text-sm text-palette-cream">{t('includeEmojis')}</span>
              </label>
            </div>

            {/* Auth Gate or Generate Button */}
            {!user && !authLoading ? (
              <div className="mb-6">
                <Button
                  onClick={handleSignInClick}
                  className="w-full bg-palette-orange hover:bg-palette-orange/90 text-white font-semibold py-6 text-base"
                >
                  <Lock className="w-5 h-5 mr-2" />
                  {t('signInToGenerate')}
                </Button>
                <p className="text-sm text-palette-cream/60 text-center mt-3">
                  {t('freeAccountInfo')}
                </p>
              </div>
            ) : (
              <>
                {/* Generate Button */}
                <Button
                  onClick={generateCaption}
                  disabled={loading || !topic.trim() || authLoading}
                  className="w-full bg-palette-orange hover:bg-palette-orange/90 text-white font-semibold py-6 text-base mb-6"
                >
                  {loading ? (
                    <>
                      <RefreshCw className="w-5 h-5 mr-2 animate-spin" />
                      {t('generating')}
                    </>
                  ) : (
                    <>
                      <Wand2 className="w-5 h-5 mr-2" />
                      {t('generateCaption')}
                    </>
                  )}
                </Button>

                {/* Rate Limit Info */}
                {remaining !== null && (
                  <div className="mb-6 p-3 bg-palette-dark-lighter border border-palette-orange/20 rounded-lg text-center">
                    <p className="text-sm text-palette-cream/80">
                      {remaining > 0 ? (
                        t('generationsRemaining', { remaining: remaining.toString() })
                      ) : (
                        t('dailyLimitReached')
                      )}
                    </p>
                  </div>
                )}
              </>
            )}

            {/* Error Message */}
            {error && (
              <div className="mb-6 p-4 bg-red-500/10 border border-red-500/30 rounded-lg">
                <p className="text-sm text-red-400">{error}</p>
              </div>
            )}

            {/* Generated Caption */}
            {caption && (
              <div className="bg-palette-dark-lighter border border-palette-orange/30 rounded-xl p-6 animate-in fade-in duration-500">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-lg font-bold text-palette-cream">{t('generatedCaption')}</h3>
                  <div className="flex gap-2">
                    <Button
                      onClick={copyCaption}
                      size="sm"
                      variant={copied ? 'default' : 'outline'}
                      className={
                        copied
                          ? 'bg-green-500 hover:bg-green-600 text-white'
                          : 'border-palette-cream/20 text-palette-cream hover:bg-palette-cream/10'
                      }
                    >
                      {copied ? (
                        <>
                          <Check className="w-4 h-4 mr-2" />
                          {t('copied')}
                        </>
                      ) : (
                        <>
                          <Copy className="w-4 h-4 mr-2" />
                          {t('copy')}
                        </>
                      )}
                    </Button>
                    <Button
                      onClick={generateCaption}
                      size="sm"
                      variant="outline"
                      disabled={loading}
                      className="border-palette-cream/20 text-palette-cream hover:bg-palette-cream/10"
                    >
                      <RefreshCw className="w-4 h-4 mr-2" />
                      {t('generating')}
                    </Button>
                  </div>
                </div>

                <div className="bg-[#1a1a1a] border border-palette-cream/10 rounded-lg p-4">
                  <p className="text-palette-cream whitespace-pre-wrap">{caption}</p>
                </div>

                <div className="mt-4 text-xs text-palette-cream/60">
                  <strong>💡 {t('tipIntro')}</strong> {t('tipText')}
                </div>
              </div>
            )}
          </div>

          {/* Tips */}
          <div className="mt-8 p-6 bg-palette-dark border border-palette-orange/20 rounded-xl">
            <h3 className="text-lg font-bold text-palette-cream mb-3">
              🎯 {t('quickTips')}
            </h3>
            <ul className="space-y-2 text-sm text-palette-cream/80">
              {(t.raw('quickTipsList') as string[]).map((tip, idx) => (
                <li key={idx}>• {tip}</li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}
