/**
 * The TypeScript readiness checks say exactly what the Python MCP helpers say.
 *
 * `test/fixtures/mcp-write-contract.json` is generated from the Python
 * (agent-service `tests/mcp/test_write_contract_capture.py`): every platform,
 * Bluesky included, over text at and over the limit, every media mix, recorded
 * types and durations, TikTok audience set and unset, YouTube titles and
 * @mentions. Each case here runs the port in `src/lib/posts/post-readiness.ts`,
 * `mcp-hints.ts`, `media-types.ts` and `composeUrl` and requires the same
 * output, the library reads included.
 *
 * A failure means the port diverged: fix the TypeScript, never the fixture by
 * hand. If the Python changed on purpose, regenerate the fixture with
 * `MCP_WRITE_CONTRACT_CAPTURE=1 pytest tests/mcp/test_write_contract_capture.py`
 * (agent-service), then make this pass.
 *
 * The one exception is `EXPECTED_DIFFERENCES`: the five Python bugs PR 0
 * found, fixed in the TS when the writes moved to Next.js. Each names its bug
 * and its cases and states the new answer; the fixture keeps the Python's.
 */

import { readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { isDeepStrictEqual } from 'util';

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => {
    throw new Error('the contract test never reads Firestore: lookups are injected');
  },
}));

import { composeUrl } from '@/lib/compose/compose-focus';
import { foldHashtagsForPlatform } from '@/lib/posts/fold-hashtags';
import { derivedTitleMessage, draftLinks, postLinks, untaggedLinkedInMentionsMessage } from '@/lib/posts/mcp-hints';
import { formatDuration } from '@/lib/platforms/common/video-metadata';
import {
  assessPost,
  charLimitInfo,
  checkMediaForPublish,
  checkPlatformSettingsForPublish,
  checkTextForPublish,
  derivedTitleNotice,
  dispatchText,
  draftMediaNotice,
  draftMentionNotice,
  draftSettingsNotice,
  hasExplicitYoutubeTitle,
  mediaNextStep,
  mediaRulesFor,
  mentionLimitProblem,
  publishBlockers,
  tiktokDraftNextStep,
  X_PREMIUM_NOTE,
  type MediaLookups,
  type ReadinessPost,
} from '@/lib/posts/post-readiness';

// Fixture args are whatever the Python passed; each runner reads its own.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Args = Record<string, any>;

interface ContractCase {
  id: string;
  fn: string;
  args: Args;
  expected: unknown;
}

interface Contract {
  baseUrl: string;
  workspaceId: string;
  caseCount: number;
  libraryTypes: Record<string, string>;
  cases: ContractCase[];
}

const contract: Contract = JSON.parse(
  readFileSync(join(process.cwd(), 'test/fixtures/mcp-write-contract.json'), 'utf8')
);
const BASE = contract.baseUrl;
const LIBRARY_TYPES = new Map(Object.entries(contract.libraryTypes));

/** `{"$text": [[piece, times], ...]}` → the string, as the Python side expands it. */
function expand(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(expand);
  if (value && typeof value === 'object') {
    const keys = Object.keys(value);
    if (keys.length === 1 && keys[0] === '$text') {
      const parts = (value as { $text: Array<[string, number]> }).$text;
      return parts.map(([piece, times]) => piece.repeat(times)).join('');
    }
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, expand(v)]));
  }
  return value;
}

const toMap = <T>(record: Record<string, T> | null | undefined) =>
  record ? new Map(Object.entries(record)) : null;

/** The library reads, faked from the fixture and recorded as the Python side records them. */
function recordingLookups(durations: Record<string, number>) {
  const calls: Array<{ kind: string; workspaceId: string; urls: string[] }> = [];
  const lookups: MediaLookups = {
    async mediaTypes(workspaceId, urls) {
      calls.push({ kind: 'types', workspaceId, urls: [...urls] });
      const found = new Map<string, string>();
      if (workspaceId) urls.forEach((u) => LIBRARY_TYPES.has(u) && found.set(u, LIBRARY_TYPES.get(u)!));
      return found;
    },
    async mediaDurations(workspaceId, urls) {
      calls.push({ kind: 'durations', workspaceId, urls: [...urls] });
      const found = new Map<string, number>();
      if (workspaceId) urls.forEach((u) => u in durations && found.set(u, durations[u]));
      return found;
    },
  };
  return { calls, lookups };
}

