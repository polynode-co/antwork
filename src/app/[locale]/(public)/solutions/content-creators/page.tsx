import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata, faqStructuredData, breadcrumbStructuredData, siteConfig } from '@/lib/seo';
import { ContentCreatorsSolution } from '@/components/solutions/pages/content-creators-solution';
import { StructuredData } from '@/components/seo/structured-data';

export const revalidate = 3600;

const META = {
  en: {
    title: 'Content creator tools for social media | Antwork',
    description:
      'Turn one video into a week of posts that still sound like you. Antwork learns your voice from what you have already published, not from a prompt.',
    keywords:
      'content creator tools, repurpose content for social media, ai tools for creators, content repurposing tool, social media tools for creators',
  },
  es: {
    title: 'Herramientas para creadores de contenido | Antwork',
    description:
      'Convierte un vídeo en una semana de posts que siguen sonando a ti. Antwork aprende tu voz de lo que ya has publicado, no de un prompt.',
    keywords:
      'herramientas para creadores de contenido, reutilizar contenido redes sociales, ia para creadores, herramientas creadores redes sociales',
  },
};

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  setRequestLocale(locale);
  const m = META[locale === 'es' ? 'es' : 'en'];
  const isDev = process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development';
  return generatePageMetadata({
    locale,
    title: m.title,
    description: m.description,
    type: 'solution',
    path: '/solutions/content-creators',
    keywords: m.keywords.split(', '),
    noIndex: isDev,
  });
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const isEs = locale === 'es';
  const c = CONTENT[isEs ? 'es' : 'en'];
  const localePath = isEs ? '/es' : '';
  const pageUrl = `${siteConfig.url}${localePath}/solutions/content-creators`;

  return (
    <>
      <ContentCreatorsSolution
        locale={locale}
        eyebrow={c.eyebrow}
        hero={c.hero}
        fan={c.fan}
        voice={c.voice}
        repurpose={c.repurpose}
        reclaim={c.reclaim}
        faq={c.faq}
        related={c.related}
        cta={c.cta}
      />
      <StructuredData
        data={[
          breadcrumbStructuredData([
            { name: isEs ? 'Inicio' : 'Home', url: `${siteConfig.url}${localePath}` },
            { name: isEs ? 'Creadores' : 'Creators', url: pageUrl },
          ]),
          faqStructuredData(c.faq.items),
        ]}
      />
    </>
  );
}

