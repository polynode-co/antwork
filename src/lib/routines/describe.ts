import { getAdminDb } from '@/lib/firebase-admin';
import { createTranslator, getMessages } from '@/lib/translations';
import { routineSentence } from '@/components/routines/routine-sentence';
import type { PublicRoutine } from './routines';

/**
 * A routine as an AI reads it (MCP `manage_routine`): the same sentence the
 * Autopilot page shows, how it runs, and for a routine the AI runs on its own
 * schedule the exact prompt to put in that schedule, with the steps for each
 * client. English, like every MCP answer; the copy is the page's own
 * (`routines.*` in en.json), so the two never drift.
 */

const appBase = () => (process.env.APP_URL ?? 'https://antwork.io').replace(/\/$/, '');

const SETUP_CLIENTS = ['claude', 'chatgpt', 'grok', 'codex'] as const;

export interface RoutineSetup {
  /** `own_scheduler`: the AI's own scheduled task runs it. Otherwise Antwork starts it. */
  runsFrom: PublicRoutine['trigger']['kind'];
  /** What to do, in a sentence or two. */
  howItRuns: string;
  /** The text to put in the AI's scheduled task (own scheduler) or ChatGPT chat (events). */
  prompt?: string;
  /** Per client, for an own-schedule routine: where to create the scheduled task. */
  steps?: Record<(typeof SETUP_CLIENTS)[number], string>;
}

export interface DescribedRoutine extends PublicRoutine {
  sentence: string;
  setup: RoutineSetup;
  autopilotUrl: string;
}

/** Every account's platform, for the sentence ("on Instagram and Facebook"). */
export async function accountPlatforms(accountIds: string[]): Promise<Map<string, string>> {
  const ids = [...new Set(accountIds)].filter((id) => id && !id.includes('/'));
  if (!ids.length) return new Map();
  const db = getAdminDb();
  const snaps = await db.getAll(...ids.map((id) => db.collection('social_accounts').doc(id)));
  const out = new Map<string, string>();
  for (const s of snaps) {
    const p = s.exists ? s.get('platform') : null;
    if (typeof p === 'string') out.set(s.id, p);
  }
  return out;
}

export function routineSetup(r: Pick<PublicRoutine, 'id' | 'name' | 'trigger'>): RoutineSetup {
  const t = createTranslator(getMessages('en'), 'routines');
  const kind = r.trigger?.kind ?? 'own_scheduler';
  if (kind === 'own_scheduler') {
    return {
      runsFrom: kind,
      howItRuns: t('setup.body'),
      prompt: t('setup.promptText', { name: r.name, id: r.id }),
      steps: Object.fromEntries(SETUP_CLIENTS.map((c) => [c, t(`setup.steps.${c}`)])) as RoutineSetup['steps'],
    };
  }
  if (kind === 'chatgpt_events') {
    return { runsFrom: kind, howItRuns: t('triggerSetup.chatgpt_events'), prompt: t('triggerSetup.chatgptPrompt', { id: r.id }) };
  }
  if (kind === 'claude_routine') {
    // The Claude routine's own prompt: without it Claude treats Antwork's fire text as data and drafts nothing.
    return { runsFrom: kind, howItRuns: t('triggerSetup.claude_routine'), prompt: t('triggerSetup.claudePrompt') };
  }
  return { runsFrom: kind, howItRuns: t(`triggerSetup.${kind}`) };
}

export function describeRoutine(
  r: PublicRoutine,
  platforms: Map<string, string>,
  locale = 'en',
): DescribedRoutine {
  const t = createTranslator(getMessages(locale), 'routines');
  return {
    ...r,
    sentence: routineSentence(r, { locale, t, platformOf: (id) => platforms.get(id) }),
    setup: routineSetup(r),
    autopilotUrl: `${appBase()}/workspace/${r.workspaceId}/routines`,
  };
}

export async function describeRoutines(routines: PublicRoutine[]): Promise<DescribedRoutine[]> {
  const platforms = await accountPlatforms(routines.flatMap((r) => r.accountIds));
  return routines.map((r) => describeRoutine(r, platforms));
}
