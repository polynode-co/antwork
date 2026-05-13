import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata, featureStructuredData, faqStructuredData, siteConfig } from '@/lib/seo';
import { FeaturePageTemplate } from '@/components/features/feature-page-template';
import { StructuredData } from '@/components/seo/structured-data';
import { InstallPanel } from '@/components/onboarding/install-panel';

export const revalidate = 3600;

const META = {
  en: {
    title: 'Connect Your AI to Antwork — One-Click MCP Install',
    description: 'Install Antwork inside Claude, ChatGPT, Cursor, or any MCP-aware AI in one click. No new tool to learn — your AI talks to social platforms.',
  },
  es: {
    title: 'Conecta tu IA a Antwork — Instalación MCP en un clic',
    description: 'Instala Antwork dentro de Claude, ChatGPT, Cursor o cualquier IA con MCP en un clic. Sin herramienta nueva — tu IA habla con las redes sociales.',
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
    path: '/features/connect-your-ai',
    noIndex: isDev,
  });
}

export default async function ConnectYourAIFeaturePage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const isEs = locale === 'es';
  const meta = META[locale as keyof typeof META] || META.en;

  const heroTitle = isEs
    ? 'Tu IA. Ahora también tu social media manager.'
    : 'Your AI. Now your social media manager.';
  const heroSubtitle = isEs
    ? 'Antwork se instala dentro de Claude, ChatGPT, Cursor, Claude Code y más como un servidor MCP. Pegas la URL, autorizas en un clic, y tu IA habla con LinkedIn, Instagram, X y otras 5 plataformas. No hay panel nuevo, ni pestaña que cambiar.'
    : 'Antwork installs inside Claude, ChatGPT, Cursor, Claude Code and more as an MCP server. Paste the URL, authorize in one click, and your AI talks to LinkedIn, Instagram, X and 5 other platforms. No new dashboard, no tab-switching.';
  const heroCta = isEs ? 'Empieza gratis' : 'Start free';

  const howItWorksTitle = isEs
    ? 'Tres pasos. Cero configuración.'
    : 'Three steps. Zero config.';
  const howItWorksSteps = [
    {
      number: 1,
      icon: 'Search' as const,
      title: isEs ? 'Elige tu IA' : 'Pick your AI',
      description: isEs
        ? 'Funciona con Claude Desktop, Claude Code, ChatGPT, Cursor, Windsurf, VS Code, Gemini CLI y OpenClaw. Si tu IA habla MCP, Antwork se instala.'
        : 'Works with Claude Desktop, Claude Code, ChatGPT, Cursor, Windsurf, VS Code, Gemini CLI and OpenClaw. If your AI speaks MCP, Antwork plugs in.',
    },
    {
      number: 2,
      icon: 'Zap' as const,
      title: isEs ? 'Pega la URL' : 'Paste the URL',
      description: isEs
        ? 'Una URL única para todos los usuarios. Para clientes con deep-link (Cursor, VS Code) es un único clic. Para los demás, copy-paste de la config.'
        : 'A single URL for everyone. For deep-link clients (Cursor, VS Code) it\'s one click. For the rest, paste the config snippet.',
    },
    {
      number: 3,
      icon: 'Shield' as const,
      title: isEs ? 'Autoriza con OAuth' : 'Authorize with OAuth',
      description: isEs
        ? 'La primera tool call abre el flujo OAuth en tu navegador. Aceptas, vuelves a tu IA, y a partir de ahí actúa como tú. Token revocable cuando quieras.'
        : 'The first tool call opens the OAuth flow in your browser. You approve, return to your AI, and from then on it acts as you. Token is revocable any time.',
    },
  ];

  const highlightsTitle = isEs
    ? 'Por qué este flujo gana.'
    : 'Why this flow wins.';
  const highlights = [
    { icon: 'Bot' as const, title: isEs ? 'Sin herramienta nueva' : 'No new tool', description: isEs ? 'Sigues en Claude, ChatGPT, Cursor — el sitio donde ya pasas el día. Antwork es una capacidad más.' : 'You stay in Claude, ChatGPT, Cursor — wherever you already spend the day. Antwork is just another capability.' },
    { icon: 'Globe' as const, title: isEs ? '8 plataformas, 1 prompt' : '8 platforms, 1 prompt', description: isEs ? 'LinkedIn, X, Instagram, Facebook, TikTok, YouTube, Threads, Pinterest. Tu IA elige el destino correcto.' : 'LinkedIn, X, Instagram, Facebook, TikTok, YouTube, Threads, Pinterest. Your AI picks the right target.' },
    { icon: 'Shield' as const, title: isEs ? 'OAuth seguro' : 'OAuth-secured', description: isEs ? 'Cada cliente MCP recibe su propio token tras tu aprobación. Revoca el acceso desde Antwork cuando quieras.' : 'Each MCP client gets its own token after your approval. Revoke access from Antwork at any time.' },
    { icon: 'RefreshCw' as const, title: isEs ? 'Sincronización en vivo' : 'Live sync', description: isEs ? 'Lo que tu IA programa aparece en tu dashboard de Antwork. Lo que cambias en el dashboard llega a tu IA.' : 'What your AI schedules shows up in your Antwork dashboard. What you change in the dashboard reaches your AI.' },
    { icon: 'Wand2' as const, title: isEs ? 'Apto para múltiples IAs' : 'Multi-AI ready', description: isEs ? 'Conecta varias IAs a la misma cuenta. Cada una mantiene su contexto; todas ven el mismo workspace.' : 'Plug multiple AIs into the same account. Each keeps its context; all see the same workspace.' },
    { icon: 'Clock' as const, title: isEs ? '60 segundos de instalación' : '60-second install', description: isEs ? 'De pegar la URL al primer post programado: bajo un minuto en la mayoría de clientes.' : 'From pasting the URL to your first scheduled post: under a minute on most clients.' },
  ];

  const useCasesTitle = isEs ? 'Lo que cambia en tu día a día.' : 'What changes in your day.';
  const useCases = [
    {
      icon: 'PenTool' as const,
      title: isEs ? 'En Claude Desktop' : 'In Claude Desktop',
      description: isEs
        ? '"Toma este post largo y publícalo en LinkedIn programado para mañana a las 9. Genera variantes para X y prográmalas en hilo."'
        : '"Take this long post and publish it on LinkedIn scheduled for tomorrow at 9. Generate variants for X and queue them as a thread."',
    },
    {
      icon: 'Zap' as const,
      title: isEs ? 'En Cursor' : 'In Cursor',
      description: isEs
        ? '"Cuando se cierre este PR, postea en X que la feature ya está en producción — gancho corto, sin emoji."'
        : '"When this PR closes, post to X that the feature shipped — short hook, no emoji."',
    },
    {
      icon: 'MessageSquare' as const,
      title: isEs ? 'En ChatGPT' : 'In ChatGPT',
      description: isEs
        ? '"Haz un recap del podcast de esta semana — formato largo en LinkedIn, hilo en X, 3 captions de IG. Programa todo escalonado."'
        : '"Recap this week\'s podcast — long-form on LinkedIn, X thread, 3 IG captions. Schedule everything staggered."',
    },
    {
      icon: 'CheckCircle' as const,
      title: isEs ? 'En Claude Code' : 'In Claude Code',
      description: isEs
        ? '"Programa un post de hiring para el rol de senior backend cada martes a las 9 durante un mes — un ángulo distinto cada semana."'
        : '"Schedule a hiring post for the senior backend role every Tuesday at 9am for a month — a different angle each week."',
    },
  ];

  const faqTitle = isEs ? 'Preguntas habituales.' : 'Common questions.';
  const faqItems = isEs
    ? [
        { question: '¿Qué es MCP exactamente?', answer: 'Model Context Protocol — un estándar abierto creado por Anthropic para que las IAs hablen con herramientas externas. Antwork es un servidor MCP, lo que significa que cualquier cliente MCP-aware puede usarlo sin integraciones a medida. Para detalles técnicos —scopes OAuth, catálogo de tools, troubleshooting— consulta la documentación del servidor en /docs/mcp.' },
        { question: '¿Mi IA tiene acceso ilimitado a mis cuentas?', answer: 'Solo a las acciones que tú apruebes durante OAuth: publicar, programar, leer analytics. Puedes revocar el token desde Antwork en cualquier momento. Cada cliente MCP que conectas es un token separado y revocable.' },
        { question: '¿Funciona con asistentes de IA personalizados?', answer: 'Sí, si soportan MCP. La spec es abierta — añadir Antwork a un asistente propio se hace con el mismo paquete cliente que usa Claude Desktop.' },
        { question: '¿Qué pasa si cambio de IA?', answer: 'Conecta la nueva. Tu workspace, voz de marca, cuentas conectadas y posts programados siguen ahí. Antwork no vive en tu IA; vive en Antwork. La IA es el cliente.' },
      ]
    : [
        { question: 'What is MCP exactly?', answer: 'Model Context Protocol — an open standard created by Anthropic for AIs to talk to external tools. Antwork is an MCP server, which means any MCP-aware client can use it without bespoke integration work. For technical details — OAuth scopes, the full tool catalog, troubleshooting — see the server reference at /docs/mcp.' },
        { question: 'Does my AI have unlimited access to my accounts?', answer: 'Only the scopes you approve during OAuth: publish, schedule, read analytics. You can revoke the token from Antwork at any time. Each MCP client you connect is a separate, revocable token.' },
        { question: 'Does it work with custom AI assistants?', answer: 'Yes, if they support MCP. The spec is open — wiring Antwork into your own assistant uses the same client package Claude Desktop uses.' },
        { question: 'What if I switch AIs?', answer: 'Connect the new one. Your workspace, brand voice, connected accounts and scheduled posts are still there. Antwork doesn\'t live inside your AI; it lives in Antwork. The AI is the client.' },
      ];

  const relatedFeatures = [
    { slug: 'ai-content', title: isEs ? 'Generación de contenido con IA' : 'AI content generation', description: isEs ? 'Drafts on-brand desde un prompt.' : 'On-brand drafts from a prompt.', icon: 'Wand2' as const },
    { slug: 'brand-dna', title: isEs ? 'ADN de marca' : 'Brand DNA', description: isEs ? 'Opcional. Voz de marca extraída de tu web en 30s.' : 'Optional. Brand voice extracted from your site in 30s.', icon: 'Sparkles' as const },
    { slug: 'voice-profiles', title: isEs ? 'Voice profiles' : 'Voice profiles', description: isEs ? 'Una voz por cuenta conectada, aprendida sola.' : 'One voice per connected account, learned automatically.', icon: 'BookOpen' as const },
  ];

  const ctaTitle = isEs ? 'Conecta tu IA. Pública desde donde ya trabajas.' : 'Connect your AI. Post from where you already work.';
  const ctaDescription = isEs ? 'Sin tarjeta de crédito. El plan gratis sigue gratis. OAuth en un clic.' : 'No credit card. Free plan stays free. OAuth in one click.';
  const ctaButton = isEs ? 'Empieza gratis' : 'Start free';

  const localePath = locale === 'en' ? '' : `/${locale}`;
  const structuredData = featureStructuredData({
    name: heroTitle,
    description: meta.description,
    url: `${siteConfig.url}${localePath}/features/connect-your-ai`,
    locale,
  });
  const faqSchema = faqStructuredData(faqItems);

  return (
    <>
      <FeaturePageTemplate
        heroIcon="Bot"
        heroEyebrow={isEs ? 'Conecta tu IA' : 'Connect your AI'}
        heroTitle={heroTitle}
        heroSubtitle={heroSubtitle}
        heroCta={heroCta}
        installEyebrow={isEs ? 'Instala ahora' : 'Install now'}
        installTitle={isEs ? 'Elige tu IA y conéctala en un clic.' : 'Pick your AI and connect it in one click.'}
        installSubtitle={isEs ? 'Cualquier cliente compatible con MCP funciona. Si no ves el tuyo, copia la URL — sirve para todos.' : 'Any MCP-compatible client works. If you don\'t see yours, copy the URL — it works for all of them.'}
        installSlot={<InstallPanel mode="public" hideHeader />}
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
