/**
 * Copy for the landing (antwork.pen "Landing v4 — Proposal"). Each choice traces to a row on the "Landing v4 —
 * Evidence" board; the ones that shape this file:
 *
 * - The price sits beside the button, so a reader sees it without scrolling
 *   to the pricing section.
 * - "AI social media manager" is the phrase in the headline: 720 Google and
 *   104 AI searches a month (DataForSEO US, 2026-10-07), and what Antwork is.
 *
 * Same rules as the socials copy: numbers are tokens filled from code, and
 * the AI helps; it never "writes for you".
 */
import type { L } from '@/components/socials/socials-content'

export const LANDING_V4 = {
  awardAlt: { en: 'Uneed Product of the Day: 1st place winner', es: 'Uneed Producto del Día: primer puesto' },
  h1: {
    en: 'The AI social media manager that lives in ChatGPT and Claude.',
    es: 'El gestor de redes sociales con IA que vive en ChatGPT y Claude.',
  },
  lede: {
    en: "Ask your AI for this week's posts. It drafts one for each account, starting from what that account already posts. You approve, and they go out to LinkedIn, Instagram, X, TikTok and four more networks on schedule.",
    es: 'Pídele a tu IA los posts de esta semana. Prepara uno para cada cuenta, partiendo de lo que esa cuenta ya publica. Tú apruebas y salen en LinkedIn, Instagram, X, TikTok y cuatro redes más, a su hora.',
  },
  start: { en: 'Start free', es: 'Empieza gratis' },
  price: {
    en: 'Free for {free} accounts · Builder ${builderPrice} a month · {trial} days of Builder, no card',
    es: 'Gratis para {free} cuentas · Builder {builderPrice} $ al mes · {trial} días de Builder, sin tarjeta',
  },
  worksIn: { en: 'Works in', es: 'Funciona en' },
  publishesTo: { en: 'Publishes to', es: 'Publica en' },
  howTitle: { en: 'From a sentence to a scheduled week.', es: 'De una frase a una semana programada.' },
  howSub: {
    en: 'No new app to learn. It works inside ChatGPT, Claude or the Antwork app.',
    es: 'Sin otra app que aprender. Funciona dentro de ChatGPT, Claude o la app de Antwork.',
  },
  noCard: { en: '{free} accounts free · no card', es: '{free} cuentas gratis · sin tarjeta' },
  faqTitle: { en: 'Questions before you connect', es: 'Preguntas antes de conectar' },
  faq: [
    {
      q: { en: 'What is an AI social media manager?', es: '¿Qué es un gestor de redes sociales con IA?' },
      a: {
        en: 'A tool your AI assistant uses to draft, schedule and publish your posts. Antwork connects to ChatGPT, Claude and other AI apps, so you plan a week of posts in the chat you already use, and approve each one before it goes out.',
        es: 'Una herramienta que tu asistente de IA usa para preparar, programar y publicar tus posts. Antwork se conecta a ChatGPT, Claude y otras apps de IA, así planificas una semana de posts en el chat que ya usas y apruebas cada uno antes de que salga.',
      },
    },
    {
      q: { en: 'Which AI tools does it work with?', es: '¿Con qué herramientas de IA funciona?' },
      a: {
        en: 'Claude, ChatGPT, Claude Code, Cursor, VS Code, Windsurf, Gemini CLI and OpenClaw, plus any app that supports MCP. There is also a web app if you would rather write posts yourself.',
        es: 'Claude, ChatGPT, Claude Code, Cursor, VS Code, Windsurf, Gemini CLI y OpenClaw, y cualquier app compatible con MCP. También hay una app web si prefieres escribir tú los posts.',
      },
    },
    {
      q: { en: 'Can it schedule and publish automatically?', es: '¿Puede programar y publicar automáticamente?' },
      a: {
        en: 'Yes. Approved posts publish at the time you pick, up to {days} days ahead, from our servers, even with your laptop closed. Nothing goes out without your approval.',
        es: 'Sí. Los posts aprobados se publican a la hora que elijas, hasta {days} días vista, desde nuestros servidores, aunque cierres el portátil. No sale nada sin tu aprobación.',
      },
    },
    {
      q: { en: 'Is it free?', es: '¿Es gratis?' },
      a: {
        en: 'Yes, the Free plan covers {free} connected accounts and {posts} posts a month, with no card. Builder is ${builderPrice} a month for {builder} accounts, unlimited posts and analytics, and every new account starts with {trial} days of Builder.',
        es: 'Sí, el plan Gratis incluye {free} cuentas conectadas y {posts} posts al mes, sin tarjeta. Builder cuesta {builderPrice} $ al mes, con {builder} cuentas, posts ilimitados y analíticas, y cada cuenta nueva empieza con {trial} días de Builder.',
      },
    },
    {
      q: { en: 'Does Antwork write the posts for me?', es: '¿Antwork escribe los posts por mí?' },
      a: {
        en: 'Your AI helps with ideas and a first draft in the voice of your recent posts. You edit and approve; nothing is published without your OK.',
        es: 'Tu IA te ayuda con ideas y un primer borrador con el tono de tus últimos posts. Tú editas y apruebas; no se publica nada sin tu visto bueno.',
      },
    },
  ] as { q: L; a: L }[],
  final: {
    headline: { en: 'Your next week of posts is one message away.', es: 'Tu próxima semana de posts está a un mensaje.' },
    sub: { en: 'Connect your accounts, tell your AI what is coming up, approve the week.', es: 'Conecta tus cuentas, cuéntale a tu IA qué viene y aprueba la semana.' },
  },
}
