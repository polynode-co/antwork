/**
 * The YouTube page's emails to a workspace's owner, sent by
 * `youtube-uploads/notify.ts`: videos waiting for a review, an upload that
 * needs them, and what went up today. None of them approves anything: every
 * button opens the page, where each video gets its own approval.
 */

import { surfaceColors } from '@/lib/colors';
import { emailButton, emailHeading, emailShell, emailText, escapeHtml } from '@/lib/email-layout';
import { formatZonedTime } from '@/lib/youtube-uploads/zoned-time';
import type { UploadProblem } from '@/lib/youtube-uploads/types';

type Locale = 'en' | 'es';
export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

const SANS = "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
/** Videos an email names. The rest are a count. */
export const LISTED = 3;

interface Base {
  locale: Locale;
  timeZone: string;
  /** First name, when known. */
  name: string | null;
  workspaceName: string;
  pageUrl: string;
}

/** `text` after a greeting, or as a sentence of its own when the name is not known. */
const greet = (locale: Locale, name: string | null, text: string) =>
  name ? `${locale === 'es' ? `Hola, ${name}: ` : `Hi ${name}, `}${text}` : text.charAt(0).toUpperCase() + text.slice(1);

/** One video, between hairlines. */
const row = (title: string, line: string, href?: string) => {
  const name = `<strong style="font-weight:600;color:${surfaceColors.ink};">${escapeHtml(title)}</strong>`;
  return (
    `<div style="border-top:1px solid ${surfaceColors.rule};padding:12px 0;font-family:${SANS};font-size:14px;line-height:1.5;color:${surfaceColors.inkSoft};">` +
    `${href ? `<a href="${escapeHtml(href)}" style="color:${surfaceColors.ink};text-decoration:underline;">${name}</a>` : name}<br />${escapeHtml(line)}</div>`
  );
};

interface Parts {
  subject: string;
  preheader: string;
  body: string;
  rows: { title: string; line: string; href?: string }[];
  after?: string;
  button: { label: string; href: string };
  reason: string;
  off?: { label: string; href: string };
}

function render(parts: Parts): RenderedEmail {
  const { subject, preheader, body, rows, after, button, reason, off } = parts;
  return {
    subject,
    html: emailShell({
      preheader,
      body: [
        emailHeading(escapeHtml(subject)),
        emailText(escapeHtml(body)),
        emailButton(button.href, button.label),
        rows.map((r) => row(r.title, r.line, r.href)).join(''),
        after ? `<div style="border-top:1px solid ${surfaceColors.rule};padding-top:16px;">${emailText(escapeHtml(after), { last: true })}</div>` : '',
      ]
        .filter(Boolean)
        .join('\n'),
      reason: escapeHtml(reason),
      ...(off ? { unsubscribe: { href: escapeHtml(off.href), label: off.label } } : {}),
    }),
    text: [
      subject,
      '',
      body,
      '',
      `${button.label}: ${button.href}`,
      '',
      ...rows.map((r) => `${r.title}\n${r.line}${r.href ? `\n${r.href}` : ''}\n`),
      ...(after ? [after, ''] : []),
      reason,
      ...(off ? [`${off.label}: ${off.href}`] : []),
    ].join('\n'),
  };
}

const untitled = (locale: Locale, title: string, fileName: string) => title || fileName || (locale === 'es' ? 'Sin título' : 'Untitled');

export interface ReminderInput extends Base {
  /** How many wait for a review. */
  total: number;
  /** In the page's order. The first `LISTED` are named. */
  videos: { title: string; description: string; fileName: string; suggestedAt: string | null }[];
  offUrl: string;
}

