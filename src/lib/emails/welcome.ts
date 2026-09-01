/**
 * The welcome email, in both locales.
 *
 * The copy is unchanged from the `welcome-email-{en,es}.html` templates this
 * replaces — only its shape is. Those files were one `white-space:pre-line`
 * div, so the three steps and the eight client links were prose that happened
 * to contain newlines. Here the steps are a panel and the links are a row,
 * which is what they already are on the site.
 *
 * In TypeScript rather than a template file because the markup comes from
 * `email-layout`: a template file would have to restate every inline style, and
 * would drift the first time a colour moved.
 */

import {
  emailPanel,
  emailShell,
  emailSignature,
  emailText,
  emailMonoLabel,
  escapeHtml,
} from '@/lib/email-layout';
import { surfaceColors } from '@/lib/colors';

const { ink, inkSoft, rule, ruleStrong } = surfaceColors;

const SANS =
  "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

/** The eight clients the site has an `/automate/<slug>` page for. */
const CLIENTS: Array<{ slug: string; label: string }> = [
  { slug: 'claude-code', label: 'Claude Code' },
  { slug: 'claude-desktop', label: 'Claude Desktop' },
  { slug: 'cursor', label: 'Cursor' },
  { slug: 'windsurf', label: 'Windsurf' },
  { slug: 'vscode', label: 'VS Code' },
  { slug: 'chatgpt', label: 'ChatGPT' },
  { slug: 'gemini-cli', label: 'Gemini CLI' },
  { slug: 'openclaw', label: 'OpenClaw' },
];

interface WelcomeCopy {
  subject: string;
  preheader: string;
  greeting: (name: string) => string;
  intro: string;
  pitch: string;
  stepsLabel: string;
  steps: [string, string, string];
  noCurve: string;
  connectLabel: string;
  reply: string;
}

const COPY: Record<'en' | 'es', WelcomeCopy> = {
  en: {
    subject: 'welcome to antwork',
    preheader: 'Connect Antwork to your AI and it can publish, schedule and analyze your posts.',
    greeting: (name) => `Hey ${name},`,
    intro: 'Thanks for signing up for Antwork.',
    pitch:
      'Antwork is an MCP server. You connect it to Claude, Cursor, ChatGPT, or any MCP client, and your AI gets the power to publish, schedule, and analyze posts across all your social platforms.',
    stepsLabel: "Here's how to get started",
    steps: [
      'Connect your social accounts',
      'Add Antwork as an MCP server in your AI tool',
      'Ask your AI to create and publish a post',
    ],
    noCurve: 'That’s it. No learning curve.',
    connectLabel: 'Connect your favorite AI',
    reply: 'If you have questions or feedback, just reply to this email. I read every one.',
  },
  es: {
    subject: 'bienvenido a antwork',
    preheader: 'Conecta Antwork a tu IA y podrá publicar, programar y analizar tus posts.',
    greeting: (name) => `Hey ${name},`,
    intro: 'Gracias por registrarte en Antwork.',
    pitch:
      'Antwork es un servidor MCP. Lo conectas a Claude, Cursor, ChatGPT o cualquier cliente MCP, y tu IA obtiene el poder de publicar, programar y analizar posts en todas tus redes sociales.',
    stepsLabel: 'Cómo empezar',
    steps: [
      'Conecta tus cuentas de redes sociales',
      'Añade Antwork como servidor MCP en tu herramienta de IA',
      'Pide a tu IA que cree y publique un post',
    ],
    noCurve: 'Eso es todo. Sin curva de aprendizaje.',
    connectLabel: 'Conecta tu IA favorita',
    reply: 'Si tienes preguntas o feedback, solo responde a este email. Leo todos.',
  },
};

/** A numbered step: flame ordinal, then the instruction. */
function step(index: number, text: string): string {
  const last = index === 2;
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 ${last ? '0' : '10px'};">
  <tr>
    <td width="24" valign="top" style="font-family:${SANS};font-size:13px;font-weight:600;color:${ink};">${index + 1}.</td>
    <td style="font-family:${SANS};font-size:14px;line-height:1.5;color:${inkSoft};">${text}</td>
  </tr>
</table>`;
}

/** The client row, wrapping on narrow screens because it is inline text. */
function clientLinks(locale: 'en' | 'es'): string {
  const prefix = locale === 'es' ? 'https://antwork.io/es/automate' : 'https://antwork.io/automate';
  const links = CLIENTS.map(
    (client) =>
      `<a href="${prefix}/${client.slug}" style="font-family:${SANS};font-size:13px;font-weight:500;color:${ink};text-decoration:none;border-bottom:1px solid ${ruleStrong};white-space:nowrap;">${client.label}</a>`,
  ).join(
    `<span style="font-family:${SANS};font-size:13px;color:${rule};padding:0 8px;">·</span>`,
  );
  return `<p style="margin:0;line-height:2.1;">${links}</p>`;
}

export interface WelcomeEmailContent {
  subject: string;
  html: string;
}

export function renderWelcomeEmail(locale: 'en' | 'es', displayName: string): WelcomeEmailContent {
  const copy = COPY[locale];
  const name = escapeHtml(displayName);

  const body = [
    emailText(copy.greeting(name)),
    emailText(copy.intro),
    emailText(copy.pitch),
    emailPanel(copy.steps.map((text, index) => step(index, text)).join(''), {
      label: copy.stepsLabel,
    }),
    emailText(copy.noCurve),
    `<div style="margin:0 0 8px;">${emailMonoLabel(copy.connectLabel)}</div>`,
    clientLinks(locale),
    `<div style="height:24px;line-height:24px;font-size:0;">&nbsp;</div>`,
    emailText(copy.reply, { last: true }),
    emailSignature(),
  ].join('\n');

  return {
    subject: copy.subject,
    html: emailShell({ preheader: copy.preheader, body }),
  };
}
