import { getPreferenceValues } from "@raycast/api";
import { randomUUID } from "crypto";

/** Antwork's public REST API. Reference: https://antwork.io/docs/api */
export const API_BASE = "https://antwork.io/api/v1";
export const APP_BASE = "https://antwork.io";

export type PostStatus = "draft" | "scheduled" | "published" | "failed" | "pending_approval";

export type Workspace = { id: string; name: string; timezone: string | null };

export type Account = {
  id: string;
  workspaceId: string;
  platform: string;
  name: string;
  handle: string | null;
  active: boolean;
  tokenHealth: string;
};

export type Platform = {
  id: string;
  name: string;
  text: { limit: number | null };
  media: { required: boolean };
};

export type Post = {
  id: string;
  workspaceId: string;
  accountId: string | null;
  platform: string | null;
  status: PostStatus;
  text: string;
  mediaUrls: string[];
  scheduledFor: string | null;
  publishedAt: string | null;
  publishedUrl: string | null;
  error: { message: string; advice: string | null } | null;
  createdAt: string | null;
};

export type PostResult = {
  id: string | null;
  accountId: string | null;
  platform: string | null;
  status: "accepted" | "rejected" | "failed";
  reason: string | null;
  message: string | null;
  editUrl: string | null;
};

type ApiErrorBody = { error?: { code?: string; message?: string } };

export class AntworkError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
  }
}

export function authHeaders(): Record<string, string> {
  const { apiKey } = getPreferenceValues<Preferences>();
  return {
    Authorization: `Bearer ${apiKey.trim()}`,
    "Content-Type": "application/json",
    "User-Agent": "antwork-raycast",
  };
}

/** A failed answer's message, from the API's `{ error: { code, message } }` shape. */
export async function errorFrom(response: Response): Promise<AntworkError> {
  let body: ApiErrorBody = {};
  try {
    body = (await response.json()) as ApiErrorBody;
  } catch {
    // Not JSON (a proxy error page): fall back to the status line.
  }
  const code = body.error?.code;
  if (response.status === 401) {
    return new AntworkError("The API key was not accepted. Check it in the extension preferences.", 401, code);
  }
  return new AntworkError(body.error?.message ?? `${response.status} ${response.statusText}`, response.status, code);
}

export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: { ...authHeaders(), ...(init.headers as Record<string, string> | undefined) },
  });
  if (!response.ok) throw await errorFrom(response);
  return (await response.json()) as T;
}

/** Writes carry an Idempotency-Key so a retried request never acts twice. */
export function write<T>(path: string, method: "POST" | "DELETE", body?: unknown): Promise<T> {
  return request<T>(path, {
    method,
    headers: { "Idempotency-Key": randomUUID() },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

export async function listWorkspaces(): Promise<Workspace[]> {
  return (await request<{ workspaces: Workspace[] }>("/workspaces")).workspaces;
}

export async function listAccounts(): Promise<Account[]> {
  return (await request<{ accounts: Account[] }>("/accounts")).accounts;
}

export async function listPlatforms(): Promise<Platform[]> {
  return (await request<{ platforms: Platform[] }>("/platforms")).platforms;
}

/**
 * Every post in one status across the key owner's workspaces, newest first
 * (`status` alone is one indexed query on the API), up to 500 so a huge
 * backlog cannot stall the list.
 */
export async function listPosts(status: PostStatus): Promise<Post[]> {
  const posts: Post[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 5; page++) {
    const params = new URLSearchParams({ status, limit: "100" });
    if (cursor) params.set("cursor", cursor);
    const result: { posts: Post[]; nextCursor: string | null } = await request(`/posts?${params}`);
    posts.push(...result.posts);
    cursor = result.nextCursor;
    if (!cursor) break;
  }
  return posts;
}

export function composeUrl(post: { workspaceId: string; id: string }): string {
  return `${APP_BASE}/workspace/${post.workspaceId}/compose?postId=${post.id}`;
}

export function platformName(platforms: Platform[] | undefined, id: string | null): string {
  if (!id) return "";
  return platforms?.find((p) => p.id === id)?.name ?? id;
}