export function renderYouTubeReminder(input: ReminderInput, now = Date.now()): RenderedEmail {
  const { locale, total, timeZone } = input;
  const es = locale === 'es';
  const when = (at: string) => formatZonedTime(at, timeZone, locale);
  const listed = input.videos.slice(0, LISTED);
  const next = input.videos.find((v) => v.suggestedAt && Date.parse(v.suggestedAt) > now)?.suggestedAt;
  const more = total - listed.length;
  // Only said when it is true of every one of them.
  const filled = input.videos.length === total && input.videos.every((v) => v.title && v.description && v.suggestedAt);
  const check = es
    ? total === 1 ? 'revísalo y apruébalo.' : 'revisa cada uno y apruébalo.'
    : total === 1 ? 'check it and approve it.' : 'check each one and approve it.';
  const Check = check.charAt(0).toUpperCase() + check.slice(1);
  const ready = es
    ? total === 1 ? 'el título, la descripción y la hora ya están puestos.' : 'los títulos, las descripciones y las horas ya están puestos.'
    : total === 1 ? 'its title, description and time are filled in.' : 'their titles, descriptions and times are filled in.';
  const planned = next
    ? es
      ? `${total === 1 ? 'Está previsto' : 'El primero está previsto'} para el ${when(next)}.`
      : `${total === 1 ? 'It' : 'The first'} is planned for ${when(next)}.`
    : '';
  const body = `${greet(locale, input.name, filled ? `${ready} ${Check}` : check)}${planned ? ` ${planned}` : ''}`;
  const nothing = es ? 'Nada se sube hasta que lo apruebes.' : 'Nothing is uploaded until you approve it.';
  return render({
    subject: es
      ? total === 1 ? '1 vídeo está listo para YouTube' : `${total} vídeos están listos para YouTube`
      : total === 1 ? '1 video is ready for YouTube' : `${total} videos are ready for YouTube`,
    preheader: greet(locale, null, filled ? `${ready} ${Check}` : `${check} ${nothing}`),
    body,
    rows: listed.map((v) => ({
      title: untitled(locale, v.title, v.fileName),
      line: v.suggestedAt ? when(v.suggestedAt) : es ? 'Sin hora' : 'No time set',
    })),
    after: more > 0 ? `${es ? `Y ${more} más.` : `And ${more} more.`} ${nothing}` : nothing,
    button: { label: es ? 'Revisar mis vídeos' : 'Review my videos', href: input.pageUrl },
    reason: es
      ? `Recibes esto como mucho una vez al día, cuando hay vídeos nuevos esperando en ${input.workspaceName}.`
      : `You get this at most once a day, when new videos are waiting in ${input.workspaceName}.`,
    off: { label: es ? 'Desactivar estos recordatorios' : 'Turn off these reminders', href: input.offUrl },
  });
}

export interface FailureInput extends Base {
  problem: UploadProblem;
  title: string;
  fileName: string;
  scheduledFor: string;
  channelName: string;
  /** Why YouTube refused it, for `edit`. */
  detail: string | null;
  /** Other videos waiting for the same channel, for `reconnect`. */
  alsoWaiting: number;
}

