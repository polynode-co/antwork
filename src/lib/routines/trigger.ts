import { sealSecret } from '@/lib/webhooks/secret';

/**
 * What starts a routine's run.
 *
 * - `own_scheduler`: the user's AI starts it from its own schedule (Claude
 *   scheduled tasks, ChatGPT tasks, Codex automations). Antwork only checks.
 * - `claude_routine`: Antwork starts it. At each due time it calls the Claude
 *   routine's API trigger (`claude-fire.ts`), which opens a Claude Code session
 *   that runs the routine through the Antwork connector.
 * - `chatgpt_events`: Antwork starts it. At each due time it sends a
 *   `routine.due` MCP event to every ChatGPT subscription for the routine
 *   (`mcp-events.ts`); ChatGPT runs the task the user subscribed with.
 * - `webhook`: Antwork starts it. At each due time it sends a `routine.due`
 *   webhook to the workspace's endpoints subscribed to it, for n8n, Make,
 *   Zapier or the user's own code.
 *
 * The last three put Antwork in charge of the clock (`fire.ts`), so a
 * switched-off task in someone else's app can no longer fail without a word.
 */

export type RoutineTriggerKind = 'own_scheduler' | 'claude_routine' | 'chatgpt_events' | 'webhook';

export const ROUTINE_TRIGGER_KINDS: readonly RoutineTriggerKind[] = ['own_scheduler', 'claude_routine', 'chatgpt_events', 'webhook'];

/** As stored on the routine. The Claude token is sealed and never read back to a client. */
export interface StoredRoutineTrigger {
  kind: RoutineTriggerKind;
  fireUrl?: string;
  tokenSealed?: string;
  tokenLast4?: string;
}

/** As every surface shows it: never the token. */
export interface PublicRoutineTrigger {
  kind: RoutineTriggerKind;
  fireUrl?: string;
  tokenLast4?: string;
}

export const TRIGGER_TOKEN_LABEL = 'routine-trigger';

/**
 * A Claude routine's API trigger URL, as its "Add trigger → API" modal shows
 * it. Pinned to Anthropic's host and path so the stored URL can never be aimed
 * anywhere else: the token travels to it.
 */
const CLAUDE_FIRE_URL = /^https:\/\/api\.anthropic\.com\/v1\/claude_code\/routines\/(trig_[A-Za-z0-9_-]{4,120})\/fire$/;
const CLAUDE_TOKEN = /^sk-ant-oat01-[A-Za-z0-9_-]{16,400}$/;

export function isAntworkStarted(trigger: StoredRoutineTrigger | null | undefined): boolean {
  return !!trigger && trigger.kind !== 'own_scheduler';
}

export function publicTrigger(trigger: StoredRoutineTrigger | null | undefined): PublicRoutineTrigger {
  if (!trigger) return { kind: 'own_scheduler' };
  return {
    kind: trigger.kind,
    ...(trigger.fireUrl ? { fireUrl: trigger.fireUrl } : {}),
    ...(trigger.tokenLast4 ? { tokenLast4: trigger.tokenLast4 } : {}),
  };
}

export type TriggerError = { ok: false; code: 'invalid_routine' | 'trigger_unavailable'; param: string; message: string };

const bad = (param: string, message: string): TriggerError => ({ ok: false, code: 'invalid_routine', param, message });

/**
 * Validate `trigger` from a create or edit. On an edit of a Claude trigger the
 * token may be left out: the stored one is kept, so the form never has to
 * hold it. Returns the stored form, token sealed.
 */
export function validateTrigger(
  raw: unknown,
  existing: StoredRoutineTrigger | null | undefined,
): { ok: true; trigger: StoredRoutineTrigger } | TriggerError {
  if (raw === undefined || raw === null) return { ok: true, trigger: existing ?? { kind: 'own_scheduler' } };
  if (typeof raw !== 'object') return bad('trigger', '`trigger` must be an object with a `kind`.');
  const t = raw as Record<string, unknown>;
  const kind = t.kind;
  if (typeof kind !== 'string' || !(ROUTINE_TRIGGER_KINDS as readonly string[]).includes(kind)) {
    return bad('trigger.kind', `\`trigger.kind\` must be one of ${ROUTINE_TRIGGER_KINDS.join(', ')}.`);
  }
  if (kind !== 'claude_routine') return { ok: true, trigger: { kind: kind as RoutineTriggerKind } };

  const fireUrl = typeof t.fireUrl === 'string' ? t.fireUrl.trim() : '';
  if (!CLAUDE_FIRE_URL.test(fireUrl)) {
    return bad(
      'trigger.fireUrl',
      'Paste the URL Claude shows when you add an API trigger to the routine: https://api.anthropic.com/v1/claude_code/routines/trig_…/fire',
    );
  }
  const token = typeof t.token === 'string' ? t.token.trim() : '';
  if (!token) {
    // Kept from before, but only for the same routine URL: a new URL needs its own token.
    if (existing?.kind === 'claude_routine' && existing.tokenSealed && existing.fireUrl === fireUrl) {
      return { ok: true, trigger: { ...existing } };
    }
    return bad('trigger.token', 'Paste the token Claude generated for this routine (it starts with sk-ant-oat01-).');
  }
  if (!CLAUDE_TOKEN.test(token)) {
    return bad('trigger.token', 'That is not a Claude routine token: it starts with sk-ant-oat01-.');
  }
  const sealed = sealSecret(TRIGGER_TOKEN_LABEL, token);
  if (!sealed) {
    return { ok: false, code: 'trigger_unavailable', param: 'trigger', message: 'Antwork cannot store trigger tokens right now. Try again later.' };
  }
  return { ok: true, trigger: { kind: 'claude_routine', fireUrl, tokenSealed: sealed, tokenLast4: token.slice(-4) } };
}