const RUNNERS: Record<string, (a: Args) => unknown> = {
  char_limit_info: (a) => charLimitInfo(a.platform, a.text),
  check_text_for_publish: (a) => checkTextForPublish(a.platform, a.text),
  check_media_for_publish: (a) =>
    checkMediaForPublish(a.platform, a.mediaUrls, a.libraryTypes ? LIBRARY_TYPES : null, toMap(a.durations)),
  draft_media_notice: (a) => draftMediaNotice(a.platform, a.mediaUrls),
  media_next_step: (a) => mediaNextStep(a.platform, a.mediaUrl),
  media_rules_for: (a) => mediaRulesFor(a.platform),
  check_platform_settings_for_publish: (a) => checkPlatformSettingsForPublish(a.platform, a.post, a.settingsUrl),
  draft_settings_notice: (a) => draftSettingsNotice(a.platform, a.post, a.settingsUrl),
  mention_limit_problem: (a) => mentionLimitProblem(a.platform, a.text),
  draft_mention_notice: (a) => draftMentionNotice(a.platform, a.text, a.userTags),
  derived_title_notice: (a) => derivedTitleNotice(a.platform, a.text, a.hasExplicitTitle),
  has_explicit_youtube_title: (a) => hasExplicitYoutubeTitle(a.post),
  fold_for_platform: (a) => {
    const out = foldHashtagsForPlatform(a.platform, a.text, a.hashtags);
    return [out.text, out.hashtags];
  },
  dispatch_text: (a) => dispatchText(a.post),
  post_links: (a) => postLinks(a.workspaceId, a.postId, BASE),
  draft_links: (a) => draftLinks(a.workspaceId, a.postId, BASE),
  post_edit_url: (a) => composeUrl(a.workspaceId, a.postId, a.focus, BASE),
  publish_blockers: async (a) => {
    const { calls, lookups } = recordingLookups(a.libraryDurations || {});
    const result = await publishBlockers(a.post as ReadinessPost, lookups, BASE);
    return { result, lookups: calls };
  },
  dispatch_guards: async (a) => {
    const { calls, lookups } = recordingLookups(a.libraryDurations || {});
    const { refusal } = await assessPost(a.post as ReadinessPost, { phase: 'dispatch', lookups, baseUrl: BASE });
    return { result: refusal, lookups: calls };
  },
  draft_assessment: (a) =>
    assessPost(
      {
        id: a.postId === undefined ? 'post-contract' : a.postId,
        platform: a.platform,
        accountId: 'acc-1',
        text: a.text,
        mediaUrls: a.mediaUrls,
        platformMetadata: a.platformMetadata,
        userTags: a.userTags,
      },
      {
        phase: 'draft',
        workspaceId: contract.workspaceId,
        baseUrl: BASE,
        lookups: recordingLookups({}).lookups,
        hasExplicitTitle: Boolean(a.hasExplicitTitle),
      }
    ),
};

/**
 * Bug 3: a `video_too_long` sentence states the length the composer's way
 * (`formatDuration`, half up: 190.5s reads "3:11", the Python said "3:10").
 */
function roundedLikeTheComposer(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(roundedLikeTheComposer);
  if (!value || typeof value !== 'object') return value;
  const out: Args = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, roundedLikeTheComposer(v)]));
  if (out.error === 'video_too_long' && typeof out.durationSeconds === 'number') {
    out.message = String(out.message).replace(/^This video is \S+ long/, `This video is ${formatDuration(out.durationSeconds)} long`);
  }
  return out;
}

const CLAPPER = '\u{1F3AC}';

interface ExpectedDifference {
  bug: string;
  ids: string[];
  expected: (python: unknown, args: Args, id: string) => unknown;
}

/** Platforms that publish media with no caption (2026-11-09, `captionOptionalWithMedia`). */
const MEDIA_ALONE = ['x', 'facebook', 'instagram', 'threads'];
const MEDIA_ALONE_NAMES: Record<string, string> = { x: 'X (Twitter)', facebook: 'Facebook', instagram: 'Instagram', threads: 'Threads' };

/**
 * A TikTok draft's settings notice tells the AI when to ask (2026-11-07,
 * `tiktokDraftNextStep`). The contract's lookups hold no last settings, so it
 * is the no-offer sentence, with the post's settings link.
 */
