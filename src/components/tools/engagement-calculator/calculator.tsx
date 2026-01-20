'use client';

import React, { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Calculator } from 'lucide-react';
import { trackToolView, trackToolUsage } from '@/lib/tool-analytics';

type Platform = 'instagram' | 'tiktok' | 'linkedin' | 'x';
type CalculationMethod = 'followers' | 'reach' | 'impressions';

interface BenchmarkData {
  poor: number;
  average: number;
  good: number;
  excellent: number;
}

const platformBenchmarks: Record<Platform, BenchmarkData> = {
  instagram: { poor: 1, average: 2, good: 4, excellent: 6 },
  tiktok: { poor: 4, average: 7, good: 12, excellent: 15 },
  linkedin: { poor: 2, average: 3.5, good: 6.5, excellent: 8 },
  x: { poor: 0.5, average: 0.75, good: 1.5, excellent: 2 },
};

const platformNames: Record<Platform, string> = {
  instagram: 'Instagram',
  tiktok: 'TikTok',
  linkedin: 'LinkedIn',
  x: 'X (Twitter)',
};

export default function EngagementCalculator() {
  const [platform, setPlatform] = useState<Platform>('instagram');
  const [method, setMethod] = useState<CalculationMethod>('followers');
  const [engagements, setEngagements] = useState<string>('');
  const [denominator, setDenominator] = useState<string>('');
  const [result, setResult] = useState<number | null>(null);

  // Track tool view on mount
  useEffect(() => {
    trackToolView('engagement-calculator');
  }, []);

  const calculateRate = () => {
    const eng = parseFloat(engagements);
    const denom = parseFloat(denominator);
    
    if (isNaN(eng) || isNaN(denom) || denom === 0) {
      return;
    }

    const rate = (eng / denom) * 100;
    setResult(rate);

    // Track tool usage
    trackToolUsage('engagement-calculator', {
      platform,
      method,
      engagement_rate: rate,
    });
  };

  const getRating = (rate: number): { label: string; color: string } => {
    const benchmarks = platformBenchmarks[platform];
    if (rate >= benchmarks.excellent) return { label: 'Excellent', color: 'text-green-500' };
    if (rate >= benchmarks.good) return { label: 'Good', color: 'text-blue-500' };
    if (rate >= benchmarks.average) return { label: 'Average', color: 'text-yellow-500' };
    return { label: 'Needs Improvement', color: 'text-orange-500' };
  };

  const getMethodLabel = (): string => {
    if (method === 'followers') return 'Total Followers';
    if (method === 'reach') return 'Post Reach';
    return 'Post Impressions';
  };

  const getMethodDescription = (): string => {
    if (method === 'followers') return 'Total number of followers on your account';
    if (method === 'reach') return 'Number of unique accounts that saw your post';
    return 'Total number of times your post was displayed';
  };

  const resetCalculator = () => {
    setEngagements('');
    setDenominator('');
    setResult(null);
  };

  return (
    <section className="py-16 bg-[#2a2a2a]">
      <div className="container mx-auto px-4">
        <div className="max-w-4xl mx-auto">
          <div className="bg-[#222222] border border-palette-cream/10 rounded-2xl p-8 md:p-12">
            {/* Platform Selection */}
            <div className="mb-8">
              <label className="block text-sm font-semibold text-palette-cream mb-3">
                Select Platform
              </label>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {(Object.keys(platformNames) as Platform[]).map((p) => (
                  <button
                    key={p}
                    onClick={() => {
                      setPlatform(p);
                      setResult(null);
                    }}
                    className={`px-4 py-3 rounded-lg font-medium transition-all ${
                      platform === p
                        ? 'bg-[#ff6d1f] text-white'
                        : 'bg-[#2a2a2a] text-palette-cream/70 border border-palette-cream/10 hover:border-[#ff6d1f]/30'
                    }`}
                  >
                    {platformNames[p]}
                  </button>
                ))}
              </div>
            </div>

            {/* Calculation Method */}
            <div className="mb-8">
              <label className="block text-sm font-semibold text-palette-cream mb-3">
                Calculation Method
              </label>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {(['followers', 'reach', 'impressions'] as CalculationMethod[]).map((m) => (
                  <button
                    key={m}
                    onClick={() => {
                      setMethod(m);
                      setResult(null);
                    }}
                    className={`px-4 py-3 rounded-lg font-medium transition-all text-left ${
                      method === m
                        ? 'bg-[#ff6d1f] text-white'
                        : 'bg-[#2a2a2a] text-palette-cream/70 border border-palette-cream/10 hover:border-[#ff6d1f]/30'
                    }`}
                  >
                    By {m.charAt(0).toUpperCase() + m.slice(1)}
                  </button>
                ))}
              </div>
            </div>

            {/* Input Fields */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
              <div>
                <label className="block text-sm font-semibold text-palette-cream mb-2">
                  Total Engagements
                </label>
                <p className="text-xs text-palette-cream/60 mb-2">
                  Likes + Comments + Shares + Saves
                </p>
                <input
                  type="number"
                  value={engagements}
                  onChange={(e) => setEngagements(e.target.value)}
                  placeholder="e.g., 1250"
                  className="w-full px-4 py-3 bg-[#2a2a2a] border border-palette-cream/20 rounded-lg text-palette-cream placeholder:text-palette-cream/40 focus:outline-none focus:border-[#ff6d1f] transition-colors"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-palette-cream mb-2">
                  {getMethodLabel()}
                </label>
                <p className="text-xs text-palette-cream/60 mb-2">
                  {getMethodDescription()}
                </p>
                <input
                  type="number"
                  value={denominator}
                  onChange={(e) => setDenominator(e.target.value)}
                  placeholder="e.g., 50000"
                  className="w-full px-4 py-3 bg-[#2a2a2a] border border-palette-cream/20 rounded-lg text-palette-cream placeholder:text-palette-cream/40 focus:outline-none focus:border-[#ff6d1f] transition-colors"
                />
              </div>
            </div>

            {/* Calculate Button */}
            <div className="flex gap-3 mb-8">
              <Button
                onClick={calculateRate}
                disabled={!engagements || !denominator}
                className="flex-1 bg-[#ff6d1f] hover:bg-[#ff6d1f]/90 text-white font-semibold py-6 text-base"
              >
                <Calculator className="w-5 h-5 mr-2" />
                Calculate Engagement Rate
              </Button>
              {result !== null && (
                <Button
                  onClick={resetCalculator}
                  variant="outline"
                  className="px-6 border-palette-cream/20 text-palette-cream hover:bg-palette-cream/10"
                >
                  Reset
                </Button>
              )}
            </div>

            {/* Results */}
            {result !== null && (
              <div className="bg-[#2a2a2a] border border-[#ff6d1f]/30 rounded-xl p-8 animate-in fade-in duration-500">
                <div className="text-center mb-6">
                  <p className="text-sm text-palette-cream/60 mb-2">Your Engagement Rate</p>
                  <p className="text-5xl md:text-6xl font-bold text-[#ff6d1f] mb-2">
                    {result.toFixed(2)}%
                  </p>
                  <p className={`text-lg font-semibold ${getRating(result).color}`}>
                    {getRating(result).label}
                  </p>
                </div>

                <div className="border-t border-palette-cream/10 pt-6">
                  <p className="text-sm font-semibold text-palette-cream mb-4">
                    {platformNames[platform]} Benchmarks
                  </p>
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-palette-cream/70">Needs Improvement</span>
                      <span className="text-sm text-orange-500">
                        {'<'} {platformBenchmarks[platform].average}%
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-palette-cream/70">Average</span>
                      <span className="text-sm text-yellow-500">
                        {platformBenchmarks[platform].average}% - {platformBenchmarks[platform].good}%
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-palette-cream/70">Good</span>
                      <span className="text-sm text-blue-500">
                        {platformBenchmarks[platform].good}% - {platformBenchmarks[platform].excellent}%
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-sm text-palette-cream/70">Excellent</span>
                      <span className="text-sm text-green-500">
                        {'>'} {platformBenchmarks[platform].excellent}%
                      </span>
                    </div>
                  </div>
                </div>

                <div className="border-t border-palette-cream/10 mt-6 pt-6">
                  <p className="text-sm text-palette-cream/80">
                    {result >= platformBenchmarks[platform].good ? (
                      <>
                        Great job! Your engagement rate is {getRating(result).label.toLowerCase()} for {platformNames[platform]}.
                        Keep up the consistent posting and audience interaction.
                      </>
                    ) : (
                      <>
                        Your engagement rate could be improved. Focus on posting high-quality content,
                        engaging with your audience, and posting at optimal times.
                      </>
                    )}
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
