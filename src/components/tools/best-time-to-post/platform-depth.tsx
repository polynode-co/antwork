import React from 'react';
import { getMessages, createTranslator } from '@/lib/translations';
import {
  PLATFORM_DATA,
  earliestHour,
  emptyDaysOf,
  formatDayWindows,
  formatHour,
  peakHour,
  tzOffsetMinutes,
  type Platform,
} from './platform-data';

/**
 * The worked example's two clocks. Most Spanish speakers live in Mexico and
 * the rest of Latin America, so the Spanish example puts the audience there.
 */
const EXAMPLE_ZONES: Record<string, { audience: string; poster: string }> = {
  en: { audience: 'America/New_York', poster: 'Europe/Madrid' },
  es: { audience: 'America/Mexico_City', poster: 'Europe/Madrid' },
};

/** Platforms whose own analytics report when an account's followers are online. */
const NATIVE_REPORT = new Set<Platform>(['instagram', 'tiktok', 'youtube']);

/** "Friday, Saturday and Sunday". The TS lib this repo targets has no Intl.ListFormat. */
function joinList(items: string[], locale: string): string {
  const joined = items.length < 2
    ? items.join('')
    : `${items.slice(0, -1).join(', ')} ${locale === 'es' ? 'y' : 'and'} ${items[items.length - 1]}`;
  // It opens a sentence, and Spanish day names arrive lower case.
  return joined.charAt(0).toUpperCase() + joined.slice(1);
}

function depthContext(locale: string, platform: Platform) {
  const messages = getMessages(locale);
  const t = createTranslator(messages, 'tools.bestTimeToPost.depth');
  const tc = createTranslator(messages, 'tools.bestTimeToPost.component');
  const weekdays = tc.raw('weekdays') as string[];
  // Spanish weekdays are capitalised in the shared list for headings; inside a
  // sentence they are lower case.
  const dayName = (d: number) => (locale === 'es' ? weekdays[d].toLowerCase() : weekdays[d]);
  const entry = PLATFORM_DATA[platform];
  return {
    t,
    entry,
    dayName,
    name: tc(`platforms.${platform}`),
    day: dayName(entry.bestDay),
    hours: formatDayWindows(entry.windows, entry.bestDay, locale),
    time: formatHour(peakHour(platform), locale),
    native: NATIVE_REPORT.has(platform) ? t(`native.${platform}`) : '',
  };
}

/**
 * Questions every leaf answers the same way, from the page's own data.
 *
 * Built from `PLATFORM_DATA` rather than written per platform so the answer
 * can never drift from the grid above it. The worst-time question is only
 * asked where the source names days with no window at all; YouTube and Threads
 * recommend every day, and inventing a "worst" from hour counts would claim
 * more than the study does.
 */
export function depthFaqs(locale: string, platform: Platform): { question: string; answer: string }[] {
  const { t, entry, dayName, name, day, hours, time, native } = depthContext(locale, platform);
  const empty = emptyDaysOf(entry.windows);
  const faqs: { question: string; answer: string }[] = [];

  if (empty.length > 0) {
    faqs.push({
      question: t('faq.worst.question', { platform: name }),
      answer: t('faq.worst.answer', {
        days: joinList(empty.map(dayName), locale),
        publisher: entry.source.publisher,
        hour: formatHour(earliestHour(entry.windows), locale),
      }),
    });
  }
  faqs.push({
    question: t('faq.timezone.question'),
    answer: t('faq.timezone.answer', { publisher: entry.source.publisher, time }),
  });
  faqs.push({
    question: t('faq.own.question', { platform: name }),
    answer: [t('faq.own.answer', { day, hours }), native].filter(Boolean).join(' '),
  });
  return faqs;
}

/**
 * How to test your own best time, and how the time zone logic works.
 *
 * Sits under "How it behaves" on every leaf. Nothing in it is a new number:
 * the step copy quotes the source's own peak, and the worked example is the
 * same audience-to-poster conversion the answer card runs, on fixed zones.
 */
