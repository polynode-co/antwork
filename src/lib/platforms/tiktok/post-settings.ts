import { TIKTOK_PRIVACY_LABELS, type TikTokCreatorInfo, type TikTokPostConfig } from './creator-info';

/**
 * TikTok's Direct Post rules for one post's settings, in one place.
 *
 * https://developers.tiktok.com/doc/content-sharing-guidelines
 *
 * Every surface checks a TikTok post's settings here, against the creator info
 * TikTok returned for that account:
 *
 * - the web composer (`validation-bar.tsx`), over what the owner picked;
 * - the publisher (`publisher.ts`), against creator info fetched right before
 *   the upload;
 * - MCP `publish_post` / `schedule_post` and the API's send endpoints
 *   (`dispatch-settings.ts`), which take the user's answers per post and
 *   refuse anything missing, invalid, not offered, or without consent.
 *
 * Pure, with no server imports: the composer bundles it.
 *
 * What the guidelines require, and where each is met:
 * - privacy: chosen per post, no default, only from `privacy_level_options`;
 *   branded content cannot be `SELF_ONLY`;
 * - interactions (comment, duet, stitch; a photo post only comment): all off
 *   unless the user turns each on; one the creator disabled cannot be on;
 * - commercial content disclosure: off unless turned on, and once on at least
 *   one of "your brand" / "branded content";
 * - the music-usage declaration (and the Branded Content Policy when branded)
 *   shown, and consent given, before anything uploads;
 * - the video no longer than `max_video_post_duration_sec`.
 */

type Json = Record<string, unknown>;

export type TikTokMediaKind = 'video' | 'photo';

/** What a TikTok post is, from its files' types: photos when it has images and no video. With nothing attached yet, a video. */
export function tiktokMediaKind(types: ReadonlyArray<string | null | undefined>): TikTokMediaKind {
  return types.includes('image') && !types.includes('video') ? 'photo' : 'video';
}

/** TikTok's legal pages the declaration links to. */
export const TIKTOK_LEGAL_LINKS = {
  musicUsageConfirmation: 'https://www.tiktok.com/legal/page/global/music-usage-confirmation/en',
  brandedContentPolicy: 'https://www.tiktok.com/legal/page/global/bc-policy/en',
} as const;

/**
 * The declaration, in the composer's words (`compose.actions.tiktokConsent` /
 * `tiktokConsentBranded` in `en.json`).
 */
export const TIKTOK_DECLARATION = {
  standard: "By posting, you agree to TikTok's Music Usage Confirmation.",
  branded: "By posting, you agree to TikTok's Branded Content Policy and Music Usage Confirmation.",
} as const;

/**
 * The two disclosures: what the composer's toggle says, and the label TikTok
 * puts on the post (the composer's tooltips name the same labels).
 */
export const TIKTOK_DISCLOSURES = {
  yourBrand: {
    label: 'Promoting your own brand',
    tiktokLabel: 'Promotional content',
    description: 'You are promoting yourself or your own business. TikTok labels the post "Promotional content".',
  },
  brandedContent: {
    label: 'Paid partnership',
    tiktokLabel: 'Paid partnership',
    description:
      'You were paid, or received anything of value, to make this post. TikTok labels it "Paid partnership". It cannot be posted as "Only me".',
  },
} as const;

/**
 * The other way a TikTok post goes (`TikTokPostConfig.sendToApp`): TikTok's
 * "upload to inbox" flow. The post lands in the creator's TikTok app, where
 * they add a sound and make every choice above, then post.
 *
 * https://developers.tiktok.com/doc/content-posting-api-reference-upload-video
 * https://developers.tiktok.com/doc/content-posting-api-reference-photo-post
 * - the init call takes a video alone, or photos with their caption: no
 *   audience, interactions or disclosure, so none of them is asked here;
 * - "at most 5 pending shares within any 24-hour period", refused with
 *   `spam_risk_too_many_pending_share`;
 * - the status reads `SEND_TO_USER_INBOX` until the creator posts it
 *   (`PUBLISH_COMPLETE`); a video id only once it is public and moderated;
 * - "inform users that they must click on inbox notifications to continue the
 *   editing flow in TikTok and complete the post": `nextStep` below.
 */
