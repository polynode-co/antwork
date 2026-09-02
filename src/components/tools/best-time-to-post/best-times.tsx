'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useTranslations } from 'next-intl';
import { Clock, Globe, TrendingUp } from 'lucide-react';
import { trackToolView, trackToolUsage } from '@/lib/tool-analytics';
import {
  PLATFORM_DATA,
  PLATFORM_ORDER,
  REFERENCE_TZ,
  formatHour,
  shiftFromReference,
  type Platform,
} from './platform-data';

const TIMEZONES = [
  'America/Los_Angeles',
  'America/Denver',
  'America/Chicago',
  'America/New_York',
  'America/Mexico_City',
  'America/Sao_Paulo',
  'Europe/London',
  'Europe/Madrid',
  'Europe/Berlin',
  'Africa/Lagos',
  'Asia/Dubai',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Australia/Sydney',
];

export default function BestTimes({
  locale,
  lockedPlatform,
}: {
  locale: string;
  lockedPlatform?: Platform;
}) {
  const t = useTranslations('tools.bestTimeToPost.component');
  const [platform, setPlatform] = useState<Platform>(lockedPlatform ?? 'instagram');
  const [timezone, setTimezone] = useState<string>(REFERENCE_TZ);

  useEffect(() => {
    trackToolView('best-time-to-post');
    try {
      const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (detected) setTimezone(detected);
    } catch {
      // error-reporting: log-only — timezone detection is a convenience; the
      // default set above is a working answer.
    }
  }, []);

  // Minutes to shift reference-time data into the user's timezone.
  const shiftMinutes = useMemo(() => shiftFromReference(timezone), [timezone]);

  const data = PLATFORM_DATA[platform];

  const fmtHour = (totalMinutes: number): string => formatHour(totalMinutes, locale);

  const weekdays = t.raw('weekdays') as string[];

  // Local-time hourly strip (rotate the reference curve by whole hours).
  const localHourly = useMemo(() => {
    const shiftH = Math.round(shiftMinutes / 60);
    return Array.from({ length: 24 }, (_, localH) => {
      const refH = ((localH - shiftH) % 24 + 24) % 24;
      return data.hourly[refH];
    });
  }, [data, shiftMinutes]);

  // Top 3 posting windows: strongest hours paired with the strongest days, converted to local time.
  const topWindows = useMemo(() => {
    const topHourIdx = data.hourly
      .map((score, h) => ({ h, score }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);
    const topDayIdx = data.daily
      .map((score, d) => ({ d, score }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);
    return topHourIdx.map((hit, i) => {
      const dayIdx = topDayIdx[i % topDayIdx.length].d;
      const localMinutes = hit.h * 60 + shiftMinutes;
      const wrapDays = Math.floor(localMinutes / 1440); // shift may roll into prev/next day
      const localDay = ((dayIdx + wrapDays) % 7 + 7) % 7;
      return { day: weekdays[localDay], time: fmtHour(localMinutes), score: hit.score };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, shiftMinutes, weekdays, locale]);

  const handlePlatform = (p: Platform) => {
    setPlatform(p);
    trackToolUsage('best-time-to-post', { platform: p, timezone });
  };

  const maxDaily = Math.max(...data.daily);

  const heat = (score: number): string => {
    if (score >= 80) return 'bg-[#FF6D1F]';
    if (score >= 60) return 'bg-[#FF6D1F]/70';
    if (score >= 40) return 'bg-[#FF6D1F]/45';
    if (score >= 20) return 'bg-[#FF6D1F]/25';
    return 'bg-[#FF6D1F]/10';
  };

  return (
    <section className="py-16 bg-[#FAF7F1]">
      <div className="container mx-auto px-4">
        <div className="max-w-4xl mx-auto">
          <div className="bg-[#FDFCF9] border border-[#E5E2DC] rounded-2xl p-8 md:p-12">
            {/* Platform selector (hidden on single-platform pages) */}
            {!lockedPlatform && (
              <div className="mb-6">
                <label className="block text-sm font-semibold text-[#1A1A1A] mb-3">
                  {t('selectPlatform')}
                </label>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  {PLATFORM_ORDER.map((p) => (
                    <button
                      key={p}
                      onClick={() => handlePlatform(p)}
                      className={`px-4 py-3 rounded-lg font-medium transition-all ${
                        platform === p
                          ? 'bg-[#FF6D1F] text-[#FDFCF9]'
                          : 'bg-[#FAF7F1] text-[#777777] border border-[#E5E2DC] hover:border-[#FF6D1F]'
                      }`}
                    >
                      {t(`platforms.${p}`)}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Timezone selector */}
            <div className="mb-8">
              <label className="block text-sm font-semibold text-[#1A1A1A] mb-2 flex items-center gap-2">
                <Globe className="w-4 h-4 text-[#FF6D1F]" />
                {t('yourTimezone')}
              </label>
              <select
                value={TIMEZONES.includes(timezone) ? timezone : 'custom'}
                onChange={(e) => setTimezone(e.target.value === 'custom' ? timezone : e.target.value)}
                className="w-full px-4 py-3 bg-[#FAF7F1] border border-[#E5E2DC] rounded-lg text-[#1A1A1A] focus:outline-none focus:border-[#FF6D1F] transition-colors"
              >
                {!TIMEZONES.includes(timezone) && (
                  <option value="custom">{timezone.replace(/_/g, ' ')} ({t('detected')})</option>
                )}
                {TIMEZONES.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz.replace(/_/g, ' ')}
                  </option>
                ))}
              </select>
            </div>

            {/* Top windows */}
            <div className="mb-8">
              <p className="text-sm font-semibold text-[#1A1A1A] mb-3 flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-[#FF6D1F]" />
                {t('topWindows')}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {topWindows.map((w, i) => (
                  <div
                    key={i}
                    className="bg-[#FAF7F1] border border-[#E5E2DC] rounded-xl p-5 text-center"
                  >
                    <p className="text-xs uppercase tracking-wide text-[#777777] mb-1">{w.day}</p>
                    <p className="text-2xl font-bold text-[#1A1A1A]">{w.time}</p>
                    <div className="mt-2 w-full bg-[#F0EBE0] rounded-full h-1.5 overflow-hidden">
                      <div className="h-full bg-[#FF6D1F]" style={{ width: `${w.score}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Best days */}
            <div className="mb-8">
              <p className="text-sm font-semibold text-[#1A1A1A] mb-3">{t('bestDays')}</p>
              <div className="space-y-2">
                {weekdays.map((day, idx) => (
                  <div key={idx} className="flex items-center gap-3">
                    <span className="w-10 text-xs text-[#777777] shrink-0">{day.slice(0, 3)}</span>
                    <div className="flex-1 bg-[#F0EBE0] rounded h-6 overflow-hidden">
                      <div
                        className={`h-full ${heat(data.daily[idx])} transition-all`}
                        style={{ width: `${(data.daily[idx] / maxDaily) * 100}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Hourly heatmap (local time) */}
            <div>
              <p className="text-sm font-semibold text-[#1A1A1A] mb-3 flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#FF6D1F]" />
                {t('hourlyHeatmap')}
              </p>
              <div className="grid grid-cols-12 gap-1">
                {localHourly.map((score, h) => (
                  <div key={h} className="flex flex-col items-center gap-1">
                    <div
                      className={`w-full aspect-square rounded-sm ${heat(score)}`}
                      title={`${fmtHour(h * 60)} — ${score}`}
                    />
                    {h % 3 === 0 && (
                      <span className="text-[9px] text-[#777777]">{locale === 'es' ? h : (h % 12 === 0 ? 12 : h % 12)}</span>
                    )}
                  </div>
                ))}
              </div>
              <p className="text-xs text-[#777777] mt-3">{t('heatmapNote')}</p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