export default function PlatformDepth({ locale, platform }: { locale: string; platform: Platform }) {
  const { t, entry, dayName, name, day, hours, time, native } = depthContext(locale, platform);
  const steps = t.raw('test.steps') as { title: string; body: string }[];

  const zones = EXAMPLE_ZONES[locale] ?? EXAMPLE_ZONES.en;
  const audienceHour = peakHour(platform);
  const now = new Date();
  const shift = (tzOffsetMinutes(zones.poster, now) - tzOffsetMinutes(zones.audience, now)) / 60;
  const posterHour = audienceHour + shift;
  // The conversion can cross midnight; say which day it lands on when it does.
  const offset = Math.floor(posterHour / 24);
  const posterDay = dayName((((entry.bestDay + offset) % 7) + 7) % 7);

  return (
    <>
      <section className="py-16 px-4 bg-[#FDFCF9]">
        <div className="container mx-auto">
          <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-2">
            {t('test.eyebrow')}
          </p>
          <h2 className="font-ibm-plex text-[26px] sm:text-[30px] font-semibold tracking-[-0.6px] text-[#1A1A1A] mb-3">
            {t('test.title', { platform: name })}
          </h2>
          <p className="text-[14.5px] leading-[23px] text-[#555555] max-w-3xl mb-7">{t('test.sub')}</p>
          <ol className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {steps.map((step, idx) => (
              <li
                key={step.title}
                className="bg-[#FAF7F1] border border-[#D8D3C9] rounded px-5 py-5 flex gap-3 lg:flex-col lg:gap-2.5"
              >
                <span className="font-mono text-[10.5px] font-semibold tracking-[0.6px] text-[#FF6D1F] pt-1 lg:pt-0">
                  {String(idx + 1).padStart(2, '0')}
                </span>
                <div className="flex-1 min-w-0">
                  <p className="font-ibm-plex text-[17px] font-semibold text-[#1A1A1A] mb-1.5">{step.title}</p>
                  <p className="text-[13.5px] leading-[21px] text-[#555555]">
                    {step.body.replace('{platform}', name).replace('{day}', day).replace('{hours}', hours)}
                  </p>
                </div>
              </li>
            ))}
          </ol>
          {native && <p className="text-[13.5px] leading-[21px] text-[#555555] mt-5 max-w-3xl">{native}</p>}
        </div>
      </section>

      <section className="py-16 px-4 bg-[#FAF7F1] border-y border-[#E5E2DC]">
        <div className="container mx-auto flex flex-col lg:flex-row gap-10 lg:gap-20">
          <div className="flex-1 min-w-0">
            <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-3">
              {t('timezone.eyebrow')}
            </p>
            <h2 className="font-ibm-plex text-[26px] sm:text-[30px] font-semibold tracking-[-0.6px] text-[#1A1A1A] mb-4">
              {t('timezone.title')}
            </h2>
            <div className="space-y-4 text-[15px] leading-[25px] text-[#555555]">
              <p>{t('timezone.p1', { publisher: entry.source.publisher, day, time })}</p>
              <p>{t('timezone.p2')}</p>
            </div>
          </div>

          <div className="w-full lg:w-[480px] shrink-0 self-start bg-[#FDFCF9] border-[1.5px] border-[#1A1A1A] rounded shadow-[0px_3px_0px_0px_#525252] overflow-hidden">
            <p className="font-mono text-[9.5px] font-semibold tracking-[1.2px] text-[#8C857D] uppercase px-5 sm:px-6 pt-4 pb-3.5 border-b-[1.5px] border-[#1A1A1A]">
              {t('timezone.example')}
            </p>
            <div className="px-5 sm:px-6 py-5 bg-[#FFF1E8] border-b border-[#E5E2DC]">
              <p className="font-mono text-[9.5px] font-semibold tracking-[1.2px] text-[#FF6D1F] uppercase mb-1.5">
                {t('timezone.audience', { city: t(`timezone.cities.${zones.audience.split('/')[1]}`) })}
              </p>
              <p className="font-ibm-plex text-[22px] sm:text-[28px] font-semibold tracking-[-0.6px] text-[#1A1A1A]">
                {t('timezone.audienceTime', { day, time })}
              </p>
            </div>
            <div className="px-5 sm:px-6 py-5">
              <p className="font-mono text-[9.5px] font-semibold tracking-[1.2px] text-[#8C857D] uppercase mb-1.5">
                {t('timezone.you', { city: t(`timezone.cities.${zones.poster.split('/')[1]}`) })}
              </p>
              <p className="font-ibm-plex text-[22px] sm:text-[28px] font-semibold tracking-[-0.6px] text-[#1A1A1A]">
                {t('timezone.publishAt', { day: posterDay, time: formatHour(posterHour, locale) })}
              </p>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