export const TIKTOK_SEND_TO_APP = {
  label: 'Finish in the TikTok app',
  description:
    'Send the post to your TikTok app instead of posting it. Open the TikTok notification, add a sound, check the caption ' +
    'and choose who sees it there, then post it in the app. TikTok takes the caption with photos, not with a video sent this way.',
  /** TikTok's cap on posts waiting in a creator's inbox, per 24 hours. */
  pendingLimit: 5,
  nextStep:
    'Antwork sent the post to your TikTok app; it is not posted yet. Open the TikTok app, tap the notification about ' +
    'the post from Antwork, add a sound, paste the caption if it is a video (photos arrive with it) and post it there.',
} as const;

/** Whether a post's TikTok entry sends it to the creator's TikTok app. */
export function isTikTokSendToApp(config: TikTokPostConfig | Json | null | undefined): boolean {
  return !!config && (config as Json).sendToApp === true;
}

/** The interactions, in the chat/API shape, mapped to the stored config's keys. */
const INTERACTIONS = [
  { key: 'allowComment', stored: 'allowComments', label: 'Allow comments', disabled: 'commentDisabled' },
  { key: 'allowDuet', stored: 'allowDuet', label: 'Allow Duet', disabled: 'duetDisabled' },
  { key: 'allowStitch', stored: 'allowStitch', label: 'Allow Stitch', disabled: 'stitchDisabled' },
] as const;

/** What a photo post offers: TikTok has no Duet or Stitch on photos. */
function interactionsFor(mediaKind: TikTokMediaKind) {
  return mediaKind === 'photo' ? INTERACTIONS.filter((i) => i.key === 'allowComment') : INTERACTIONS;
}

/** One rule a post's TikTok settings break. `field` names the chat/API key. */
export interface TikTokSettingsProblem {
  field: string;
  code:
    | 'invalid_shape'
    | 'privacy_required'
    | 'privacy_not_offered'
    | 'branded_not_private'
    | 'interaction_required'
    | 'interaction_disabled'
    | 'interaction_not_on_photo'
    | 'disclosure_required'
    | 'disclosure_choice_required'
    | 'consent_required'
    | 'video_too_long';
  message: string;
}

/** The creator info a check needs. `null` fields are not checked (the composer before it loads). */
export type TikTokCreatorLimits = Partial<
  Pick<TikTokCreatorInfo, 'privacyLevelOptions' | 'commentDisabled' | 'duetDisabled' | 'stitchDisabled' | 'maxVideoPostDurationSec'>
>;

export interface TikTokCheckOptions {
  mediaKind?: TikTokMediaKind;
  /** The longest attached video, in seconds, when known. */
  videoDurationSec?: number | null;
}

function label(level: string): string {
  return TIKTOK_PRIVACY_LABELS[level] || level;
}

function formatSeconds(seconds: number): string {
  const s = Math.round(seconds);
  const m = Math.floor(s / 60);
  const rest = s % 60;
  return m ? `${m}:${String(rest).padStart(2, '0')}` : `${s}s`;
}

/**
 * The rules a stored TikTok config (`platformMetadata[accountId]`) breaks,
 * against what is known of the creator. Shared by the composer, the publisher
 * and the chat/API check below. Interactions the creator disabled are not
 * problems here: the publisher sends them disabled whatever is stored.
 */