const TIKTOK_DRAFT_NEXT_STEP_IDS = [
  'draft_assessment/tiktok/none',
  'draft_assessment/tiktok/image',
  'draft_assessment/tiktok/video',
  'draft_assessment/tiktok/pdf',
  'draft_assessment/tiktok/no_ext_video_in_library',
  'draft_assessment/tiktok/over_limit',
  'draft_assessment/tiktok/mentions',
  'draft_assessment/tiktok/twenty_one_mentions/video',
  'draft_assessment/tiktok/long_title/video',
  'draft_assessment/tiktok/long_title_chosen/video',
  'draft_assessment/tiktok/no_post_id',
];
function withTikTokNextStep(python: Args): Args {
  if (!python.settingsRequired) return python;
  const settingsUrl = (python.settingsRequired as Args).settingsUrl ?? null;
  return { ...python, settingsRequired: { ...python.settingsRequired, nextStep: tiktokDraftNextStep(null, settingsUrl) } };
}

const EXPECTED_DIFFERENCES: ExpectedDifference[] = [
  {
    bug: 'A post with media needs no caption on X, Facebook, Instagram and Threads: the empty-text guard passes and the media checks run',
    ids: MEDIA_ALONE.flatMap((p) => [`dispatch_guards/${p}/empty_text/video`, `publish_blockers/${p}/empty_text/video`]),
    expected: (_python, args) => ({
      lookups: [{ kind: 'durations', urls: args.post.mediaUrls, workspaceId: args.post.workspaceId }],
      result: null,
    }),
  },
  {
    bug: 'Without text or media, those four say either one would do',
    ids: MEDIA_ALONE.flatMap((p) => ['empty', 'none', 'whitespace'].map((k) => `check_text_for_publish/${p}/${k}`)),
    expected: (python) => {
      const p = python as Args;
      if (!p) return p;
      const name = MEDIA_ALONE_NAMES[p.platform];
      return { ...p, message: `This post has no text and no media. ${name} needs one of them: write the copy with update_post, or attach media.` };
    },
  },
  {
    bug: "X's over-limit refusal at send says 280 holds with Premium too, and where the rest goes (a reply)",
    ids: ['dispatch_guards/x/over_limit/video', 'dispatch_guards/x/hashtags_push_over/video'],
    expected: (python) => {
      const p = python as Args;
      return { ...p, result: { ...p.result, message: `${p.result.message} ${X_PREMIUM_NOTE}` } };
    },
  },
  {
    bug: 'TikTok drafts say when to ask for the settings: while the user reviews the draft (settingsRequired.nextStep)',
    ids: TIKTOK_DRAFT_NEXT_STEP_IDS.filter((id) => id !== 'draft_assessment/tiktok/no_ext_video_in_library'),
    expected: (python) => withTikTokNextStep(python as Args),
  },
  {
    bug: 'Bug 1: a draft classifies an extension-less URL from the library, as dispatch does, so a library video satisfies TikTok/YouTube',
    ids: [
      'draft_assessment/instagram/no_ext_video_in_library',
      'draft_assessment/pinterest/no_ext_video_in_library',
      'draft_assessment/tiktok/no_ext_video_in_library',
      'draft_assessment/youtube/no_ext_video_in_library',
    ],
    expected: (python) => {
      const p = python as Args;
      const fixed = { ...p, mediaRequired: null, blocked: Boolean(p.settingsRequired || p.mentions?.blocksPublish) };
      // The TikTok case also carries the settings notice's next step (above).
      return p.settingsRequired && String(p.settingsRequired.message ?? '').includes('TikTok') ? withTikTokNextStep(fixed) : fixed;
    },
  },
  {
    bug: 'Bug 3: video lengths round like the composer (formatDuration), not half to even',
    ids: [
      'check_media_for_publish/bluesky/video/over_cap_half_second',
      'check_media_for_publish/facebook/video/over_cap_half_second',
      'check_media_for_publish/instagram/video/over_cap_half_second',
      'check_media_for_publish/linkedin/video/over_cap_half_second',
      'check_media_for_publish/pinterest/video/over_cap_half_second',
      'check_media_for_publish/threads/video/over_cap_half_second',
      'check_media_for_publish/tiktok/video/over_cap_half_second',
      'check_media_for_publish/x/video/over_cap_half_second',
      'check_media_for_publish/youtube/video/over_cap_half_second',
      'check_media_for_publish/instagram/image_and_video/over_cap_half_second',
      'check_media_for_publish/linkedin/image_and_video/over_cap_half_second',
      'check_media_for_publish/pinterest/image_and_video/over_cap_half_second',
      'check_media_for_publish/threads/image_and_video/over_cap_half_second',
      'check_media_for_publish/x/image_and_video/over_cap_half_second',
      'publish_blockers/bluesky/video_over_cap_half_second',
      'publish_blockers/facebook/video_over_cap_half_second',
      'publish_blockers/instagram/video_over_cap_half_second',
      'publish_blockers/linkedin/video_over_cap_half_second',
      'publish_blockers/pinterest/video_over_cap_half_second',
      'publish_blockers/threads/video_over_cap_half_second',
      'publish_blockers/tiktok/video_over_cap_half_second',
      'publish_blockers/x/video_over_cap_half_second',
      'publish_blockers/youtube/video_over_cap_half_second',
      'dispatch_guards/bluesky/video_over_cap_half_second',
      'dispatch_guards/facebook/video_over_cap_half_second',
      'dispatch_guards/instagram/video_over_cap_half_second',
      'dispatch_guards/linkedin/video_over_cap_half_second',
      'dispatch_guards/pinterest/video_over_cap_half_second',
      'dispatch_guards/threads/video_over_cap_half_second',
      'dispatch_guards/tiktok/video_over_cap_half_second',
      'dispatch_guards/x/video_over_cap_half_second',
      'dispatch_guards/youtube/video_over_cap_half_second',
    ],
    expected: roundedLikeTheComposer,
  },
  {
    bug: "Bug 4: YouTube's derived title follows the composer (getDerivedTitleWarning: UTF-16 units, trim())",
    ids: [
      'derived_title_notice/youtube/emoji_100_code_points/derived',
      'derived_title_notice/youtube/emoji_over_100/derived',
    ],
    expected: () => ({
      titleLimit: 100,
      derivedTitle: CLAPPER.repeat(50),
      message: derivedTitleMessage('YouTube', 100, CLAPPER.repeat(50)),
    }),
  },
  {
    bug: 'Bug 5: a LinkedIn mention is tagged only by a whole alias, not a prefix (@alice is not AliceSmith)',
    ids: [
      'draft_mention_notice/linkedin/one_handle/matching_handle_prefix',
      'draft_mention_notice/linkedin/two_handles/matching_handle_prefix',
    ],
    expected: (python) =>
      python === null
        ? { message: untaggedLinkedInMentionsMessage(['@alice']) }
        : { message: untaggedLinkedInMentionsMessage(['@alice', '@bob.smith']) },
  },
];

