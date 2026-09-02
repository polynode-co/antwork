'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useTranslations } from 'next-intl';
import { Globe } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { trackToolView, trackToolUsage } from '@/lib/tool-analytics';
import {
  PLATFORM_DATA,
  PLATFORM_ORDER,
  PLATFORM_SLUG,
  REFERENCE_TZ,
  formatHour,
  peakDayIndex,
  peakWindow,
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

/**
 * The hub's answer to "when should I post", across every platform at once.
 *
 * Deliberately NOT the single-platform tool. The hub used to render `BestTimes`
 * with the selector unlocked, which made it a sixth copy of content that also
 * lives on each platform page — five near-duplicate URLs competing with their
 * own parent for the same query. This is the one thing the children cannot be:
 * a side-by-side read, in the reader's own timezone, that sends them onward.
 */
export default function PlatformComparison({ locale }: { locale: string }) {
  const t = useTranslations('tools.bestTimeToPost.comparison');
  const tc = useTranslations('tools.bestTimeToPost.component');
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

  const shiftMinutes = useMemo(() => shiftFromReference(timezone), [timezone]);
  const weekdays = tc.raw('weekdays') as string[];

  const rows = useMemo(
    () =>
      PLATFORM_ORDER.map((p: Platform) => {
        const [start, end] = peakWindow(p, shiftMinutes);
        return {
          platform: p,
          accent: PLATFORM_DATA[p].accent,
          day: weekdays[peakDayIndex(p, shiftMinutes)],
          window: `${formatHour(start, locale)} – ${formatHour(end, locale)}`,
        };
      }),
    [shiftMinutes, weekdays, locale],
  );

  return (
    <section className="py-16 bg-[#FAF7F1]">
      <div className="container mx-auto px-4">
        <div className="max-w-4xl mx-auto">
          <div className="bg-[#FDFCF9] border border-[#E5E2DC] rounded-2xl p-6 md:p-10">
            <h2 className="text-2xl font-bold text-[#1A1A1A] mb-2">{t('title')}</h2>
            <p className="text-[#555555] mb-6">{t('intro')}</p>

            {/* Timezone selector */}
            <div className="mb-8">
              <label className="text-sm font-semibold text-[#1A1A1A] mb-2 flex items-center gap-2">
                <Globe className="w-4 h-4 text-[#FF6D1F]" />
                {tc('yourTimezone')}
              </label>
              <select
                value={TIMEZONES.includes(timezone) ? timezone : 'custom'}
                onChange={(e) => {
                  const next = e.target.value === 'custom' ? timezone : e.target.value;
                  setTimezone(next);
                  trackToolUsage('best-time-to-post', { surface: 'comparison', timezone: next });
                }}
                className="w-full px-4 py-3 bg-[#FAF7F1] border border-[#E5E2DC] rounded-lg text-[#1A1A1A] focus:outline-none focus:border-[#FF6D1F] transition-colors"
              >
                {!TIMEZONES.includes(timezone) && (
                  <option value="custom">{timezone.replace(/_/g, ' ')} ({tc('detected')})</option>
                )}
                {TIMEZONES.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz.replace(/_/g, ' ')}
                  </option>
                ))}
              </select>
            </div>

            {/* Wide content scrolls inside its own container rather than the page. */}
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[34rem]">
                <thead>
                  <tr className="border-b border-[#E5E2DC]">
                    <th className="py-3 pr-4 text-xs uppercase tracking-wide text-[#777777] font-semibold">
                      {t('columns.platform')}
                    </th>
                    <th className="py-3 pr-4 text-xs uppercase tracking-wide text-[#777777] font-semibold">
                      {t('columns.bestDay')}
                    </th>
                    <th className="py-3 pr-4 text-xs uppercase tracking-wide text-[#777777] font-semibold">
                      {t('columns.peakWindow')}
                    </th>
                    <th className="py-3 text-xs uppercase tracking-wide text-[#777777] font-semibold">
                      <span className="sr-only">{t('columns.details')}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.platform} className="border-b border-[#F0EBE0] last:border-0">
                      <td className="py-4 pr-4">
                        <span className="inline-flex items-center gap-2 font-semibold text-[#1A1A1A]">
                          <span
                            aria-hidden
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: row.accent }}
                          />
                          {tc(`platforms.${row.platform}`)}
                        </span>
                      </td>
                      <td className="py-4 pr-4 text-[#555555]">{row.day}</td>
                      <td className="py-4 pr-4 font-medium text-[#1A1A1A] whitespace-nowrap">
                        {row.window}
                      </td>
                      <td className="py-4 text-right">
                        <Link
                          href={`/tools/best-time-to-post/${PLATFORM_SLUG[row.platform]}`}
                          className="text-sm font-semibold text-[#FF6D1F] hover:underline whitespace-nowrap"
                        >
                          {t('columns.details')} <span aria-hidden>→</span>
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <p className="text-xs text-[#777777] mt-5">{t('note')}</p>
          </div>
        </div>
      </div>
    </section>
  );
}