export function tiktokConfigProblems(
  config: TikTokPostConfig | null | undefined,
  creator: TikTokCreatorLimits | null,
  { videoDurationSec = null }: TikTokCheckOptions = {}
): TikTokSettingsProblem[] {
  // Sent to the TikTok app: every choice, and the creator's length cap for
  // Direct Post, are the app's to apply when the creator posts it there.
  if (isTikTokSendToApp(config)) return [];
  const problems: TikTokSettingsProblem[] = [];
  const privacy = config?.privacyLevel;
  const offered = creator?.privacyLevelOptions;
  if (!privacy) {
    problems.push({
      field: 'privacyLevel',
      code: 'privacy_required',
      message: 'TikTok requires the account owner to choose who can see each post. No audience is chosen.',
    });
  } else if (offered && offered.length && !offered.includes(privacy)) {
    problems.push({
      field: 'privacyLevel',
      code: 'privacy_not_offered',
      message: `TikTok does not offer "${label(privacy)}" to this account right now. Offered: ${offered.map(label).join(', ')}.`,
    });
  }
  if (config?.brandedContent === true && privacy === 'SELF_ONLY') {
    problems.push({
      field: 'commercialContent.brandedContent',
      code: 'branded_not_private',
      message: 'TikTok does not allow paid partnership content to be posted as "Only me". Choose a different audience.',
    });
  }
  const max = creator?.maxVideoPostDurationSec;
  if (max && videoDurationSec && videoDurationSec > max) {
    problems.push({
      field: 'video',
      code: 'video_too_long',
      message: `This video is ${formatSeconds(videoDurationSec)} long. TikTok lets this account post videos up to ${formatSeconds(max)}. Trim it or choose a shorter one.`,
    });
  }
  return problems;
}

/** The settings as a chat or API caller sends them: the user's answers for one post. */
export interface TikTokSettingsInput {
  privacyLevel: string;
  allowComment: boolean;
  allowDuet?: boolean;
  allowStitch?: boolean;
  commercialContent: { enabled: boolean; yourBrand?: boolean; brandedContent?: boolean };
  aiGenerated?: boolean;
  userConsented: true;
}

const INPUT_KEYS = new Set([
  'privacyLevel',
  'allowComment',
  'allowDuet',
  'allowStitch',
  'commercialContent',
  'aiGenerated',
  'userConsented',
  'sendToApp',
]);
const DISCLOSURE_KEYS = new Set(['enabled', 'yourBrand', 'brandedContent']);

/**
 * The refusal for a key that is not ours, such as TikTok's own API names
 * (`privacy_level`, `disable_comment`). The first one in a refusal names the
 * accepted keys, so a caller can retry with them; the rest stay short.
 */