/**
 * Threads takes no hashtags in the text (#3301): a single one becomes the
 * post's `topicTag`, several are not kept, and the text is left alone. So a
 * Threads post's text is never folded, and a hashtag cannot push it over 500.
 */
const THREADS_FOLD = ['two', 'duplicate_and_present', 'with_space', 'junk'];
EXPECTED_DIFFERENCES.push(
  {
    bug: '#3301: Threads hashtags are never appended to the text (a single one is the topic)',
    ids: THREADS_FOLD.flatMap((k) => ['plain', 'has_tag', 'empty'].map((t) => `fold_for_platform/threads/${k}/${t}`)),
    expected: (_python, args) => [args.text, []],
  },
  {
    bug: '#3301: a stored Threads hashtag is not folded into the text at dispatch',
    ids: THREADS_FOLD.map((k) => `dispatch_text/threads/${k}`),
    expected: (_python, args) => args.post.text,
  },
  {
    bug: '#3301: a Threads hashtag no longer pushes the text over the limit, so the media checks run',
    ids: ['dispatch_guards/threads/hashtags_push_over/video'],
    expected: (_python, args) => ({
      lookups: [{ kind: 'durations', urls: args.post.mediaUrls, workspaceId: args.post.workspaceId }],
      result: null,
    }),
  },
);

/**
 * TikTok takes photos too (#506): 1 to 35 images or one video, never both. The
 * Python knew video only, so every TikTok answer about media changed. They are
 * recorded in `tiktok-photos-write-contract.json`, by case id;
 * `TIKTOK_PHOTOS_CONTRACT_WRITE=1 npx jest post-readiness-contract` rewrites it.
 */
