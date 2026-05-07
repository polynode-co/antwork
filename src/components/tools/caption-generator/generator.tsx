'use client';

import React, { useState, useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/routing';
import { Button } from '@/components/ui/button';
import { RaisedButton } from '@/components/ui/raised-button';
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
                {(['instagram', 'tiktok', 'facebook', 'linkedin'] as Platform[]).map((p) => (
                  <button
                    key={p}
                    onClick={() => setPlatform(p)}
                    className={`px-4 py-3 rounded-lg font-medium transition-all ${
                      platform === p
                        ? 'bg-[#FF6D1F] text-[#FDFCF9]'
                        : 'bg-[#FAF7F1] text-[#777777] border border-[#E5E2DC] hover:border-[#E5E2DC]'
                    }`}
                  >
                    {t(`platforms.${p}`)}
                  </button>
                ))}
              </div>
            </div>

            {/* Topic Input */}
            <div className="mb-6">
              <label className="block text-sm font-semibold text-[#1A1A1A] mb-2">
                {t('whatsYourPostAbout')}
              </label>
              <textarea
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder={t('placeholder')}
                className="w-full h-32 px-4 py-3 bg-[#FAF7F1] border border-[#E5E2DC] rounded-lg text-[#1A1A1A] placeholder:text-[#1A1A1A]/40 focus:outline-none focus:border-[#FF6D1F] transition-colors resize-none"
              />
            </div>

            {/* Tone Selection */}
            <div className="mb-6">
              <label className="block text-sm font-semibold text-[#1A1A1A] mb-3">
                {t('chooseTone')}
              </label>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {(['professional', 'casual', 'funny', 'inspirational'] as Tone[]).map((toneOption) => (
                  <button
                    key={toneOption}
                    onClick={() => setTone(toneOption)}
                    className={`px-4 py-3 rounded-lg font-medium transition-all ${
                      tone === toneOption
                        ? 'bg-[#FF6D1F] text-[#FDFCF9]'
                        : 'bg-[#FAF7F1] text-[#777777] border border-[#E5E2DC] hover:border-[#E5E2DC]'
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
                  className="w-5 h-5 rounded border-[#E5E2DC] bg-[#FAF7F1] checked:bg-[#FF6D1F] checked:border-[#FF6D1F]"
                />
                <span className="text-sm text-[#1A1A1A]">{t('includeHashtags')}</span>
              </label>

              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeEmojis}
                  onChange={(e) => setIncludeEmojis(e.target.checked)}
                  className="w-5 h-5 rounded border-[#E5E2DC] bg-[#FAF7F1] checked:bg-[#FF6D1F] checked:border-[#FF6D1F]"
                />
                <span className="text-sm text-[#1A1A1A]">{t('includeEmojis')}</span>
              </label>
            </div>

            {/* Auth Gate or Generate Button */}
            {!user && !authLoading ? (
              <div className="mb-6">
                <RaisedButton
                  variant="primary"
                  onClick={handleSignInClick}
                  className="w-full justify-center py-4 text-base font-semibold"
                >
                  <Lock className="w-5 h-5 mr-2" />
                  {t('signInToGenerate')}
                </RaisedButton>
                <p className="text-sm text-[#555555] text-center mt-3">
                  {t('freeAccountInfo')}
                </p>
              </div>
            ) : (
              <>
                {/* Generate Button */}
                <RaisedButton
                  variant="primary"
                  onClick={generateCaption}
                  disabled={loading || !topic.trim() || authLoading}
                  className="w-full justify-center py-4 text-base font-semibold mb-6"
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
                </RaisedButton>

                {/* Rate Limit Info */}
                {remaining !== null && (
                  <div className="mb-6 p-3 bg-[#FAF7F1] border border-[#FF6D1F]/20 rounded-lg text-center">
                    <p className="text-sm text-[#555555]">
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
              <div className="bg-[#FAF7F1] border border-[#FF6D1F]/30 rounded-xl p-6 animate-in fade-in duration-500">
                <div className="flex items-center justify-between mb-4">
                  <h3 className="text-lg font-bold text-[#1A1A1A]">{t('generatedCaption')}</h3>
                  <div className="flex gap-2">
                    <Button
                      onClick={copyCaption}
                      size="sm"
                      variant={copied ? 'default' : 'outline'}
                      className={
                        copied
                          ? 'bg-green-500 text-[#1A1A1A]'
                          : 'border-[#E5E2DC] text-[#1A1A1A] hover:bg-[#F0EBE0]'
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
                      className="border-[#E5E2DC] text-[#1A1A1A] hover:bg-[#F0EBE0]"
                    >
                      <RefreshCw className="w-4 h-4 mr-2" />
                      {t('generating')}
                    </Button>
                  </div>
                </div>

                <div className="bg-[#F0EBE0] border border-[#E5E2DC] rounded-lg p-4">
                  <p className="text-[#1A1A1A] whitespace-pre-wrap">{caption}</p>
                </div>

                <div className="mt-4 text-xs text-[#555555]">
                  <strong>💡 {t('tipIntro')}</strong> {t('tipText')}
                </div>
              </div>
            )}
          </div>

          {/* Tips */}
          <div className="mt-8 p-6 bg-[#FDFCF9] border border-[#FF6D1F]/20 rounded-xl">
            <h3 className="text-lg font-bold text-[#1A1A1A] mb-3">
              🎯 {t('quickTips')}
            </h3>
            <ul className="space-y-2 text-sm text-[#555555]">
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
