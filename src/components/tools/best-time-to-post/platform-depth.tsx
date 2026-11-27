import React from 'react';
import { getMessages, createTranslator } from '@/lib/translations';
import {
  PLATFORM_DATA,
  earliestHour,
  emptyDaysOf,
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

type Faq = { question: string; answer: string };
type Format = { name: string; body: string };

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
  return {
    t,
    entry: PLATFORM_DATA[platform],
    dayName,
    name: tc(`platforms.${platform}`),
  };
}

/**
 * The leaf's questions beyond its own `about.faq`: the network-specific ones
 * (`depth.platforms.<p>.faq`), then the worst-time answer built from the data.
 *
 * The worst-time question is only asked where the source names days with no
 * window at all; YouTube and Threads recommend every day, and inventing a
 * "worst" from hour counts would claim more than the study does.
 *
 * The questions every network answered the same way (time zones, how to test
 * your own time) live on the hub now: on eight leaves they were the text that
 * made the pages near-duplicates of each other (#3507).
 */
export function depthFaqs(locale: string, platform: Platform): Faq[] {
  const { t, entry, dayName, name } = depthContext(locale, platform);
  const faqs = [...(t.raw(`platforms.${platform}.faq`) as Faq[])];
  const empty = emptyDaysOf(entry.windows);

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
  return faqs;
}

/**
 * What this network's recommendation rests on, and one worked example.
 *
 * Sits under "How it behaves" on every leaf, and is the part no sibling
 * shares: how the network ranks what it shows, how timing differs by format
 * there, and a scenario that uses that network's own formats. The example's
 * clock card is the same audience-to-poster conversion the answer card runs,
 * on fixed zones, so its hours are the source's peak and nothing new.
 */
export default function PlatformDepth({ locale, platform }: { locale: string; platform: Platform }) {
  const { t, entry, dayName, name } = depthContext(locale, platform);
  const p = `platforms.${platform}`;
  const paragraphs = t.raw(`${p}.paragraphs`) as string[];
  const formats = t.raw(`${p}.formats`) as Format[];

  const zones = EXAMPLE_ZONES[locale] ?? EXAMPLE_ZONES.en;
  const audienceHour = peakHour(platform);
  const now = new Date();
  const shift = (tzOffsetMinutes(zones.poster, now) - tzOffsetMinutes(zones.audience, now)) / 60;
  const posterHour = audienceHour + shift;
  // The conversion can cross midnight; say which day it lands on when it does.
  const offset = Math.floor(posterHour / 24);
  const day = dayName(entry.bestDay);
  const time = formatHour(audienceHour, locale);
  const posterDay = dayName((((entry.bestDay + offset) % 7) + 7) % 7);
  const posterTime = formatHour(posterHour, locale);
  const audienceCity = t(`timezone.cities.${zones.audience.split('/')[1]}`);
  const posterCity = t(`timezone.cities.${zones.poster.split('/')[1]}`);

  return (
    <>
      <section className="py-16 px-4 bg-[#FDFCF9]">
        <div className="container mx-auto flex flex-col lg:flex-row gap-10 lg:gap-20">
          <div className="flex-1 min-w-0">
            <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-3">
              {t('network.eyebrow', { platform: name })}
            </p>
            <h2 className="font-ibm-plex text-[26px] sm:text-[30px] font-semibold tracking-[-0.6px] text-[#1A1A1A] mb-4">
              {t(`${p}.title`)}
            </h2>
            <div className="space-y-4 text-[15px] leading-[25px] text-[#555555]">
              {paragraphs.map((text) => (
                <p key={text.slice(0, 32)}>{text}</p>
              ))}
            </div>
          </div>

          <div className="w-full lg:w-[520px] shrink-0 bg-[#FAF7F1] border border-[#D8D3C9] rounded overflow-hidden self-start">
            <p className="font-mono text-[9.5px] font-semibold tracking-[1.2px] text-[#8C857D] uppercase px-6 pt-4 pb-3.5 border-b border-[#D8D3C9]">
              {t('network.formatsLabel')}
            </p>
            <dl>
              {formats.map((format) => (
                <div key={format.name} className="px-6 py-3.5 border-b border-[#E5E2DC] last:border-b-0">
                  <dt className="font-ibm-plex text-[15px] font-semibold text-[#1A1A1A] mb-1">{format.name}</dt>
                  <dd className="text-[13.5px] leading-[21px] text-[#555555]">{format.body}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </section>

      <section className="py-16 px-4 bg-[#FAF7F1] border-y border-[#E5E2DC]">
        <div className="container mx-auto flex flex-col lg:flex-row gap-10 lg:gap-20">
          <div className="flex-1 min-w-0">
            <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-3">
              {t('network.exampleEyebrow')}
            </p>
            <h2 className="font-ibm-plex text-[26px] sm:text-[30px] font-semibold tracking-[-0.6px] text-[#1A1A1A] mb-4">
              {t(`${p}.example.title`)}
            </h2>
            <p className="text-[15px] leading-[25px] text-[#555555]">
              {t(`${p}.example.body`, { day, time, posterDay, posterTime, audienceCity, posterCity })}
            </p>
          </div>

          <div className="w-full lg:w-[480px] shrink-0 self-start bg-[#FDFCF9] border-[1.5px] border-[#1A1A1A] rounded shadow-[0px_3px_0px_0px_#525252] overflow-hidden">
            <p className="font-mono text-[9.5px] font-semibold tracking-[1.2px] text-[#8C857D] uppercase px-5 sm:px-6 pt-4 pb-3.5 border-b-[1.5px] border-[#1A1A1A]">
              {t('timezone.example')}
            </p>
            <div className="px-5 sm:px-6 py-5 bg-[#FFF1E8] border-b border-[#E5E2DC]">
              <p className="font-mono text-[9.5px] font-semibold tracking-[1.2px] text-[#FF6D1F] uppercase mb-1.5">
                {t('timezone.audience', { city: audienceCity })}
              </p>
              <p className="font-ibm-plex text-[22px] sm:text-[28px] font-semibold tracking-[-0.6px] text-[#1A1A1A]">
                {t('timezone.audienceTime', { day, time })}
              </p>
            </div>
            <div className="px-5 sm:px-6 py-5">
              <p className="font-mono text-[9.5px] font-semibold tracking-[1.2px] text-[#8C857D] uppercase mb-1.5">
                {t('timezone.you', { city: posterCity })}
              </p>
              <p className="font-ibm-plex text-[22px] sm:text-[28px] font-semibold tracking-[-0.6px] text-[#1A1A1A]">
                {t('timezone.publishAt', { day: posterDay, time: posterTime })}
              </p>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
