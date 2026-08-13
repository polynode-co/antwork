'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useTranslations } from 'next-intl';
import { Clock, Globe, TrendingUp } from 'lucide-react';
import { trackToolView, trackToolUsage } from '@/lib/tool-analytics';

type Platform = 'instagram' | 'tiktok' | 'linkedin' | 'x' | 'facebook';

interface PlatformData {
  // 24 hourly engagement scores (0-100), referenced to US Eastern time (audience-local studies)
  hourly: number[];
  // 7 daily scores, index 0 = Monday … 6 = Sunday
  daily: number[];
  accent: string;
}

// Aggregated best-time engagement curves (reference timezone: America/New_York).
// Illustrative industry tables — the value to the user is the timezone conversion + scheduling hook.
const PLATFORM_DATA: Record<Platform, PlatformData> = {
  instagram: {
    hourly: [10, 8, 6, 5, 5, 8, 15, 30, 45, 60, 72, 85, 80, 70, 68, 72, 75, 82, 90, 88, 70, 50, 30, 18],
    daily: [70, 75, 88, 72, 90, 55, 50],
    accent: '#E1306C',
  },
  tiktok: {
    hourly: [30, 22, 15, 10, 10, 12, 20, 35, 55, 70, 68, 75, 88, 72, 65, 70, 78, 80, 85, 82, 75, 65, 55, 40],
    daily: [78, 90, 75, 88, 72, 60, 58],
    accent: '#000000',
  },
  linkedin: {
    hourly: [3, 2, 2, 2, 3, 8, 25, 55, 82, 88, 80, 72, 85, 70, 62, 55, 40, 28, 18, 12, 8, 6, 5, 4],
    daily: [80, 92, 88, 82, 60, 20, 18],
    accent: '#0A66C2',
  },
  x: {
    hourly: [15, 12, 8, 6, 6, 10, 22, 40, 62, 75, 72, 70, 82, 80, 72, 70, 68, 72, 78, 70, 58, 45, 32, 22],
    daily: [78, 82, 80, 84, 80, 55, 52],
    accent: '#1A1A1A',
  },
  facebook: {
    hourly: [12, 8, 6, 5, 5, 8, 18, 32, 48, 60, 70, 78, 85, 82, 75, 70, 68, 72, 75, 68, 55, 42, 28, 18],
    daily: [72, 76, 80, 78, 82, 58, 55],
    accent: '#1877F2',
  },
};

const REFERENCE_TZ = 'America/New_York';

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

// Offset (minutes) of a timezone relative to UTC at the given instant.
function tzOffsetMinutes(timeZone: string, at: Date): number {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const parts = dtf.formatToParts(at).reduce<Record<string, string>>((acc, p) => {
    acc[p.type] = p.value;
    return acc;
  }, {});
  const asUTC = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour === '24' ? '0' : parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  return Math.round((asUTC - at.getTime()) / 60000);
}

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
      // error-reporting: log-only — a recoverable step; the UI falls back to the
      // path below
      /* keep default */
    }
  }, []);

  // Minutes to shift reference-time data into the user's timezone.
  const shiftMinutes = useMemo(() => {
    const now = new Date();
    return tzOffsetMinutes(timezone, now) - tzOffsetMinutes(REFERENCE_TZ, now);
  }, [timezone]);

  const data = PLATFORM_DATA[platform];

  const fmtHour = (totalMinutes: number): string => {
    const m = ((totalMinutes % 1440) + 1440) % 1440;
    const h = Math.floor(m / 60);
    const min = m % 60;
    if (locale === 'es') {
      return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
    }
    const ampm = h < 12 ? 'AM' : 'PM';
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return min === 0 ? `${h12} ${ampm}` : `${h12}:${String(min).padStart(2, '0')} ${ampm}`;
  };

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

  const platforms = Object.keys(PLATFORM_DATA) as Platform[];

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
                <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                  {platforms.map((p) => (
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
