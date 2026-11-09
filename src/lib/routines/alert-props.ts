import type { RoutineDoc } from './routines';

/**
 * What the missed-run email needs to say which routine, when, and why, put on
 * the `routine_run_missed` / `routine_fire_failed` events themselves: the email
 * is a PostHog workflow (`src/lib/emails/lifecycle/routine-missed.ts`) and can
 * only read the event, never the routine document.
 */

const CLIENTS: Array<[string, string]> = [
  ['claude', 'Claude'],
  ['chatgpt', 'ChatGPT'],
  ['openai', 'ChatGPT'],
  ['codex', 'Codex'],
  ['grok', 'Grok'],
  ['cursor', 'Cursor'],
  ['gemini', 'Gemini'],
];

/** The AI that runs it: the trigger says for Antwork-started ones, the last run's client for the rest; '' when unknown. */
export function routineAiName(doc: Pick<RoutineDoc, 'trigger' | 'runs'>): string {
  const kind = doc.trigger?.kind ?? 'own_scheduler';
  if (kind === 'claude_routine') return 'Claude';
  if (kind === 'chatgpt_events') return 'ChatGPT';
  if (kind === 'webhook') return '';
  const client = [...(doc.runs ?? [])].reverse().find((r) => r.client)?.client?.toLowerCase() ?? '';
  return CLIENTS.find(([k]) => client.includes(k))?.[1] ?? '';
}

/** "Thursday 08:30" in the routine's own zone, in each language. */
function dueLabel(dueAt: number | null, zone: string, locale: 'en' | 'es'): string {
  if (dueAt === null) return '';
  const at = new Date(dueAt);
  const day = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: zone }).format(at);
  const time = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: zone }).format(at);
  return `${day} ${time}`;
}

/**
 * The reason the email words: `never_started` for a routine on the AI's own
 * schedule that did not run, otherwise what Antwork recorded.
 */
export function routineAlertReason(doc: Pick<RoutineDoc, 'trigger'>, reason: string | null | undefined): string {
  const kind = doc.trigger?.kind ?? 'own_scheduler';
  if (!reason || (kind === 'own_scheduler' && reason === 'missed')) return 'never_started';
  return reason;
}

export function routineAlertProps(
  doc: Pick<RoutineDoc, 'trigger' | 'runs' | 'name' | 'cadence'>,
  dueAt: number | null,
  reason: string | null | undefined,
): Record<string, string> {
  return {
    routine_name: doc.name,
    ai_name: routineAiName(doc),
    reason: routineAlertReason(doc, reason),
    due_label_en: dueLabel(dueAt, doc.cadence.timezone, 'en'),
    due_label_es: dueLabel(dueAt, doc.cadence.timezone, 'es'),
  };
}
