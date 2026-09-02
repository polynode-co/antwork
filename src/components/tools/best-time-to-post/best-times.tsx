'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Clock, Globe, TrendingUp } from 'lucide-react';
import { trackToolView, trackToolUsage } from '@/lib/tool-analytics';
import {
  PLATFORM_DATA,
  dailyHourCounts,
  formatHour,
  formatHourTick,
  hourlyDayCounts,
  peakHour,
  toPosterClock,
  type Platform,
} from './platform-data';

const TIMEZONES = [
  'America/Los_Angeles', 'America/Denver', 'America/Chicago', 'America/New_York',
  'America/Mexico_City', 'America/Sao_Paulo', 'Europe/London', 'Europe/Madrid',
  'Europe/Berlin', 'Africa/Lagos', 'Asia/Dubai', 'Asia/Kolkata', 'Asia/Singapore',
  'Asia/Tokyo', 'Australia/Sydney',
];

const HEAT = ['bg-[#F0EDE6]', 'bg-[#FFF1E8]', 'bg-[#FFDCC6]', 'bg-[#FFB98F]', 'bg-[#FF8F4D]', 'bg-[#FF6D1F]'];

function heat(count: number, max: number): string {
  if (count <= 0) return HEAT[0];
  const step = Math.ceil((count / Math.max(max, 1)) * (HEAT.length - 1));
  return HEAT[Math.min(step, HEAT.length - 1)];
}

/**
 * The single-platform view.
 *
 * Reads the same published windows as the hub. It no longer rotates a curve out
 * of a reference timezone — the sources publish in the audience's own local
 * time, so the hours are already right for every reader, and the timezone
 * control exists only to tell a poster in a different zone when to publish.
 */
