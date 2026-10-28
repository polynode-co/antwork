import { getAdminDb } from '@/lib/firebase-admin';
import { hasFeature } from '@/lib/billing/agency-features';
import type { SurfaceOnlyEdit } from './update-workspace';

/**
 * The workspace's `settings.requireApproval` (Agency): hold every send until
 * a person approves it (`src/lib/posts/approval-gate.ts`).
 *
 * Web only, so it lives apart from `editWorkspace`'s shared fields, which MCP
 * `update_workspace` and `PATCH /api/v1/workspaces/{id}` take too: the gate
 * holds the agent's and the API's own sends, so neither may switch it off
 * (`capabilities.ts`, `require_approval`). The web route checks it here and
 * hands the write to `editWorkspace` (`SurfaceOnlyEdit`), so it lands in the
 * same update and bumps `brandVersion` like every other edit.
 *
 * Turning it on needs the owner's plan to have approvals, read off the owner
 * who pays; turning it off never does, so a downgraded workspace is never
 * stuck with a setting it cannot change.
 */

export type ApprovalSettingCheck =
  | ({ ok: true } & SurfaceOnlyEdit)
  | { ok: false; code: 'invalid_require_approval' | 'approvals_not_on_plan'; param: 'requireApproval'; message: string };

export async function checkRequireApproval(workspaceId: string, value: unknown): Promise<ApprovalSettingCheck> {
  if (value === undefined) return { ok: true, updates: {}, updatedFields: [] };
  if (typeof value !== 'boolean') {
    return {
      ok: false,
      code: 'invalid_require_approval',
      param: 'requireApproval',
      message: '`requireApproval` must be true or false.',
    };
  }
  if (value) {
    const ownerId = (await getAdminDb().collection('workspaces').doc(workspaceId).get()).data()?.ownerId;
    if (!(await hasFeature(typeof ownerId === 'string' ? ownerId : '', 'approvals'))) {
      return {
        ok: false,
        code: 'approvals_not_on_plan',
        param: 'requireApproval',
        message: 'Approvals are part of the Agency plan. Upgrade to require approval before posts go out.',
      };
    }
  }
  return { ok: true, updates: { 'settings.requireApproval': value }, updatedFields: ['requireApproval'] };
}
