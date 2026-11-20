import { PLANS } from '@/lib/billing/entitlements';
import { usd } from '@/lib/billing/plan-copy-vars';
import { PLATFORM_TEXT_LIMITS, type Platform } from '@/lib/platforms/common/text-validations';
import { getPlatformSpecs, getRequiredMediaTypes } from '@/lib/platforms/common/media-specs';
import { isPublicApiPlatform } from '@/lib/platforms/common/platform-options';
import { MAX_TARGETS_PER_REQUEST, MAX_PAGE_SIZE, URL_INGEST_PER_WINDOW } from '@/lib/api-v1/constants';
import { MAX_CAMPAIGN_POSTS } from '@/lib/api-v1/send';
import { MAX_BATCH_CHANGE, MAX_BATCH_COMMENTS, MAX_BATCH_MEDIA, MAX_BATCH_PUBLISH, MAX_BATCH_READ, MAX_BATCH_SCHEDULE } from '@/lib/api-v1/batch-limits';
import { PLATFORM_READS_PER_WINDOW } from '@/lib/api-v1/platform-read-limit';
import { MAX_IMAGE_UPLOAD_BYTES, MAX_URL_FETCH_UPLOAD_BYTES, MAX_VIDEO_PDF_UPLOAD_BYTES, formatUploadCap } from '@/lib/media/upload-limits';
import { BURST_PER_MINUTE, DAILY_CALL_LIMIT } from '@/lib/api-v1/rate-limit';
import { MAX_SCHEDULE_DAYS } from '@/lib/posts/schedule-window';
import { PUBLIC_PLATFORMS } from '@/lib/platforms/gated';

/**
 * Every Antwork number and platform list on `/developers/social-media-api`.
 *
 * The page's MDX is prose with `{{token}}` holes, filled from here before it
 * is compiled. Nothing Antwork-side is typed into the content file: the
 * platform list and the per-platform table come from `platform-rules.json`
 * through the accessors the publishers use, which platforms the REST API
 * takes comes from `isPublicApiPlatform` (the rule `POST /api/v1/posts` checks),
 * and the price from the same constants the pricing page and billing read.
 * When any of them moves, the page moves with it.
 *
 * Competitor figures are the opposite: they are typed into the MDX on purpose,
 * each one next to the vendor URL it was read from.
 */

type Locale = 'en' | 'es';

const PLATFORMS = PUBLIC_PLATFORMS as Platform[];

function nameOf(platform: Platform): string {
  return getPlatformSpecs(platform)?.displayName ?? platform;
}

/** "a, b, and c" / "a, b y c". `Intl.ListFormat` is not in this repo's TS lib. */
function list(names: string[], locale: Locale): string {
  if (names.length <= 1) return names.join('');
  const and = locale === 'es' ? ' y ' : names.length > 2 ? ', and ' : ' and ';
  return `${names.slice(0, -1).join(', ')}${and}${names[names.length - 1]}`;
}

const COPY = {
  en: {
    headers: ['Platform', 'Text limit', 'Required media', 'Media per post', 'Through the REST API'],
    chars: (n: string) => `${n} characters`,
    none: 'None',
    or: 'or',
    rest: 'Yes',
    restTiktok: "Yes, with the user's own choices for each post, asked from TikTok's live options",
    mcpOnly: 'Not yet: MCP server with the same key',
    media: { image: 'image', video: 'video', gif: 'GIF', document: 'document' } as Record<string, string>,
  },
  es: {
    headers: ['Plataforma', 'Límite de texto', 'Medios obligatorios', 'Medios por publicación', 'Por la API REST'],
    chars: (n: string) => `${n} caracteres`,
    none: 'Ninguno',
    or: 'o',
    rest: 'Sí',
    restTiktok: 'Sí, con las elecciones del usuario en cada publicación, preguntadas a partir de las opciones actuales de TikTok',
    mcpOnly: 'Aún no: servidor MCP con la misma clave',
    media: { image: 'imagen', video: 'vídeo', gif: 'GIF', document: 'documento' } as Record<string, string>,
  },
};