const CONTENT = {
  en: {
    eyebrow: 'Creators',
    hero: {
      title: 'The brand is you. It should still sound like you.',
      subtitle:
        'You already made the thing. Turning it into a week of posts is not creative work, it is admin — and it is the part that quietly eats the day you were going to spend making the next one.',
      cta: 'Start free',
    },
    fan: {
      label: 'One upload, one week',
      sourceLabel: 'What you already made',
      sourceTitle: 'How I edit a 40-minute video in 3 hours',
      outputs: [
        { platform: 'linkedin' as const, shape: 'The workflow, written out as a process post' },
        { platform: 'x' as const, shape: 'The one counterintuitive bit, as a hook' },
        { platform: 'instagram' as const, shape: 'Caption for the three-shot carousel' },
        { platform: 'tiktok' as const, shape: 'The 40-second cut, with its own hook' },
      ],
      note: 'Four different shapes, not the same sentence pasted four times. Each platform gets the version that belongs there.',
    },
    voice: {
      title: 'The only question that matters',
      subtitle:
        'Every creator asks this before anything else, so here it is before the feature list: does it still sound like me, or does it sound like AI wrote it?',
      genericLabel: 'Generic AI',
      genericText:
        '🚀 Excited to share my latest video on video editing! Editing can be time-consuming, but with the right workflow you can dramatically improve your efficiency. Check it out and let me know your thoughts! #contentcreator #videoediting',
      yoursLabel: 'Your voice',
      yoursText:
        'I used to spend eight hours on a 40-minute video. Now it is three, and the thing that changed was not the software. It was cutting on paper before I ever opened the timeline.',
      traits: ['first person', 'no emoji', 'specific numbers', 'short sentences', 'no hashtags'],
    },
    repurpose: {
      title: 'One idea, a week of posts',
      subtitle: 'The source is something you already published. Nothing here asks you to make more.',
      steps: [
        {
          title: 'Point it at the thing you made',
          description:
            'A video, a newsletter, a long post. Whatever already exists and already has your thinking in it.',
        },
        {
          title: 'It pulls out the separate ideas',
          description:
            'A good forty-minute video is not one post. It is five or six, and most of them never get written because finding them is tedious.',
        },
        {
          title: 'Each one gets platform-shaped',
          description:
            'A hook for X, a process post for LinkedIn, a caption for the carousel. Same idea, genuinely different writing.',
        },
        {
          title: 'The week queues itself',
          description:
            'Spread across days rather than dumped in an afternoon, so one upload stops being one spike and then silence.',
        },
      ],
    },
    reclaim: {
      title: 'What you stop doing',
      items: [
        {
          title: 'Rewriting the same idea five times',
          description:
            'The tax on being on five platforms is that each one wants a different shape. That is the part worth handing off, not the ideas.',
        },
        {
          title: 'Posting everywhere at once',
          description:
            'Everything landing at 6pm Sunday because that is when you had time is not a strategy. Queue it and it looks deliberate.',
        },
        {
          title: 'Going quiet between uploads',
          description:
            'The gap between things you make is where an audience drifts. One upload can cover it without you making anything extra.',
        },
        {
          title: 'Sounding like a brand account',
          description:
            'The reason people follow you is that you do not sound like a company. Anything that flattens that is worse than posting less.',
        },
      ],
    },
    faq: {
      title: 'Before you try it',
      items: [
        {
          question: 'Will my audience be able to tell it is AI?',
          answer:
            'That depends entirely on whether it writes from your voice or from the average of the internet. Before drafting, your AI reads posts you have actually published through Antwork, so the reference is you rather than a generic creator. You still read them before they go out, and you should.',
        },
        {
          question: 'Do I have to describe my voice in a prompt every time?',
          answer:
            'No. That is the thing this replaces. The voice is derived once from your published posts and re-used automatically, and it refreshes as what you post changes.',
        },
        {
          question: 'Does it publish without me seeing it?',
          answer:
            'No. Drafting and publishing are separate steps. A post stays a draft until you schedule or publish it, and a scheduled post can be pulled back before it goes.',
        },
        {
          question: 'Which platforms does it cover?',
          answer:
            'LinkedIn, X, Instagram, Facebook, TikTok, YouTube, Threads and Pinterest. Each post targets one account, so a LinkedIn version and an X version are genuinely separate posts rather than one text mirrored everywhere.',
        },
        {
          question: 'I am a solo creator. Is the free plan enough?',
          answer:
            'Two connected accounts and twenty posts a month, no card. If you are on two platforms and posting a few times a week, that is a real month rather than a trial.',
        },
      ],
    },
    related: {
      title: 'Read next',
      items: [
        {
          href: '/features/voice-profiles',
          title: 'Voice profiles',
          description: 'How your voice gets learned from published posts instead of described in a prompt.',
        },
        {
          href: '/features/ai-content',
          title: 'AI drafting',
          description: 'One sentence in, a finished post out, in the chat you already use.',
        },
        {
          href: '/solutions/businesses',
          title: 'For businesses',
          description: 'Posting for a company rather than as yourself? Different problem, different page.',
        },
      ],
    },
    cta: {
      title: 'Turn your last upload into next week',
      description: 'Two accounts and twenty posts a month, free, no card. Start with something you have already published.',
      button: 'Start free',
    },
  },
  es: {
    eyebrow: 'Creadores',
    hero: {
      title: 'La marca eres tú. Debería seguir sonando a ti.',
      subtitle:
        'La pieza ya la has hecho. Convertirla en una semana de posts no es trabajo creativo, es administración — y es justo la parte que se come el día que ibas a dedicar a hacer la siguiente.',
      cta: 'Empieza gratis',
    },
    fan: {
      label: 'Una pieza, una semana',
      sourceLabel: 'Lo que ya has hecho',
      sourceTitle: 'Cómo edito un vídeo de 40 minutos en 3 horas',
      outputs: [
        { platform: 'linkedin' as const, shape: 'El método, contado como post de proceso' },
        { platform: 'x' as const, shape: 'La parte contraintuitiva, como gancho' },
        { platform: 'instagram' as const, shape: 'Pie para el carrusel de tres imágenes' },
        { platform: 'tiktok' as const, shape: 'El corte de 40 segundos, con su propio gancho' },
      ],
      note: 'Cuatro formas distintas, no la misma frase pegada cuatro veces. Cada plataforma recibe la versión que le toca.',
    },
    voice: {
      title: 'La única pregunta que importa',
      subtitle:
        'Todo creador pregunta esto antes que nada, así que va antes que la lista de funciones: ¿sigue sonando a mí, o se nota que lo ha escrito una IA?',
      genericLabel: 'IA genérica',
      genericText:
        '🚀 ¡Encantado de compartir mi último vídeo sobre edición! Editar lleva mucho tiempo, pero con el flujo de trabajo adecuado puedes mejorar muchísimo tu eficiencia. ¡Échale un vistazo y cuéntame qué te parece! #creadordecontenido #edicion',
      yoursLabel: 'Tu voz',
      yoursText:
        'Antes tardaba ocho horas en un vídeo de 40 minutos. Ahora tardo tres, y lo que cambió no fue el programa. Fue montar en papel antes de abrir la línea de tiempo.',
      traits: ['primera persona', 'sin emoji', 'datos concretos', 'frases cortas', 'sin hashtags'],
    },
    repurpose: {
      title: 'Una idea, una semana de posts',
      subtitle: 'La fuente es algo que ya has publicado. Nada de esto te pide producir más.',
      steps: [
        {
          title: 'Señálale lo que ya hiciste',
          description:
            'Un vídeo, una newsletter, un post largo. Lo que ya exista y ya lleve tu forma de pensar dentro.',
        },
        {
          title: 'Saca las ideas por separado',
          description:
            'Un buen vídeo de cuarenta minutos no es un post. Son cinco o seis, y casi ninguno se escribe porque encontrarlos es tedioso.',
        },
        {
          title: 'Cada una toma la forma de su plataforma',
          description:
            'Un gancho para X, un post de proceso para LinkedIn, un pie para el carrusel. Misma idea, escritura de verdad distinta.',
        },
        {
          title: 'La semana se pone en cola sola',
          description:
            'Repartida por días en vez de volcada en una tarde, para que una publicación deje de ser un pico y luego silencio.',
        },
      ],
    },
    reclaim: {
      title: 'Lo que dejas de hacer',
      items: [
        {
          title: 'Reescribir la misma idea cinco veces',
          description:
            'El peaje de estar en cinco plataformas es que cada una quiere otra forma. Esa es la parte que conviene delegar, no las ideas.',
        },
        {
          title: 'Publicar en todas a la vez',
          description:
            'Que todo salga un domingo a las seis porque era cuando tenías rato no es una estrategia. En cola parece intencionado.',
        },
        {
          title: 'Desaparecer entre publicaciones',
          description:
            'El hueco entre cosas que haces es donde se despista la audiencia. Una sola pieza puede cubrirlo sin que produzcas nada extra.',
        },
        {
          title: 'Sonar a cuenta de marca',
          description:
            'La gente te sigue precisamente porque no suenas a empresa. Cualquier cosa que aplane eso es peor que publicar menos.',
        },
      ],
    },
    faq: {
      title: 'Antes de probarlo',
      items: [
        {
          question: '¿Se va a notar que lo ha escrito una IA?',
          answer:
            'Depende por completo de si escribe desde tu voz o desde la media de internet. Antes de redactar, tu IA lee a través de Antwork posts que has publicado de verdad, así que la referencia eres tú y no un creador genérico. Aun así los lees antes de que salgan, y deberías hacerlo.',
        },
        {
          question: '¿Tengo que describir mi voz en un prompt cada vez?',
          answer:
            'No. Eso es justo lo que sustituye. La voz se deduce una vez de tus posts publicados y se reutiliza sola, y se actualiza a medida que cambia lo que publicas.',
        },
        {
          question: '¿Publica sin que yo lo vea?',
          answer:
            'No. Redactar y publicar son pasos distintos. Un post sigue siendo borrador hasta que tú lo programas o lo publicas, y un post programado se puede recuperar antes de salir.',
        },
        {
          question: '¿Qué plataformas cubre?',
          answer:
            'LinkedIn, X, Instagram, Facebook, TikTok, YouTube, Threads y Pinterest. Cada post apunta a una cuenta, así que la versión de LinkedIn y la de X son posts de verdad distintos y no un texto espejado en todas partes.',
        },
        {
          question: 'Voy por libre. ¿Me llega con el plan gratis?',
          answer:
            'Dos cuentas conectadas y veinte posts al mes, sin tarjeta. Si estás en dos plataformas y publicas un par de veces por semana, eso es un mes real y no una prueba.',
        },
      ],
    },
    related: {
      title: 'Sigue por aquí',
      items: [
        {
          href: '/features/voice-profiles',
          title: 'Perfiles de voz',
          description: 'Cómo se aprende tu voz de posts publicados en vez de describirla en un prompt.',
        },
        {
          href: '/features/ai-content',
          title: 'Redacción con IA',
          description: 'Una frase entra, un post terminado sale, en el chat que ya usas.',
        },
        {
          href: '/solutions/businesses',
          title: 'Para empresas',
          description: '¿Publicas para una empresa y no como tú? Otro problema, otra página.',
        },
      ],
    },
    cta: {
      title: 'Convierte tu última publicación en la semana que viene',
      description: 'Dos cuentas y veinte posts al mes, gratis y sin tarjeta. Empieza con algo que ya has publicado.',
      button: 'Empieza gratis',
    },
  },
};