export function renderYouTubeFailure(input: FailureInput): RenderedEmail {
  const { locale, problem, channelName, alsoWaiting } = input;
  const es = locale === 'es';
  const copy: Record<UploadProblem, { subject: string; body: string; button: string }> = es
    ? {
        reconnect: {
          subject: `Vuelve a conectar ${channelName} para subir tus vídeos`,
          body: `YouTube ya no deja que Antwork suba vídeos a ${channelName}. Vuelve a conectar el canal y elige una hora nueva. Tu vídeo, su texto y sus ajustes están guardados como los aprobaste.`,
          button: 'Volver a conectar',
        },
        edit: {
          subject: 'YouTube no aceptó tu vídeo',
          body: `${input.detail ? `${input.detail} ` : ''}Edítalo y apruébalo otra vez.`,
          button: 'Abrir el vídeo',
        },
        retry: {
          subject: 'Tu vídeo no se subió a YouTube',
          body: 'La subida se cortó a medias, así que no se publicó nada. Tu vídeo, su texto y sus ajustes están guardados como los aprobaste.',
          button: 'Intentarlo otra vez',
        },
        limit: {
          subject: 'Tu vídeo sigue sin subirse a YouTube',
          body: 'El límite diario de subidas lo ha frenado durante una semana, así que dejamos de intentarlo. No se publicó nada. Tu vídeo, su texto y sus ajustes están guardados como los aprobaste.',
          button: 'Elegir otra hora',
        },
        check: {
          subject: 'Comprueba si tu vídeo está en YouTube',
          body: 'La subida se cortó justo al final, y YouTube no dice si llegó. Búscalo primero en tu canal. Si no está, súbelo otra vez desde Antwork.',
          button: 'Abrir en Antwork',
        },
      }
    : {
        reconnect: {
          subject: `Reconnect ${channelName} to upload your videos`,
          body: `YouTube no longer lets Antwork upload to ${channelName}. Reconnect the channel, then choose a new time. Your video, its text and its settings are saved as you approved them.`,
          button: 'Reconnect channel',
        },
        edit: {
          subject: 'YouTube did not accept your video',
          body: `${input.detail ? `${input.detail} ` : ''}Edit it and approve it again.`,
          button: 'Open the video',
        },
        retry: {
          subject: 'Your video did not go up on YouTube',
          body: 'The upload broke off halfway, so nothing was published. Your video, its text and its settings are saved as you approved them.',
          button: 'Try again',
        },
        limit: {
          subject: 'Your video is still not on YouTube',
          body: 'The daily upload limit held it back for a week, so we stopped trying. Nothing was published. Your video, its text and its settings are saved as you approved them.',
          button: 'Choose a new time',
        },
        check: {
          subject: 'Check whether your video is on YouTube',
          body: 'The upload broke off at the very end, and YouTube does not say whether it went through. Look for it on your channel first. If it is not there, upload it again from Antwork.',
          button: 'Open in Antwork',
        },
      };
  const { subject, body, button } = copy[problem];
  const planned = formatZonedTime(input.scheduledFor, input.timeZone, locale);
  return render({
    subject,
    preheader: untitled(locale, input.title, input.fileName),
    body,
    rows: [{ title: untitled(locale, input.title, input.fileName), line: es ? `Previsto para el ${planned}` : `Planned for ${planned}` }],
    after:
      problem === 'reconnect' && alsoWaiting > 0
        ? es
          ? alsoWaiting === 1 ? 'Otro vídeo aprobado espera a este canal.' : `Otros ${alsoWaiting} vídeos aprobados esperan a este canal.`
          : alsoWaiting === 1 ? '1 more approved video is waiting for this channel.' : `${alsoWaiting} more approved videos are waiting for this channel.`
        : undefined,
    button: { label: button, href: input.pageUrl },
    reason: es
      ? `Recibes esto porque un vídeo aprobado en ${input.workspaceName} te necesita.`
      : `You get this because an approved video in ${input.workspaceName} needs you.`,
  });
}

export interface SummaryInput extends Base {
  videos: { title: string; fileName: string; url: string; publishedAt: string }[];
  offUrl: string;
}

export function renderYouTubeSummary(input: SummaryInput): RenderedEmail {
  const { locale, videos } = input;
  const es = locale === 'es';
  const n = videos.length;
  return render({
    subject: es
      ? n === 1 ? '1 vídeo se subió a YouTube' : `${n} vídeos se subieron a YouTube`
      : n === 1 ? '1 video went up on YouTube' : `${n} videos went up on YouTube`,
    preheader: untitled(locale, videos[0]?.title ?? '', videos[0]?.fileName ?? ''),
    body: es
      ? `Esto es lo que se subió desde ${input.workspaceName} desde el último resumen.`
      : `This is what went up from ${input.workspaceName} since the last summary.`,
    rows: videos.map((v) => ({ title: untitled(locale, v.title, v.fileName), line: formatZonedTime(v.publishedAt, input.timeZone, locale), href: v.url })),
    button: { label: es ? 'Ver en Antwork' : 'See them in Antwork', href: input.pageUrl },
    reason: es ? 'Un resumen al día, solo si se subió algo.' : 'One summary a day, only when something went up.',
    off: { label: es ? 'Desactivar estos correos' : 'Turn off these emails', href: input.offUrl },
  });
}