/** The per-platform requirements table, as GFM, so it renders like every other table on the page. */
function platformTable(locale: Locale): string {
  const c = COPY[locale];
  const nf = locale === 'es' ? 'es-ES' : 'en-US';
  const rows = PLATFORMS.map((platform) => {
    const specs = getPlatformSpecs(platform);
    const required = getRequiredMediaTypes(platform).map((t) => c.media[t] ?? t);
    const requiredCell = required.length === 0 ? c.none : required.join(` ${c.or} `);
    const requiredCap = requiredCell.charAt(0).toUpperCase() + requiredCell.slice(1);
    return [
      nameOf(platform),
      c.chars(PLATFORM_TEXT_LIMITS[platform].toLocaleString(nf)),
      requiredCap,
      String(specs?.maxTotalItems ?? ''),
      // TikTok's audience is the owner's choice, made in Antwork (TikTok's
      // Direct Post rules), so the API creates it and a person sends it.
      isPublicApiPlatform(platform) ? (platform === 'tiktok' ? c.restTiktok : c.rest) : c.mcpOnly,
    ];
  });
  const line = (cells: string[]) => `| ${cells.join(' | ')} |`;
  return [line(c.headers), line(c.headers.map(() => ':---')), ...rows.map(line)].join('\n');
}

function money(amount: number, locale: Locale): string {
  return locale === 'es' ? `${usd(amount)} $` : `$${usd(amount)}`;
}

export function developersApiTokens(locale: Locale): Record<string, string> {
  const nf = locale === 'es' ? 'es-ES' : 'en-US';
  const rest = PLATFORMS.filter((p) => isPublicApiPlatform(p)).map(nameOf);
  return {
    platformCount: String(PLATFORMS.length),
    platformList: list(PLATFORMS.map(nameOf), locale),
    restPlatforms: list(rest, locale),
    // The plans, from `PLANS` (the pricing page and billing read the same).
    freeAccounts: String(PLANS.free.accounts),
    freePosts: String(PLANS.free.postsPerMonth),
    // Spanish copy across the site writes the symbol after the number: "19 $".
    proPrice: money(PLANS.builder.monthlyUsd, locale),
    proAccounts: String(PLANS.builder.accounts),
    businessPrice: money(PLANS.business.monthlyUsd, locale),
    businessAccounts: String(PLANS.business.accounts),
    proYearlyPrice: money(PLANS.builder.yearlyUsd, locale),
    businessYearlyPrice: money(PLANS.business.yearlyUsd, locale),
    scalePrice: money(PLANS.scale.monthlyUsd, locale),
    scaleYearlyPrice: money(PLANS.scale.yearlyUsd, locale),
    scaleAccounts: String(PLANS.scale.accounts),
    agencyPrice: money(PLANS.agency.monthlyUsd, locale),
    agencyYearlyPrice: money(PLANS.agency.yearlyUsd, locale),
    agencyAccounts: String(PLANS.agency.accounts),
    agencyExtra: money(PLANS.agency.extraAccountMonthlyUsd, locale),
    trialDays: String(PLANS.trialDays),
    maxTargets: String(MAX_TARGETS_PER_REQUEST),
    maxPageSize: String(MAX_PAGE_SIZE),
    dailyCalls: DAILY_CALL_LIMIT.toLocaleString(nf),
    burstPerMinute: String(BURST_PER_MINUTE),
    scheduleDays: String(MAX_SCHEDULE_DAYS),
    maxCampaignPosts: String(MAX_CAMPAIGN_POSTS),
    maxBatchSchedule: String(MAX_BATCH_SCHEDULE),
    maxBatchRead: String(MAX_BATCH_READ),
    maxBatchComments: String(MAX_BATCH_COMMENTS),
    maxBatchPublish: String(MAX_BATCH_PUBLISH),
    maxBatchChange: String(MAX_BATCH_CHANGE),
    maxBatchMedia: String(MAX_BATCH_MEDIA),
    urlIngestPerWindow: String(URL_INGEST_PER_WINDOW),
    platformReadsPerWindow: String(PLATFORM_READS_PER_WINDOW),
    imageUploadMax: formatUploadCap(MAX_IMAGE_UPLOAD_BYTES),
    videoUploadMax: formatUploadCap(MAX_VIDEO_PDF_UPLOAD_BYTES),
    urlFetchMax: formatUploadCap(MAX_URL_FETCH_UPLOAD_BYTES),
    platformTable: platformTable(locale),
  };
}

/**
 * Fill `{{token}}` holes. Throws on a hole with no value, so a renamed token
 * fails the build and the test instead of shipping a literal `{{x}}`.
 */
export function fillTokens(text: string, tokens: Record<string, string>): string {
  return text.replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
    if (!(key in tokens)) throw new Error(`developers-api-facts: no value for {{${key}}}`);
    return tokens[key];
  });
}
