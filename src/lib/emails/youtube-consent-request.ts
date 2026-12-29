/**
 * To a workspace's owner: YouTube videos are ready and wait for their
 * approval, because nothing goes out on YouTube without the channel owner's
 * yes (`platforms/youtube/consent.ts`). Sent by
 * `platforms/youtube/consent-notify.ts` at most once an hour per workspace,
 * when a routine, a repeat or the publish check holds a YouTube post.
 *
 * One button approves the batch on Antwork's YouTube approval page; each video
 * also has its own link. The page shows every upload's summary and approves
 * only on the signed-in owner's tap.
 */

import { surfaceColors } from '@/lib/colors';
import { emailButton, emailEyebrow, emailHeading, emailPanel, emailShell, emailText, escapeHtml } from '@/lib/email-layout';

const SANS = "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

export interface YouTubeConsentRequestInput {
  workspaceName: string;
  /** Every post waiting, each with its title and its own approval link. */
  posts: { title: string; approveUrl: string }[];
  /** All of them on one page. */
  batchUrl: string;
  locale: 'en' | 'es';
  /** Each video gets its own approval, so no button approves them all. */
  oneByOne?: boolean;
}

const COPY = {
  en: {
    subject: (n: number) => (n === 1 ? '1 YouTube video ready to approve' : `${n} YouTube videos ready to approve`),
    eyebrow: 'Waiting for you',
    heading: (n: number) => (n === 1 ? '1 YouTube video ready to approve' : `${n} YouTube videos ready to approve`),
    body: (ws: string) =>
      `Your routine prepared YouTube videos for ${ws}. Nothing is uploaded to YouTube until you approve it: check each one and tap Approve in Antwork.`,
    button: (n: number) => (n === 1 ? 'Approve in Antwork' : 'Approve all in Antwork'),
    each: 'Approve one',
    reviewBody: (ws: string) => `There are YouTube videos waiting in ${ws}. Nothing is uploaded to YouTube until you approve it: check each one in Antwork.`,
    reviewButton: 'Review in Antwork',
    reviewEach: 'Review this one',
    reason: 'You get this email because every YouTube upload from Antwork waits for the channel owner\'s approval.',
  },
  es: {
    subject: (n: number) => (n === 1 ? '1 vídeo de YouTube listo para aprobar' : `${n} vídeos de YouTube listos para aprobar`),
    eyebrow: 'Te esperan',
    heading: (n: number) => (n === 1 ? '1 vídeo de YouTube listo para aprobar' : `${n} vídeos de YouTube listos para aprobar`),
    body: (ws: string) =>
      `Tu rutina preparó vídeos de YouTube para ${ws}. Nada se sube a YouTube hasta que lo apruebes: revisa cada uno y pulsa Aprobar en Antwork.`,
    button: (n: number) => (n === 1 ? 'Aprobar en Antwork' : 'Aprobar todos en Antwork'),
    each: 'Aprobar este',
    reviewBody: (ws: string) => `Hay vídeos de YouTube esperando en ${ws}. Nada se sube a YouTube hasta que lo apruebes: revisa cada uno en Antwork.`,
    reviewButton: 'Revisar en Antwork',
    reviewEach: 'Revisar este',
    reason: 'Recibes este correo porque cada subida a YouTube desde Antwork espera la aprobación del dueño del canal.',
  },
} as const;

const MAX_LISTED = 10;

export function renderYouTubeConsentRequest(data: YouTubeConsentRequestInput): { subject: string; html: string; text: string } {
  const copy = COPY[data.locale];
  const n = data.posts.length;
  const intro = data.oneByOne ? copy.reviewBody : copy.body;
  const button = data.oneByOne ? copy.reviewButton : copy.button(n);
  const each = data.oneByOne ? copy.reviewEach : copy.each;
  const listed = data.posts.slice(0, MAX_LISTED);
  const rows = listed
    .map(
      (p) =>
        // The panel cell sets no font, so each row names its own: without it
        // the titles fell back to the client's serif.
        `<div style="margin:0 0 10px;font-family:${SANS};font-size:14px;line-height:1.5;color:${surfaceColors.ink};"><strong style="font-weight:600;">${escapeHtml(p.title || '(untitled)')}</strong><br />` +
        `<a href="${escapeHtml(p.approveUrl)}" style="color:${surfaceColors.inkSoft};text-decoration:underline;">${each}</a></div>`,
    )
    .join('');
  const body = [
    emailEyebrow(copy.eyebrow),
    emailHeading(copy.heading(n)),
    emailText(intro(`<strong style="font-weight:600;">${escapeHtml(data.workspaceName)}</strong>`)),
    emailPanel(rows),
    emailButton(data.batchUrl, button),
  ].join('\n');
  return {
    subject: copy.subject(n),
    html: emailShell({ preheader: intro(data.workspaceName), body, reason: escapeHtml(copy.reason) }),
    text: [
      copy.heading(n),
      '',
      intro(data.workspaceName),
      '',
      ...listed.map((p) => `${p.title || '(untitled)'}: ${p.approveUrl}`),
      '',
      `${button}: ${data.batchUrl}`,
      '',
      copy.reason,
    ].join('\n'),
  };
}