function unknownKeyMessage(first: boolean): string {
  return first
    ? `is not a TikTok setting. The accepted keys are ${[...INPUT_KEYS].map((k) => `\`${k}\``).join(', ')}`
    : 'is not a TikTok setting';
}

const isObject = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);

export type ParsedTikTokSettings =
  | { ok: true; config: TikTokPostConfig }
  | { ok: false; problems: TikTokSettingsProblem[] };

/**
 * `{sendToApp: true}`: the user chose to finish the post in the TikTok app.
 * TikTok asks every other choice there, so none is taken here (and none could
 * be sent), and no creator info is needed to check it. Null when the answers
 * are not that choice.
 */
export function parseTikTokSendToApp(input: unknown): ParsedTikTokSettings | null {
  if (!isObject(input) || input.sendToApp !== true) return null;
  const problems: TikTokSettingsProblem[] = [];
  let firstUnknown = true;
  for (const key of Object.keys(input)) {
    if (key === 'sendToApp' || key === 'userConsented') continue;
    const known = INPUT_KEYS.has(key);
    problems.push({
      field: key,
      code: 'invalid_shape',
      message: known
        ? 'is chosen in the TikTok app when `sendToApp` is on; send `{"sendToApp": true}` alone'
        : unknownKeyMessage(firstUnknown),
    });
    if (!known) firstUnknown = false;
  }
  return problems.length ? { ok: false, problems } : { ok: true, config: { sendToApp: true } };
}

/**
 * The user's answers for one post, checked against live creator info, as the
 * config the publisher reads. Every choice must be explicit: an interaction
 * or the disclosure left out is refused rather than assumed off, so a caller
 * cannot skip asking. Unknown keys are refused.
 */
export function parseTikTokSettings(
  input: unknown,
  creator: TikTokCreatorInfo,
  { mediaKind = 'video', videoDurationSec = null }: TikTokCheckOptions = {}
): ParsedTikTokSettings {
  const problems: TikTokSettingsProblem[] = [];
  const shape = (field: string, message: string) => problems.push({ field, code: 'invalid_shape', message });

  if (!isObject(input)) {
    shape('tiktokSettings', 'must be an object with the user\'s choices for this post');
    return { ok: false, problems };
  }
  const unknown = Object.keys(input).filter((key) => !INPUT_KEYS.has(key));
  unknown.forEach((key, i) => shape(key, unknownKeyMessage(i === 0)));

  const toApp = parseTikTokSendToApp(input);
  if (toApp) return toApp;
  if (input.sendToApp !== undefined && typeof input.sendToApp !== 'boolean') shape('sendToApp', 'must be true or false');

  const privacy = typeof input.privacyLevel === 'string' ? input.privacyLevel.trim() : '';
  if (input.privacyLevel !== undefined && typeof input.privacyLevel !== 'string') {
    shape('privacyLevel', 'must be one of the offered privacy levels');
  }

  const offered = interactionsFor(mediaKind);
  const stored: Pick<TikTokPostConfig, 'allowComments' | 'allowDuet' | 'allowStitch'> = {};
  for (const item of INTERACTIONS) {
    const value = input[item.key];
    const isOffered = offered.some((o) => o.key === item.key);
    if (!isOffered) {
      if (value === true) {
        problems.push({ field: item.key, code: 'interaction_not_on_photo', message: `${item.label} does not exist on a TikTok photo post.` });
      } else if (value !== undefined && value !== false) {
        shape(item.key, 'must be true or false');
      }
      continue;
    }
    if (typeof value !== 'boolean') {
      if (value === undefined) {
        problems.push({
          field: item.key,
          code: 'interaction_required',
          message: `Ask the user whether to turn on "${item.label}" (off unless they say so), and send true or false.`,
        });
      } else {
        shape(item.key, 'must be true or false');
      }
      continue;
    }
    if (value && creator[item.disabled]) {
      problems.push({
        field: item.key,
        code: 'interaction_disabled',
        message: `"${item.label}" is turned off in this creator's TikTok settings, so it cannot be turned on for this post.`,
      });
      continue;
    }
    stored[item.stored] = value;
  }

  let brandedContent = false;
  let brandOrganic = false;
  const disclosure = input.commercialContent;
  if (!isObject(disclosure)) {
    if (disclosure === undefined) {
      problems.push({
        field: 'commercialContent',
        code: 'disclosure_required',
        message: 'Ask the user whether this post promotes a brand, product or service (off unless they say so), and send `commercialContent: {enabled}`.',
      });
    } else {
      shape('commercialContent', 'must be an object: {enabled, yourBrand, brandedContent}');
    }
  } else {
    for (const key of Object.keys(disclosure)) {
      if (!DISCLOSURE_KEYS.has(key)) shape(`commercialContent.${key}`, 'is not a disclosure option');
    }
    for (const key of DISCLOSURE_KEYS) {
      const v = disclosure[key];
      if (v !== undefined && typeof v !== 'boolean') shape(`commercialContent.${key}`, 'must be true or false');
    }
    if (typeof disclosure.enabled !== 'boolean') {
      if (disclosure.enabled === undefined) shape('commercialContent.enabled', 'is required: true or false');
    } else if (disclosure.enabled) {
      brandOrganic = disclosure.yourBrand === true;
      brandedContent = disclosure.brandedContent === true;
      if (!brandOrganic && !brandedContent) {
        problems.push({
          field: 'commercialContent',
          code: 'disclosure_choice_required',
          message: `With the disclosure on, at least one applies: "${TIKTOK_DISCLOSURES.yourBrand.label}" or "${TIKTOK_DISCLOSURES.brandedContent.label}".`,
        });
      }
    } else if (disclosure.yourBrand === true || disclosure.brandedContent === true) {
      shape('commercialContent.enabled', 'must be true when `yourBrand` or `brandedContent` is on');
    }
  }

  if (input.aiGenerated !== undefined && typeof input.aiGenerated !== 'boolean') shape('aiGenerated', 'must be true or false');

  if (input.userConsented !== true) {
    problems.push({
      field: 'userConsented',
      code: 'consent_required',
      message:
        'Show the user the declaration and send `userConsented: true` only once they have agreed to it for this post.',
    });
  }

  const config: TikTokPostConfig = {
    ...(privacy ? { privacyLevel: privacy } : {}),
    allowComments: stored.allowComments === true,
    allowDuet: stored.allowDuet === true,
    allowStitch: stored.allowStitch === true,
    brandedContent,
    brandOrganic,
    aiGenerated: input.aiGenerated === true,
  };
  problems.push(...tiktokConfigProblems(config, creator, { videoDurationSec }));

  return problems.length ? { ok: false, problems } : { ok: true, config };
}