const TIKTOK_PHOTOS_PATH = join(process.cwd(), 'test/fixtures/tiktok-photos-write-contract.json');
const recordTikTokPhotos = process.env.TIKTOK_PHOTOS_CONTRACT_WRITE === '1';
const tiktokPhotos: Record<string, unknown> = recordTikTokPhotos ? {} : JSON.parse(readFileSync(TIKTOK_PHOTOS_PATH, 'utf8'));
// First, as it covers cases listed above for another reason too.
EXPECTED_DIFFERENCES.unshift({
  bug: '#506: TikTok takes photos or one video, not only video',
  ids: Object.keys(tiktokPhotos),
  expected: (_python, _args, id) => tiktokPhotos[id],
});
if (recordTikTokPhotos) {
  afterAll(() => writeFileSync(TIKTOK_PHOTOS_PATH, `${JSON.stringify(tiktokPhotos, null, 1)}\n`));
}

const differenceFor = (id: string) => EXPECTED_DIFFERENCES.find((d) => d.ids.includes(id));

/** Through JSON, as a tool result travels: `undefined` drops, Maps never leak. */
const asJson = (value: unknown) => (value === undefined ? null : JSON.parse(JSON.stringify(value)));

describe('MCP write contract (Python → TypeScript)', () => {
  it('covers every function the capture writes, and every platform', () => {
    expect(contract.cases).toHaveLength(contract.caseCount);
    const fns = new Set(contract.cases.map((c) => c.fn));
    expect([...fns].filter((fn) => !RUNNERS[fn])).toEqual([]);
    const platforms = new Set(
      contract.cases.map((c) => {
        const args = expand(c.args) as Args;
        return args.platform ?? args.post?.platform;
      })
    );
    for (const p of ['x', 'linkedin', 'facebook', 'instagram', 'threads', 'youtube', 'tiktok', 'pinterest', 'bluesky']) {
      expect(platforms).toContain(p);
    }
  });

  const byFn = new Map<string, ContractCase[]>();
  for (const c of contract.cases) byFn.set(c.fn, [...(byFn.get(c.fn) ?? []), c]);

  describe.each([...byFn.keys()])('%s', (fn) => {
    it.each(byFn.get(fn)!.map((c) => [c.id, c] as const))('%s', async (_id, c) => {
      const got = await RUNNERS[c.fn](expand(c.args) as Args);
      const difference = differenceFor(c.id);
      if (recordTikTokPhotos && c.id.split('/')[1] === 'tiktok') {
        const before = difference ? asJson(difference.expected(c.expected, expand(c.args) as Args, c.id)) : c.expected;
        if (!isDeepStrictEqual(asJson(got), asJson(before))) tiktokPhotos[c.id] = asJson(got);
        return;
      }
      if (!difference) {
        expect(asJson(got)).toStrictEqual(c.expected);
        return;
      }
      const fixed = asJson(difference.expected(c.expected, expand(c.args) as Args, c.id));
      // The case really shows the bug: the Python answered otherwise.
      expect(fixed).not.toStrictEqual(c.expected);
      expect(asJson(got)).toStrictEqual(fixed);
    });
  });

  // No fixture case has empty text with stored hashtags, so it is stated here.
  it('Bug 2: the empty-text check reads the text with its hashtags folded in, as it publishes', async () => {
    const { lookups } = recordingLookups({});
    const post = { id: 'p1', workspaceId: contract.workspaceId, platform: 'linkedin', text: '', hashtags: ['launch'] };
    await expect(publishBlockers(post, lookups, BASE)).resolves.toBeNull();
    // What the Python checked, the unfolded text, is still refused alone.
    expect(checkTextForPublish('linkedin', '')).toMatchObject({ error: 'text_required' });
    await expect(publishBlockers({ ...post, hashtags: [] }, lookups, BASE)).resolves.toMatchObject({
      error: 'text_required',
    });
  });

  it.each(EXPECTED_DIFFERENCES.map((d) => [d.bug, d] as const))('%s: every listed case is in the fixture', (_bug, d) => {
    const ids = new Set(contract.cases.map((c) => c.id));
    expect(d.ids.filter((id) => !ids.has(id))).toEqual([]);
  });
});
