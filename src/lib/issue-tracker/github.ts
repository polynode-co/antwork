/**
 * The few GitHub REST calls the AI-report loop makes (`./file-report.ts`,
 * `./fixed-reports.ts`): issues in the private tracker, and reads of the public
 * code repository to tell whether a fix has been released.
 *
 * Authenticated with `ANTWORK_TRACKER_GITHUB_TOKEN`, a token that can only
 * read and write issues in the tracker (the public code repository is
 * readable by any token). Without it `trackerConfig()` is null and every
 * caller skips GitHub: a report is still recorded and emailed, as before the
 * tracker existed. The token comes from Secret Manager; it is never in code.
 */

const API = 'https://api.github.com';
const TIMEOUT_MS = 8_000;

/** The private tracker reports are filed in. Never the public code repository. */
export const DEFAULT_TRACKER_REPO = 'polynode-co/antwork.io';
/** The code repository whose pull requests close tracker issues and whose `prd-*` tags are releases. */
export const DEFAULT_CODE_REPO = 'polynode-co/antwork';

export interface TrackerConfig {
  token: string;
  trackerRepo: string;
  codeRepo: string;
}

export function trackerConfig(env: Record<string, string | undefined> = process.env): TrackerConfig | null {
  const token = env.ANTWORK_TRACKER_GITHUB_TOKEN?.trim();
  if (!token) return null;
  const trackerRepo = env.ANTWORK_TRACKER_REPO?.trim() || DEFAULT_TRACKER_REPO;
  const codeRepo = env.ANTWORK_CODE_REPO?.trim() || DEFAULT_CODE_REPO;
  // Reports carry user ids and free text: they must never land in the public repository.
  if (trackerRepo.toLowerCase() === codeRepo.toLowerCase()) return null;
  return { token, trackerRepo, codeRepo };
}

export class GitHubError extends Error {
  constructor(
    readonly status: number,
    readonly path: string,
  ) {
    super(`GitHub ${status} on ${path}`);
    this.name = 'GitHubError';
  }
}

async function call<T>(config: TrackerConfig, method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${config.token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'antwork-issue-reports',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: 'no-store',
  });
  if (!res.ok) throw new GitHubError(res.status, path.replace(/\d+/g, ':n'));
  return (await res.json()) as T;
}

export interface TrackerIssue {
  number: number;
  title: string;
  body: string | null;
  state: 'open' | 'closed';
  state_reason?: 'completed' | 'not_planned' | 'reopened' | 'duplicate' | null;
  closed_at?: string | null;
  html_url: string;
  pull_request?: unknown;
}

export function listOpenIssues(config: TrackerConfig, label: string): Promise<TrackerIssue[]> {
  return call<TrackerIssue[]>(
    config,
    'GET',
    `/repos/${config.trackerRepo}/issues?state=open&labels=${encodeURIComponent(label)}&per_page=100&sort=updated`,
  ).then((issues) => issues.filter((i) => !i.pull_request));
}

export function createIssue(
  config: TrackerConfig,
  issue: { title: string; body: string; labels: string[] },
): Promise<TrackerIssue> {
  return call<TrackerIssue>(config, 'POST', `/repos/${config.trackerRepo}/issues`, issue);
}

export function commentOnIssue(config: TrackerConfig, number: number, body: string): Promise<{ id: number }> {
  return call<{ id: number }>(config, 'POST', `/repos/${config.trackerRepo}/issues/${number}/comments`, { body });
}

export function getIssue(config: TrackerConfig, number: number): Promise<TrackerIssue> {
  return call<TrackerIssue>(config, 'GET', `/repos/${config.trackerRepo}/issues/${number}`);
}

export function listIssueComments(config: TrackerConfig, number: number): Promise<Array<{ body?: string | null }>> {
  return call(config, 'GET', `/repos/${config.trackerRepo}/issues/${number}/comments?per_page=100`);
}

export interface TimelineEvent {
  event: string;
  source?: {
    issue?: {
      number: number;
      pull_request?: { merged_at?: string | null } | null;
      repository?: { full_name?: string };
    };
  };
}

export function listIssueTimeline(config: TrackerConfig, number: number): Promise<TimelineEvent[]> {
  return call(config, 'GET', `/repos/${config.trackerRepo}/issues/${number}/timeline?per_page=100`);
}

export interface PullRequest {
  number: number;
  merged_at: string | null;
  merge_commit_sha: string | null;
}

export function getPull(config: TrackerConfig, number: number): Promise<PullRequest> {
  return call<PullRequest>(config, 'GET', `/repos/${config.codeRepo}/pulls/${number}`);
}

/** The `prd-*` release tags of the code repository, newest first. */
export async function listReleaseTags(config: TrackerConfig): Promise<string[]> {
  const refs = await call<Array<{ ref: string }>>(config, 'GET', `/repos/${config.codeRepo}/git/matching-refs/tags/prd-`);
  return refs.map((r) => r.ref.replace(/^refs\/tags\//, '')).sort(compareReleaseTags);
}

/** `prd-2026-12-07.2` after `prd-2026-12-07` after `prd-2026-12-06`; `.10` after `.9`. Newest first. */
export function compareReleaseTags(a: string, b: string): number {
  return b.localeCompare(a, 'en', { numeric: true });
}

/** Whether `ref` (a release tag) contains commit `sha`. */
export async function refContains(config: TrackerConfig, ref: string, sha: string): Promise<boolean> {
  const out = await call<{ status: string }>(
    config,
    'GET',
    `/repos/${config.codeRepo}/compare/${encodeURIComponent(sha)}...${encodeURIComponent(ref)}`,
  );
  return out.status === 'ahead' || out.status === 'identical';
}