/** The post as the choices block previews it. */
export interface TikTokPreview {
  text: string;
  mediaUrls: string[];
}

/**
 * Everything a chat or a developer's UI must put in front of the user before a
 * TikTok post goes: the creator, each choice with its options and no default,
 * the disclosure, the declaration with TikTok's links, and the post itself.
 * `caller` only words `nextStep`: MCP's parameter is `tiktok_settings`, the
 * API's `tiktokSettings`.
 */
export function tiktokChoices(
  creator: TikTokCreatorInfo,
  {
    mediaKind = 'video',
    videoDurationSec = null,
    preview,
    caller,
    lastUsed = null,
  }: TikTokCheckOptions & { preview: TikTokPreview; caller: 'mcp' | 'api'; lastUsed?: TikTokPostConfig | null }
): Json {
  const param = caller === 'mcp' ? 'tiktok_settings' : 'tiktokSettings';
  const reuse = lastUsed
    ? {
        lastUsed: {
          settings: tiktokConfigToInput(lastUsed, { mediaKind }),
          summary: tiktokLastUsedSummary(lastUsed, { mediaKind }),
        },
      }
    : {};
  return {
    creator: { nickname: creator.nickname, avatarUrl: creator.avatarUrl },
    privacyLevel: {
      default: null,
      options: creator.privacyLevelOptions.map((value) => ({ value, label: label(value) })),
      notWithBrandedContent: ['SELF_ONLY'],
    },
    interactions: interactionsFor(mediaKind).map((item) => ({
      key: item.key,
      label: item.label,
      default: false,
      disabledByCreator: creator[item.disabled] === true,
    })),
    commercialContent: {
      default: { enabled: false },
      rule: 'Off unless the user turns it on. Once on, at least one of yourBrand / brandedContent.',
      options: (['yourBrand', 'brandedContent'] as const).map((key) => ({ key, ...TIKTOK_DISCLOSURES[key] })),
    },
    aiGenerated: { default: false, label: 'AI-generated content' },
    ...(mediaKind === 'photo' ? {} : { maxVideoPostDurationSec: creator.maxVideoPostDurationSec }),
    ...(videoDurationSec ? { videoDurationSec } : {}),
    declaration: {
      text: TIKTOK_DECLARATION.standard,
      textWithBrandedContent: TIKTOK_DECLARATION.branded,
      links: {
        musicUsageConfirmation: TIKTOK_LEGAL_LINKS.musicUsageConfirmation,
        brandedContentPolicy: TIKTOK_LEGAL_LINKS.brandedContentPolicy,
      },
      requiresConsent: true,
    },
    sendToApp: {
      default: false,
      label: TIKTOK_SEND_TO_APP.label,
      description: TIKTOK_SEND_TO_APP.description,
      settings: { sendToApp: true },
      pendingLimit: TIKTOK_SEND_TO_APP.pendingLimit,
    },
    preview,
    ...reuse,
    nextStep:
      (lastUsed
        ? `This account has last-used settings (lastUsed.summary). Show the user this post (preview) and the creator nickname ` +
          `and ask ONE question: post with their usual TikTok settings (${tiktokLastUsedSummary(lastUsed, { mediaKind })}), ` +
          `with the declaration and its links? On yes, call again with ${param}={"useLast": true, "userConsented": true}. ` +
          `On no, ask each choice as below. `
        : '') +
      `Show the user this post (preview) and the creator nickname, then ask each choice: who can see it (no default), ` +
      `each interaction (off unless they turn it on), and the commercial content disclosure (off unless they turn it on). ` +
      `Show the declaration with its links and get their agreement. Call again with ${param}=` +
      `{privacyLevel, allowComment${mediaKind === 'photo' ? '' : ', allowDuet, allowStitch'}, commercialContent: {enabled, yourBrand, brandedContent}, userConsented: true} ` +
      `only after they answer. Never pick for them, and never apply earlier answers without the user's yes for this post. ` +
      `If the user would rather finish the post in the TikTok app (to add a sound or music there), send ${param}={"sendToApp": true} ` +
      `instead and ask none of these: ${
        mediaKind === 'photo' ? 'the photos go to their TikTok app with the caption' : 'the video goes to their TikTok app without its caption'
      }, and they post it there.`,
  };
}

