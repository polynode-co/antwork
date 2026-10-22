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
 */

import { readFileSync } from 'fs';
import { join } from 'path';

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => {
    throw new Error('the contract test never reads Firestore: lookups are injected');
  },
}));

import { composeUrl } from '@/lib/compose/compose-focus';
import { foldHashtagsForPlatform } from '@/lib/posts/fold-hashtags';
import { draftLinks, postLinks } from '@/lib/posts/mcp-hints';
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
        hasExplicitTitle: Boolean(a.hasExplicitTitle),
      }
    ),
};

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
      expect(asJson(got)).toStrictEqual(c.expected);
    });
  });
});
