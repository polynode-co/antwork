import type { ApprovalIntent, PostApproval, ScheduledPost } from '@/types/database';
import type { WorkspaceRole } from '@/lib/workspace-roles';

/**
 * The all-clients view's wire shapes (`GET /api/agency/overview`,
 * `GET /api/agency/posts`), shared by the routes and the page. No Firestore
 * types: dates are ISO strings.
 */

export type AgencyTab = 'pending_approval' | 'scheduled' | 'failed' | 'published';

export interface AgencyClient {
  id: string;
  name: string;
  logoUrl: string | null;
  /** The viewer's role there: owner or admin. */
  role: WorkspaceRole;
  /** Active accounts, reconnect cases included. */
  accounts: number;
  /** The platforms of those accounts, each once, in the order first seen. */
  platforms: string[];
  /** Accounts that cannot publish until reconnected. */
  toReconnect: number;
  toApprove: number;
  /** The next scheduled post, ISO, or null. */
  nextAt: string | null;
  /** The newest live client link's client, for "sent to". */
  clientName: string | null;
}

export interface AgencyOverview {
  clients: AgencyClient[];
  totals: { clients: number; accounts: number };
  /** Tab counts. Published has none: it only grows. */
  counts: { pending_approval: number; scheduled: number; failed: number };
  /** Every active account by id, so a queue row names its account with no read of its own. */
  accounts: Record<string, { platform: string; name: string; handle: string }>;
}

export interface AgencyPost {
  id: string;
  workspaceId: string;
  accountId: string | null;
  platform: string | null;
  text: string;
  status: ScheduledPost['status'];
  scheduledFor: string | null;
  publishedAt: string | null;
  updatedAt: string | null;
  errorMessage: string | null;
  approval: {
    state: PostApproval['state'];
    requestedAt: string;
    requestedBy: string;
    intent: ApprovalIntent;
  } | null;
}