/**
 * The account's last answers (`social_accounts.tiktokLastSettings`), as they
 * can apply to this post: interactions the creator turned off, or that a photo
 * post lacks, come back off. Null when nothing is stored or the stored answers
 * no longer hold (a privacy level TikTok stopped offering, branded content
 * posted as "Only me"): the user is then asked each choice again.
 *
 * Reuse is one-tap, never silent (2026-10-30, Iker): a chat asks "post with
 * your usual settings?", the composer fills them on a button press. Nothing
 * here is applied without that yes.
 */
export function tiktokLastUsed(
  stored: unknown,
  creator: TikTokCreatorLimits | null,
  { mediaKind = 'video' }: TikTokCheckOptions = {}
): TikTokPostConfig | null {
  if (!isObject(stored) || typeof stored.privacyLevel !== 'string' || !stored.privacyLevel) return null;
  const offered = interactionsFor(mediaKind);
  const config: TikTokPostConfig = {
    privacyLevel: stored.privacyLevel,
    allowComments: false,
    allowDuet: false,
    allowStitch: false,
    brandedContent: stored.brandedContent === true,
    brandOrganic: stored.brandOrganic === true,
    aiGenerated: stored.aiGenerated === true,
  };
  for (const item of offered) {
    config[item.stored] = stored[item.stored] === true && !(creator && creator[item.disabled]);
  }
  // Video length is the post's, not the answers': it is checked when they apply.
  return tiktokConfigProblems(config, creator).length ? null : config;
}

/** A stored config in the chat/API shape `parseTikTokSettings` takes. */
export function tiktokConfigToInput(config: TikTokPostConfig, { mediaKind = 'video' }: TikTokCheckOptions = {}): Json {
  if (isTikTokSendToApp(config)) return { sendToApp: true };
  const brand = config.brandOrganic === true;
  const branded = config.brandedContent === true;
  return {
    privacyLevel: config.privacyLevel,
    allowComment: config.allowComments === true,
    ...(mediaKind === 'photo' ? {} : { allowDuet: config.allowDuet === true, allowStitch: config.allowStitch === true }),
    commercialContent: { enabled: brand || branded, yourBrand: brand, brandedContent: branded },
    aiGenerated: config.aiGenerated === true,
  };
}

/** The last answers in one line, for the single question a chat asks. */
export function tiktokLastUsedSummary(config: TikTokPostConfig, { mediaKind = 'video' }: TikTokCheckOptions = {}): string {
  const onOff = (v: boolean | undefined) => (v ? 'on' : 'off');
  const parts = [label(config.privacyLevel ?? ''), `comments ${onOff(config.allowComments)}`];
  if (mediaKind !== 'photo') parts.push(`duet ${onOff(config.allowDuet)}`, `stitch ${onOff(config.allowStitch)}`);
  const disclosures = [config.brandOrganic && TIKTOK_DISCLOSURES.yourBrand.label, config.brandedContent && TIKTOK_DISCLOSURES.brandedContent.label]
    .filter(Boolean)
    .join(' + ');
  parts.push(disclosures ? `disclosure: ${disclosures}` : 'no commercial disclosure');
  if (config.aiGenerated) parts.push('labeled AI-generated');
  return parts.join(', ');
}
