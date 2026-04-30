import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata, featureStructuredData, faqStructuredData, siteConfig } from '@/lib/seo';
import { FeaturePageTemplate } from '@/components/features/feature-page-template';
import { StructuredData } from '@/components/seo/structured-data';

export const revalidate = 3600;

const META = {
  en: {
    title: 'Voice Profiles — Per-Platform Voice Learning | Antwork',
    description: 'Antwork analyzes your top-performing posts on each platform and builds a voice profile. Drafts sound like you, not like generic AI.',
  },
  es: {
    title: 'Voice Profiles — Voz por plataforma aprendida automáticamente | Antwork',
    description: 'Antwork analiza tus posts con mejor rendimiento en cada plataforma y construye un perfil de voz. Los borradores suenan a ti, no a IA genérica.',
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
    ? 'Una voz por cuenta conectada. Aprendida sola.'
    : 'One voice per connected account. Learned automatically.';
  const heroSubtitle = isEs
    ? 'Cada cuenta de redes sociales que conectas tiene su propio perfil de voz. Antwork lee los posts existentes de esa cuenta concreta — no de "la plataforma" en abstracto — y modela tu voz real ahí. Tu LinkedIn personal y tu página de empresa son distintos. Tus dos cuentas de X son distintas. La IA escribe usando el perfil correcto en cada caso.'
    : 'Every social account you connect gets its own voice profile. Antwork reads the existing posts on that specific account — not from "the platform" in the abstract — and models your real voice there. Your personal LinkedIn and your company page are different. Your two X accounts are different. The AI drafts using the right profile in each case.';
  const heroCta = isEs ? 'Empieza gratis' : 'Start free';

  const howItWorksTitle = isEs ? 'Cómo se construye tu voz.' : 'How your voice gets built.';
  const howItWorksSteps = [
    {
      number: 1,
      icon: 'Search' as const,
      title: isEs ? 'Conecta una cuenta' : 'Connect an account',
      description: isEs
        ? 'En cuanto autorizas una cuenta vía OAuth, Antwork lee los posts existentes de esa cuenta concreta y los pasa por Vertex AI para extraer patrones. Cada cuenta que conectes activa su propio análisis.'
        : 'As soon as you authorize an account via OAuth, Antwork reads the existing posts on that specific account and runs them through Vertex AI to extract patterns. Every account you connect triggers its own analysis.',
    },
    {
      number: 2,
      icon: 'PenTool' as const,
      title: isEs ? 'Se construye un perfil por cuenta' : 'A profile is built per account',
      description: isEs
        ? 'Tono, longitud de frase, ganchos típicos, palabras que evitas, emoji o no, capitalización, expresiones internas. Un perfil independiente por cada cuenta — tu LinkedIn personal no se mezcla con tu página de empresa.'
        : 'Tone, sentence length, typical hooks, words you avoid, emoji or not, capitalization, in-jokes. One independent profile per account — your personal LinkedIn doesn\'t bleed into your company page.',
    },
    {
      number: 3,
      icon: 'Wand2' as const,
      title: isEs ? 'Cada draft usa el perfil correcto' : 'Every draft uses the right profile',
      description: isEs
        ? 'Cuando tu IA te pide publicar en una cuenta, Antwork inyecta el perfil de voz de esa cuenta concreta. La voz cambia con la cuenta de destino, no con la plataforma.'
        : 'When your AI asks to post to an account, Antwork injects the voice profile for that specific account. Voice changes with the destination account, not just the platform.',
    },
  ];

  const highlightsTitle = isEs
    ? 'Por qué un perfil por plataforma cambia el resultado.'
    : 'Why one profile per platform changes the output.';
  const highlights = [
    { icon: 'Globe' as const, title: isEs ? 'Una voz por cuenta' : 'One voice per account', description: isEs ? 'Cada cuenta conectada tiene su propio perfil. Tu LinkedIn personal y tu página de empresa son cuentas distintas y suenan distinto.' : 'Each connected account has its own profile. Your personal LinkedIn and your company page are different accounts and they sound different.' },
    { icon: 'BarChart3' as const, title: isEs ? 'Sesgo a lo que funciona' : 'Bias toward what works', description: isEs ? 'Pondera tus posts top — tus ganchos con más impresiones pesan más que tu post medio. La IA aprende de tu mejor versión.' : 'Weights your top posts — your highest-impression hooks count more than your average post. The AI learns from your best self.' },
    { icon: 'RefreshCw' as const, title: isEs ? 'Se actualiza solo' : 'Auto-refreshes', description: isEs ? 'Re-fetch periódico cuando publicas más. Tu voz evoluciona; el perfil también.' : 'Periodic re-fetch as you publish more. Your voice evolves; the profile evolves with it.' },
    { icon: 'Eye' as const, title: isEs ? 'Visible y editable' : 'Visible and editable', description: isEs ? 'Puedes leer el perfil generado, fijar reglas, prohibir palabras concretas, o pegar tus propios ejemplos como referencia.' : 'You can read the generated profile, pin rules, ban specific words, or paste your own samples as reference.' },
    { icon: 'Shield' as const, title: isEs ? 'Filtra tells de IA' : 'Filters AI tells', description: isEs ? 'Em-dashes en exceso, "delve", "in summary", relleno corporativo: todo bloqueado salvo que esté en tu voz original.' : 'Excessive em-dashes, "delve", "in summary", corporate filler: all filtered out unless they\'re in your real voice.' },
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
        { question: '¿Qué pasa si la cuenta que conecto todavía no tiene posts?', answer: 'Sin posts existentes en esa cuenta, no hay perfil de voz que extraer. Tienes dos opciones: pegar 3–5 posts de referencia manualmente, o (si has dado tu web) Antwork usa el ADN de marca como voz inicial. En cuanto empieces a publicar, el perfil de la cuenta toma el relevo.' },
        { question: '¿Necesito proporcionar una web?', answer: 'No es obligatorio. La web es opcional — si la das, Antwork extrae un ADN de marca que sirve como voz por defecto cuando una cuenta nueva todavía no tiene historial. Si no la das, los voice profiles funcionan igual sobre cuentas con posts existentes.' },
        { question: '¿Lo puedo ajustar manualmente?', answer: 'Sí — cada perfil es editable. Puedes añadir reglas ("nunca uses emoji"), pegar 3–5 posts como referencia, o cambiar el tono globalmente.' },
        { question: '¿Mi voz se mezcla con la de otros usuarios?', answer: 'No. Cada cuenta tiene su propio perfil. El modelo no entrena con tus posts; simplemente los lee a la hora de generar drafts y descarta el contexto al terminar.' },
        { question: '¿Cuánto tiempo tarda en construirse?', answer: 'Entre 30 segundos y un par de minutos por cuenta, según el volumen de posts existentes. Es por cuenta — conectar 3 cuentas dispara 3 análisis en paralelo.' },
      ]
    : [
        { question: 'What if the account I connect has no posts yet?', answer: 'With no existing posts on that account, there\'s no voice to extract. Two options: paste 3–5 reference posts manually, or (if you provided a website) Antwork falls back to your Brand DNA as the starting voice. Once you start publishing, the account\'s real profile takes over.' },
        { question: 'Do I need to provide a website?', answer: 'No, it\'s optional. The website is only used to seed an initial Brand DNA, which acts as a default voice when a freshly connected account has no history yet. Skip it and voice profiles still work fine on accounts that already have posts.' },
        { question: 'Can I tweak it manually?', answer: 'Yes — every profile is editable. You can add rules ("never use emoji"), paste 3–5 posts as reference, or shift tone globally.' },
        { question: 'Does my voice mix with other users\' voices?', answer: 'No. Each account has its own profile. The model doesn\'t train on your posts; it just reads them at generation time and discards the context after.' },
        { question: 'How long does it take to build?', answer: 'Between 30 seconds and a couple of minutes per account, depending on the volume of existing posts. It\'s per account — connecting 3 accounts triggers 3 parallel analyses.' },
      ];

  const relatedFeatures = [
    { slug: 'brand-dna', title: isEs ? 'ADN de marca' : 'Brand DNA', description: isEs ? 'Opcional. Voz inicial extraída de tu web cuando la cuenta no tiene aún historial.' : 'Optional. Initial voice extracted from your website when an account has no history yet.', icon: 'Sparkles' as const },
    { slug: 'ai-content', title: isEs ? 'Generación de contenido con IA' : 'AI content generation', description: isEs ? 'Drafts on-brand desde un prompt.' : 'On-brand drafts from a prompt.', icon: 'Wand2' as const },
    { slug: 'connect-your-ai', title: isEs ? 'Conecta tu IA' : 'Connect your AI', description: isEs ? 'Antwork dentro de Claude, ChatGPT, Cursor.' : 'Antwork inside Claude, ChatGPT, Cursor.', icon: 'Bot' as const },
  ];

  const ctaTitle = isEs ? 'Drafts que suenan a ti, no a IA.' : 'Drafts that sound like you, not AI.';
  const ctaDescription = isEs ? 'Sin tarjeta de crédito. El plan gratis sigue gratis.' : 'No credit card. Free plan stays free.';
  const ctaButton = isEs ? 'Empieza gratis' : 'Start free';

  const localePath = locale === 'en' ? '' : `/${locale}`;
  const structuredData = featureStructuredData({
    name: heroTitle,
    description: meta.description,
    url: `${siteConfig.url}${localePath}/features/voice-profiles`,
    locale,
  });
  const faqSchema = faqStructuredData(faqItems);

  return (
    <>
      <FeaturePageTemplate
        heroIcon="BookOpen"
        heroEyebrow={isEs ? 'Voice profiles' : 'Voice profiles'}
        heroTitle={heroTitle}
        heroSubtitle={heroSubtitle}
        heroCta={heroCta}
        howItWorksTitle={howItWorksTitle}
        howItWorksSteps={howItWorksSteps}
        highlightsTitle={highlightsTitle}
        highlights={highlights}
        useCasesTitle={useCasesTitle}
        useCases={useCases}
        faqTitle={faqTitle}
        faqItems={faqItems}
        relatedFeaturesTitle={isEs ? 'Sigue explorando' : 'Keep exploring'}
        relatedFeatures={relatedFeatures}
        ctaTitle={ctaTitle}
        ctaDescription={ctaDescription}
        ctaButton={ctaButton}
      />
      <StructuredData data={structuredData} />
      <StructuredData data={faqSchema} />
    </>
  );
}
