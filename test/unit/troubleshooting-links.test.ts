import fs from 'fs';
import path from 'path';
import en from '@/messages/en.json';
import es from '@/messages/es.json';
import {
  API_ERROR_HELP,
  TROUBLESHOOTING_PAGES,
  commentsHelpPath,
  connectHelpPath,
  postFailureHelpPath,
  reconnectHelpPath,
} from '@/lib/troubleshooting-links';

/**
 * Every link into `/docs/troubleshooting` lands on a section that exists: the
 * app's "How to fix this" links, the REST `doc_url`, the MCP `helpUrl`
 * (`agent-service/app/mcp/help_links.py`) and the pages' own cross-links. A
 * renamed or deleted section id fails here instead of sending people to the
 * top of a page.
 */

type Section = { id: string; links?: { href: string }[] };
type Messages = typeof en;

const PAGE_KEYS: Record<string, string> = {
  [TROUBLESHOOTING_PAGES.hub]: 'hub',
  [TROUBLESHOOTING_PAGES.connect]: 'connect',
  [TROUBLESHOOTING_PAGES.instagramConnect]: 'instagramConnect',
  [TROUBLESHOOTING_PAGES.facebookConnect]: 'facebookConnect',
  [TROUBLESHOOTING_PAGES.instagram]: 'instagram',
  [TROUBLESHOOTING_PAGES.postFailed]: 'postFailed',
  [TROUBLESHOOTING_PAGES.media]: 'media',
  [TROUBLESHOOTING_PAGES.autopilot]: 'autopilot',
  [TROUBLESHOOTING_PAGES.disconnected]: 'disconnected',
  [TROUBLESHOOTING_PAGES.signIn]: 'signIn',
  [TROUBLESHOOTING_PAGES.planLimits]: 'planLimits',
  [TROUBLESHOOTING_PAGES.comments]: 'comments',
};

function sectionsOf(messages: Messages, key: string): Section[] {
  return ((messages.docsTroubleshooting as unknown as Record<string, { sections?: Section[] }>)[key]?.sections) ?? [];
}

function mcpIds(messages: Messages): string[] {
  const sections = (messages.docsMcp.troubleshooting as unknown as { sections: { id: string; items: { id: string }[] }[] }).sections;
  return sections.flatMap((s) => [s.id, ...s.items.map((i) => i.id)]);
}

/** Fails the test with the link when `href` points at a troubleshooting anchor no section has. */
function expectLands(href: string) {
  const [pathPart, anchor] = href.replace(/^https:\/\/antwork\.io(\/es)?/, '').split('#');
  if (pathPart === '/docs/mcp/troubleshooting') {
    for (const messages of [en, es]) expect({ href, ok: !anchor || mcpIds(messages).includes(anchor) }).toEqual({ href, ok: true });
    return;
  }
  const key = PAGE_KEYS[pathPart];
  expect({ href, page: key ?? null }).toEqual({ href, page: expect.any(String) });
  if (!anchor) return;
  for (const messages of [en, es]) {
    const ids = sectionsOf(messages, key).map((s) => s.id);
    expect({ href, ok: ids.includes(anchor) }).toEqual({ href, ok: true });
  }
}

describe('troubleshooting links', () => {
  it('every page has the same section ids in en and es', () => {
    for (const key of Object.values(PAGE_KEYS)) {
      expect({ key, ids: sectionsOf(es, key).map((s) => s.id) }).toEqual({ key, ids: sectionsOf(en, key).map((s) => s.id) });
      expect(sectionsOf(en, key).length).toBeGreaterThan(0);
    }
  });

  it('every page has a route', () => {
    for (const href of Object.keys(PAGE_KEYS)) {
      const dir = path.join(process.cwd(), 'src/app/[locale]/(public)', href);
      expect({ href, exists: fs.existsSync(path.join(dir, 'page.tsx')) }).toEqual({ href, exists: true });
    }
  });

  it('the REST doc_url table lands on sections', () => {
    for (const href of Object.values(API_ERROR_HELP)) expectLands(href);
  });

  it('the app helpers land on sections', () => {
    const platforms = ['instagram', 'tiktok', 'x', 'youtube', 'facebook', 'pinterest', 'linkedin', 'threads', 'bluesky', 'slack', 'mastodon'];
    for (const p of platforms) {
      expectLands(reconnectHelpPath(p));
      expectLands(connectHelpPath(p));
      expectLands(postFailureHelpPath(p, { errorMessage: 'Something', actionableAdvice: 'Something' }));
    }
    for (const r of ['no_comments_api', 'linkedin_personal', 'story', 'reconnect', 'comments_requires_upgrade', 'coming_soon']) {
      expectLands(commentsHelpPath(r));
    }
  });

  it('sends a failed post to the section about its cause', () => {
    expect(postFailureHelpPath('youtube', { errorMessage: "Waiting for YouTube's daily upload allowance for Antwork to reset.", actionableAdvice: '' }))
      .toBe('/docs/troubleshooting/post-failed#youtube-allowance');
    expect(postFailureHelpPath('x', { statusCode: 403, errorMessage: 'X API auth error (403): {"detail":"Your monthly spend cap has been reached."}', actionableAdvice: '' }))
      .toBe('/docs/troubleshooting/post-failed#x-monthly-limit');
    expect(postFailureHelpPath('linkedin', { statusCode: 401, errorMessage: 'expired', actionableAdvice: 'Your linkedin access token has expired. Please reconnect your linkedin account in Settings > Social Connections.' }))
      .toBe('/docs/troubleshooting/account-disconnected#linkedin');
    expect(postFailureHelpPath('instagram', { statusCode: 401, errorMessage: 'session invalidated', actionableAdvice: 'Reconnect Instagram.' }))
      .toBe('/docs/troubleshooting/instagram-disconnected');
    expect(postFailureHelpPath('tiktok', { errorMessage: 'fetch failed', actionableAdvice: 'Connection issue with tiktok. This is usually a temporary network problem.' }))
      .toBe('/docs/troubleshooting/post-failed#temporary');
    expect(postFailureHelpPath('bluesky', { statusCode: 400, errorMessage: 'too large', actionableAdvice: 'Bluesky refused this media file as too large.' }))
      .toBe('/docs/troubleshooting/post-failed#other-networks');
  });

  it("the pages' own links to troubleshooting sections land", () => {
    for (const messages of [en, es]) {
      for (const key of Object.values(PAGE_KEYS)) {
        for (const s of sectionsOf(messages, key)) {
          for (const l of s.links ?? []) {
            if (l.href.startsWith('/docs/troubleshooting') || l.href.startsWith('/docs/mcp/troubleshooting')) expectLands(l.href);
          }
        }
      }
    }
  });

  it("MCP's helpUrl table lands on sections", () => {
    const source = fs.readFileSync(path.join(process.cwd(), 'agent-service/app/mcp/help_links.py'), 'utf8');
    const urls = [...source.matchAll(/f"\{(TROUBLESHOOTING|DOCS)\}(\/[a-z/-]*(?:#[a-z-]+)?)"/g)].map(([, base, rest]) =>
      base === 'TROUBLESHOOTING' ? `/docs/troubleshooting${rest}` : `/docs${rest}`
    );
    expect(urls.length).toBeGreaterThan(20);
    for (const url of urls) expectLands(url);
  });
});