export default function BestTimes({
  locale,
  lockedPlatform,
}: {
  locale: string;
  lockedPlatform: Platform;
}) {
  const t = useTranslations('tools.bestTimeToPost.component');
  const entry = PLATFORM_DATA[lockedPlatform];

  const [audienceTz, setAudienceTz] = useState<string | null>(null);
  const [posterTz, setPosterTz] = useState<string | null>(null);

  useEffect(() => {
    trackToolView('best-time-to-post');
    try {
      const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (detected) {
        setPosterTz(detected);
        setAudienceTz(detected);
      }
    } catch {
      // error-reporting: log-only — the published hours are the answer with or
      // without a detected zone.
    }
  }, []);

  const shifted = Boolean(audienceTz && posterTz && audienceTz !== posterTz);

  const hourly = useMemo(() => hourlyDayCounts(lockedPlatform), [lockedPlatform]);
  const daily = useMemo(() => dailyHourCounts(lockedPlatform), [lockedPlatform]);
  const hourlyMax = Math.max(...hourly);
  const dailyMax = Math.max(...daily);
  const peak = peakHour(lockedPlatform);

  const weekdays = t.raw('weekdays') as string[];

  return (
    <section className="py-16 bg-[#FAF7F1]">
      <div className="container mx-auto px-4">
        <div className="max-w-4xl mx-auto">
          <div className="bg-[#FDFCF9] border-[1.5px] border-[#1A1A1A] rounded shadow-[0px_3px_0px_0px_#525252] p-8 md:p-10">
            {/* Headline answer, straight from the source. */}
            <div className="mb-8">
              <p className="font-mono text-[9px] font-semibold tracking-[1.1px] text-[#777777] uppercase mb-1.5">
                {t('peakWindow')}
              </p>
              <p className="font-ibm-plex text-[34px] font-semibold tracking-[-0.9px] text-[#1A1A1A] leading-tight">
                {entry.headline.hours}
              </p>
              <p className="font-mono text-[12px] font-semibold text-[#FF6D1F] mt-1.5">
                {t('onDays', { days: entry.headline.days })}
              </p>
            </div>

            {/* Audience timezone. The hours above need no conversion; this only
                translates them onto the poster's clock when they differ. */}
            <div className="mb-8">
              <label
                htmlFor="bt-audience-tz"
                className="text-sm font-semibold text-[#1A1A1A] mb-2 flex items-center gap-2"
              >
                <Globe className="w-4 h-4 text-[#FF6D1F]" aria-hidden />
                {t('audienceTimezone')}
              </label>
              <select
                id="bt-audience-tz"
                value={audienceTz ?? ''}
                onChange={(e) => {
                  setAudienceTz(e.target.value);
                  trackToolUsage('best-time-to-post', {
                    platform: lockedPlatform,
                    timezone: e.target.value,
                  });
                }}
                className="w-full px-4 py-3 bg-[#FAF7F1] border border-[#E5E2DC] rounded-lg text-[#1A1A1A] focus:outline-none focus:border-[#FF6D1F] transition-colors"
              >
                {audienceTz && !TIMEZONES.includes(audienceTz) && (
                  <option value={audienceTz}>{audienceTz.replace(/_/g, ' ')}</option>
                )}
                {TIMEZONES.map((tz) => (
                  <option key={tz} value={tz}>{tz.replace(/_/g, ' ')}</option>
                ))}
              </select>
              <p className="text-xs text-[#777777] mt-2">
                {shifted && audienceTz && posterTz
                  ? t('postAt', {
                      time: formatHour(toPosterClock(peak, audienceTz, posterTz), locale),
                    })
                  : t('audienceNote')}
              </p>
            </div>

            {/* Best days */}
            <div className="mb-8">
              <p className="text-sm font-semibold text-[#1A1A1A] mb-3 flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-[#FF6D1F]" aria-hidden />
                {t('bestDays')}
              </p>
              <div className="space-y-2">
                {weekdays.map((day, idx) => (
                  <div key={idx} className="flex items-center gap-3">
                    <span className="w-10 text-xs text-[#777777] shrink-0">{day.slice(0, 3)}</span>
                    <div className="flex-1 bg-[#F0EDE6] rounded h-6 overflow-hidden">
                      <div
                        className={`h-full ${heat(daily[idx], dailyMax)}`}
                        style={{ width: `${(daily[idx] / Math.max(dailyMax, 1)) * 100}%` }}
                      />
                    </div>
                    <span className="w-24 text-right text-[11px] text-[#777777] shrink-0">
                      {daily[idx] === 0 ? t('noWindow') : t('hoursCount', { count: daily[idx] })}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Hour strip */}
            <div>
              <p className="text-sm font-semibold text-[#1A1A1A] mb-3 flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#FF6D1F]" aria-hidden />
                {t('hourlyHeatmap')}
              </p>
              <div className="flex gap-[2px]">
                {hourly.map((count, h) => (
                  <div key={h} className="flex-1 flex flex-col items-center gap-1">
                    <div
                      className={`w-full aspect-square rounded-sm ${heat(count, hourlyMax)}`}
                      title={`${formatHour(h, locale)}: ${
                        count === 0 ? t('noWindow') : t('dayCount', { count })
                      }`}
                    />
                    <span className="text-[9px] text-[#777777]">
                      {h % 3 === 0 ? formatHourTick(h, locale) : ''}
                    </span>
                  </div>
                ))}
              </div>
              <p className="text-xs text-[#777777] mt-3">{t('heatmapNote')}</p>
            </div>

            {/* Source credit */}
            <p className="text-xs text-[#777777] mt-8 pt-5 border-t border-[#E5E2DC]">
              {t('source')}{' '}
              <a
                href={entry.source.url}
                target="_blank"
                rel="noopener nofollow"
                className="font-semibold text-[#1A1A1A] underline decoration-[#D8D3C9] underline-offset-2 hover:decoration-[#FF6D1F]"
              >
                {entry.source.publisher}, &ldquo;{entry.source.title}&rdquo;
              </a>{' '}
              &mdash; {entry.source.dataset}.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
