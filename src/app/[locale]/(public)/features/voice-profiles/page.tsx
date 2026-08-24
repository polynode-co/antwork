import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata, featureStructuredData, faqStructuredData, siteConfig } from '@/lib/seo';
import { VoiceProfilesFeature } from '@/components/features/pages/voice-profiles-feature';
import { StructuredData } from '@/components/seo/structured-data';

export const revalidate = 3600;

const META = {
  en: {
    title: 'Voice Profiles — Per-Account Voice | Antwork',
    description: 'Antwork hands your AI the recent posts from the account you are writing for, with how each performed. Drafts sound like that account, not like generic AI.',
  },
  es: {
    title: 'Voice Profiles — Voz por Cuenta | Antwork',
    description: 'Antwork entrega a tu IA los posts recientes de la cuenta para la que escribes, con lo que rindió cada uno. Los borradores suenan a esa cuenta, no a IA genérica.',
  },
};

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  setRequestLocale(locale);
  const meta = META[locale as keyof typeof META] || META.en;
  const isDev = process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development';
  return generatePageMetadata({
    locale,
    title: meta.title,
    description: meta.description,
    type: 'feature',
    path: '/features/voice-profiles',
    noIndex: isDev,
  });
}

export default async function VoiceProfilesFeaturePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const isEs = locale === 'es';
  const meta = META[locale as keyof typeof META] || META.en;

  const heroTitle = isEs
    ? 'Una voz por cuenta. Leída de lo que ya has publicado ahí.'
    : 'One voice per account. Read from what you already posted there.';
  const heroSubtitle = isEs
    ? 'Cuando pides un borrador, Antwork entrega a tu IA los posts recientes de esa cuenta concreta — no de "la plataforma" en abstracto — con lo que rindió cada uno. Tu IA lee cómo escribes ahí y escribe igual. Tu LinkedIn personal y tu página de empresa son cuentas distintas y suenan distinto.'
    : 'When you ask for a draft, Antwork hands your AI the recent posts from that specific account — not from "the platform" in the abstract — along with how each one performed. Your AI reads how you write there and writes like that. Your personal LinkedIn and your company page are different accounts and they sound different.';
  const heroCta = isEs ? 'Empieza gratis' : 'Start free';

  const howItWorksTitle = isEs ? 'Cómo se construye tu voz.' : 'How your voice gets built.';
  const howItWorksSteps = [
    {
      number: 1,
      icon: 'Search' as const,
      title: isEs ? 'Conecta una cuenta' : 'Connect an account',
      description: isEs
        ? 'Autorizas la cuenta por OAuth una vez. No hay nada que esperar ni ningún análisis que se ejecute: la voz se lee en el momento de escribir, con lo que haya publicado en esa cuenta ese día.'
        : 'You authorize the account once over OAuth. There is nothing to wait for and no analysis job to run — the voice is read at drafting time, from whatever that account has published by then.',
    },
    {
      number: 2,
      icon: 'PenTool' as const,
      title: isEs ? 'Tu IA lee esa cuenta' : 'Your AI reads that account',
      description: isEs
        ? 'Al pedir un borrador, Antwork entrega hasta 15 posts recientes de esa cuenta con sus métricas. Tono, longitud de frase, ganchos, emoji o no, cómo abres y cierras: tu IA lo saca de ahí, no de un resumen.'
        : 'When you ask for a draft, Antwork hands over up to 15 recent posts from that account with their metrics. Tone, sentence length, hooks, emoji or not, how you open and close — your AI takes it from the posts themselves, not from a summary of them.',
    },
    {
      number: 3,
      icon: 'Wand2' as const,
      title: isEs ? 'Cada borrador usa la cuenta correcta' : 'Every draft uses the right account',
      description: isEs
        ? 'La voz cambia con la cuenta de destino, no con la plataforma. Dos cuentas de LinkedIn en el mismo espacio de trabajo se leen por separado, cada una con su propio historial.'
        : 'Voice changes with the destination account, not just the platform. Two LinkedIn accounts in the same workspace are read separately, each from its own history.',
    },
  ];

  const highlightsTitle = isEs
    ? 'Por qué leer la cuenta cambia el resultado.'
    : 'Why reading the account changes the output.';
  const highlights = [
    { icon: 'Globe' as const, title: isEs ? 'Una voz por cuenta' : 'One voice per account', description: isEs ? 'Cada cuenta conectada tiene su propio perfil. Tu LinkedIn personal y tu página de empresa son cuentas distintas y suenan distinto.' : 'Each connected account has its own profile. Your personal LinkedIn and your company page are different accounts and they sound different.' },
    { icon: 'BarChart3' as const, title: isEs ? 'Con las métricas al lado' : 'Performance comes with it', description: isEs ? 'Cada post llega con sus métricas, así que tu IA puede fijarse más en los que funcionaron que en el post medio.' : 'Every post arrives with its engagement metrics, so your AI can lean on the ones that actually worked rather than your average post.' },
    { icon: 'RefreshCw' as const, title: isEs ? 'Siempre al día' : 'Always current', description: isEs ? 'No hay perfil guardado que se quede viejo. Se lee en el momento, así que tu voz de hoy es la que se usa hoy.' : 'There is no saved profile to go stale. It is read at drafting time, so the voice used today is the one you write in today.' },
    { icon: 'Eye' as const, title: isEs ? 'Puedes dirigirlo' : 'You can steer it', description: isEs ? 'Es una conversación con tu IA: dile "menos formal", "sin emoji", o pégale tres posts de referencia y los usará en ese borrador.' : 'It is a conversation with your AI: say "less formal", "no emoji", or paste three reference posts and it will use them for that draft.' },
    { icon: 'Shield' as const, title: isEs ? 'Sin voz genérica' : 'No house voice', description: isEs ? 'Antwork no impone un tono propio ni reescribe lo que tu IA produce. El único modelo de tu voz son tus propios posts.' : 'Antwork imposes no tone of its own and never rewrites what your AI produces. The only model of your voice is your own posts.' },
    { icon: 'Users' as const, title: isEs ? 'Multi-cuenta' : 'Multi-account', description: isEs ? '¿Varias cuentas en la misma plataforma? Cada cuenta tiene su perfil. Lo que aprende una no contamina a otra.' : 'Multiple accounts on the same platform? Each account has its own profile. What one learns doesn\'t leak into another.' },
  ];

  const useCasesTitle = isEs ? 'Lo que verás en práctica.' : 'What you\'ll notice in practice.';
  const useCases = [
    {
      icon: 'PenTool' as const,
      title: isEs ? 'Tu LinkedIn ya no suena igual que el de tu cofounder' : 'Your LinkedIn stops sounding like your cofounder\'s',
      description: isEs
        ? 'Si los dos pedís a la misma IA un post sobre el mismo lanzamiento, salen drafts distintos: el tuyo con tus ganchos, el suyo con los suyos.'
        : 'If both of you ask the same AI for a post about the same launch, you get different drafts: yours with your hooks, theirs with theirs.',
      beforeAfter: {
        before: isEs ? '"Estamos emocionados de anunciar..."' : '"We are thrilled to announce..."',
        after: isEs ? '"Tres meses sin dormir y por fin podemos enseñarlo."' : '"Three months of no sleep and we can finally show it."',
      },
    },
    {
      icon: 'Hash' as const,
      title: isEs ? 'Tus tweets ya no parecen LinkedIn comprimido' : 'Your tweets stop reading like compressed LinkedIn',
      description: isEs
        ? 'El perfil de X usa tu cadencia real en X — ganchos cortos, primera línea contraria, sin corporate.'
        : 'The X profile uses your actual X cadence — short hooks, contrarian first line, no corporate.',
    },
    {
      icon: 'MessageSquare' as const,
      title: isEs ? 'Threads suena casual de verdad' : 'Threads actually sounds casual',
      description: isEs
        ? 'Si tu Threads es lower-case y conversational, las drafts también lo son. Sin "🚀 Excited to share..."'
        : 'If your Threads is lower-case and conversational, drafts match. None of that "🚀 Excited to share..."',
    },
    {
      icon: 'Calendar' as const,
      title: isEs ? 'Cross-posting con voz nativa' : 'Cross-posting with native voice',
      description: isEs
        ? 'Pide "publica esto en LinkedIn, X y Threads". Antwork adapta el mismo mensaje a tres voces tuyas distintas, no a una.'
        : 'Ask "post this to LinkedIn, X, and Threads". Antwork adapts the same message into three different voices of yours — not one.',
    },
  ];

  const faqTitle = isEs ? 'Lo que la gente pregunta.' : 'What people ask.';
  const faqItems = isEs
    ? [
        { question: '¿Qué pasa si la cuenta que conecto todavía no tiene posts?', answer: 'Entonces no hay nada que imitar, y tu IA te lo dirá en vez de inventarse una voz. Pégale 3–5 posts de referencia en el chat, o dile el tono que quieres, y escribirá con eso.' },
        { question: '¿Lo puedo ajustar?', answer: 'Sí, hablando con tu IA. Dile "menos formal", "sin emoji" o "usa estos tres posts como referencia" y lo aplica a ese borrador. No hay un perfil guardado que editar en la web.' },
        { question: '¿Mi voz se mezcla con la de otros usuarios?', answer: 'No. Cada cuenta se lee por separado, y solo en el momento de escribir. El modelo no entrena con tus posts: los lee para ese borrador y descarta el contexto al terminar.' },
        { question: '¿Cuánto tarda?', answer: 'Nada que esperar. No hay ningún análisis en segundo plano: los posts se recuperan cuando pides el borrador, en la misma llamada.' },
        { question: '¿Y LinkedIn personal?', answer: 'LinkedIn no deja que una cuenta personal lea sus propios posts por API. Ahí Antwork usa lo que hayas publicado a esa cuenta a través de Antwork — señal parcial, pero es la que hay, y tu IA te avisa de la diferencia.' },
      ]
    : [
        { question: 'What if the account I connect has no posts yet?', answer: 'Then there is nothing to imitate, and your AI will say so rather than invent a voice. Paste 3–5 reference posts into the chat, or tell it the tone you want, and it will write from that.' },
        { question: 'Can I tweak it?', answer: 'Yes, by talking to your AI. Say "less formal", "no emoji", or "use these three posts as reference" and it applies to that draft. There is no saved profile to edit in the web app.' },
        { question: 'Does my voice mix with other users\' voices?', answer: 'No. Each account is read separately, and only at drafting time. The model doesn\'t train on your posts — it reads them for that draft and discards the context after.' },
        { question: 'How long does it take?', answer: 'Nothing to wait for. There is no background analysis: the posts are fetched when you ask for the draft, in the same call.' },
        { question: 'What about personal LinkedIn?', answer: 'LinkedIn does not let a personal account read its own posts back over the API. There, Antwork uses what you have published to that account through Antwork instead — partial signal, but it is what exists, and your AI will tell you the difference.' },
      ];

  const relatedFeatures = [
    { slug: 'workspaces', title: isEs ? 'Espacios de trabajo' : 'Workspaces', description: isEs ? 'Una voz por cuenta, en cada espacio.' : 'One voice per account, in every workspace.', icon: 'FolderOpen' as const },
    { slug: 'ai-content', title: isEs ? 'Generación de contenido con IA' : 'AI content generation', description: isEs ? 'Drafts on-brand desde un prompt.' : 'On-brand drafts from a prompt.', icon: 'Wand2' as const },
    { slug: 'analytics', title: isEs ? 'Analíticas' : 'Analytics', description: isEs ? 'Lo que funcionó alimenta la voz.' : 'What worked feeds the voice.', icon: 'BarChart3' as const },
  ];

  const ctaTitle = isEs ? 'Drafts que suenan a ti, no a IA.' : 'Drafts that sound like you, not AI.';
  const ctaDescription = isEs ? 'Sin tarjeta de crédito. El plan gratis sigue gratis.' : 'No credit card. Free plan stays free.';
  const ctaButton = isEs ? 'Empieza gratis' : 'Start free';

  const localePath = locale === 'en' ? '' : `/${locale}`;
  const structuredData = [
    featureStructuredData({
      name: heroTitle,
      description: meta.description,
      url: `${siteConfig.url}${localePath}/features/voice-profiles`,
      locale,
    }),
    faqStructuredData(faqItems),
  ];

  return (
    <>
      <VoiceProfilesFeature
        locale={locale}
        hero={{ title: heroTitle, subtitle: heroSubtitle, cta: heroCta }}
        howItWorks={{ title: howItWorksTitle, steps: howItWorksSteps }}
        highlights={{ title: highlightsTitle, items: highlights }}
        useCases={{ title: useCasesTitle, cases: useCases }}
        faq={{ title: faqTitle, items: faqItems }}
        related={{ title: isEs ? 'Relacionado' : 'Related', features: relatedFeatures }}
        cta={{ title: ctaTitle, description: ctaDescription, button: ctaButton }}
      />
      <StructuredData data={structuredData} />
    </>
  );
}
