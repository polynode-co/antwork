import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata, featureStructuredData, faqStructuredData, siteConfig } from '@/lib/seo';
import { McpAppsFeature } from '@/components/features/pages/mcp-apps-feature';
import { StructuredData } from '@/components/seo/structured-data';

export const revalidate = 3600;

const META = {
  "en": {
    "title": "Interactive panels inside your AI | Antwork",
    "description": "Antwork renders real panels inside Claude and ChatGPT — a calendar, a post preview, your media library — so you act on your posts without leaving the chat."
  },
  "es": {
    "title": "Paneles interactivos dentro de tu IA | Antwork",
    "description": "Antwork muestra paneles reales dentro de Claude y ChatGPT — calendario, vista previa, biblioteca — para que actúes sobre tus posts sin salir del chat."
  }
};

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  setRequestLocale(locale);
  const m = META[locale === 'es' ? 'es' : 'en'];
  const isDev = process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development';
  return generatePageMetadata({ locale, title: m.title, description: m.description, type: 'feature', path: '/features/mcp-apps', noIndex: isDev });
}

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const isEs = locale === 'es';
  const meta = META[isEs ? 'es' : 'en'];
  const c = CONTENT[isEs ? 'es' : 'en'];
  const localePath = locale === 'en' ? '' : `/${locale}`;

  return (
    <>
      <McpAppsFeature
        locale={locale}
        hero={c.hero}
        howItWorks={c.howItWorks}
        highlights={c.highlights}
        faq={c.faq}
        related={c.related}
        cta={c.cta}
      />
      <StructuredData data={[
        featureStructuredData({ name: c.hero.title, description: meta.description, url: `${siteConfig.url}${localePath}/features/mcp-apps`, locale }),
        faqStructuredData(c.faq.items),
      ]} />
    </>
  );
}

const CONTENT = {
  "en": {
    "hero": {
      "title": "Your AI renders the actual product",
      "subtitle": "Ask for your calendar and a calendar appears in the chat — not a description of one. Five panels render inside the assistant, and you click them.",
      "cta": "Connect your AI"
    },
    "howItWorks": {
      "title": "How the panels work",
      "steps": [
        {
          "title": "Ask for something",
          "description": "Your calendar, a post, your media. The tool that answers also ships a panel."
        },
        {
          "title": "The panel renders in the chat",
          "description": "It runs inside the assistant, scoped to the workspace the answer came from."
        },
        {
          "title": "You act on it",
          "description": "Switch workspace, open a post, attach an image. The change is saved, not just displayed."
        }
      ]
    },
    "highlights": {
      "title": "What renders",
      "items": [
        {
          "title": "Calendar",
          "description": "The week or month with your scheduled posts, and the workspace it belongs to."
        },
        {
          "title": "Post preview",
          "description": "A single post as it will appear, where you can edit the copy or add media."
        },
        {
          "title": "Media gallery",
          "description": "Your uploaded images and video, attachable to a draft from the panel."
        },
        {
          "title": "Posts table",
          "description": "Drafts, scheduled, published and failed, filterable by status and platform."
        }
      ]
    },
    "faq": {
      "title": "Common questions",
      "items": [
        {
          "question": "Which AI tools support this?",
          "answer": "Any MCP client that supports the UI extension. Claude renders the panels today; support elsewhere depends on the host."
        },
        {
          "question": "Do I still need the web app?",
          "answer": "No for day-to-day work. The panels cover the calendar, posts, media and account connections."
        },
        {
          "question": "Is it read-only?",
          "answer": "No. Switching workspace, editing a post and attaching media all write through to your account."
        }
      ]
    },
    "related": {
      "title": "Related",
      "features": [
        {
          "slug": "scheduling",
          "title": "Scheduling",
          "description": "The calendar the panel renders."
        },
        {
          "slug": "media",
          "title": "Media",
          "description": "The library the gallery panel shows."
        },
        {
          "slug": "connect-your-ai",
          "title": "Connect your AI",
          "description": "Install Antwork in your assistant."
        }
      ]
    },
    "cta": {
      "title": "See it in your own chat.",
      "description": "No credit card. The free plan stays free.",
      "button": "Connect your AI"
    }
  },
  "es": {
    "hero": {
      "title": "Tu IA muestra el producto real",
      "subtitle": "Pide tu calendario y aparece un calendario en el chat, no una descripción. Cinco paneles se renderizan dentro del asistente, y puedes usarlos.",
      "cta": "Conecta tu IA"
    },
    "howItWorks": {
      "title": "Cómo funcionan los paneles",
      "steps": [
        {
          "title": "Pides algo",
          "description": "Tu calendario, un post, tu multimedia. La herramienta que responde también envía un panel."
        },
        {
          "title": "El panel aparece en el chat",
          "description": "Se ejecuta dentro del asistente, con el espacio de trabajo del que vino la respuesta."
        },
        {
          "title": "Actúas sobre él",
          "description": "Cambia de espacio, abre un post, adjunta una imagen. El cambio se guarda, no solo se muestra."
        }
      ]
    },
    "highlights": {
      "title": "Qué se renderiza",
      "items": [
        {
          "title": "Calendario",
          "description": "La semana o el mes con tus posts programados, y el espacio al que pertenecen."
        },
        {
          "title": "Vista previa",
          "description": "Un post tal como se verá, donde puedes editar el texto o añadir multimedia."
        },
        {
          "title": "Galería",
          "description": "Tus imágenes y vídeos subidos, adjuntables a un borrador desde el panel."
        },
        {
          "title": "Tabla de posts",
          "description": "Borradores, programados, publicados y fallidos, filtrables por estado y plataforma."
        }
      ]
    },
    "faq": {
      "title": "Preguntas habituales",
      "items": [
        {
          "question": "¿Qué herramientas de IA lo soportan?",
          "answer": "Cualquier cliente MCP con soporte de extensión de UI. Hoy Claude renderiza los paneles; el resto depende del host."
        },
        {
          "question": "¿Sigo necesitando la web?",
          "answer": "No para el día a día. Los paneles cubren calendario, posts, multimedia y conexiones."
        },
        {
          "question": "¿Es solo lectura?",
          "answer": "No. Cambiar de espacio, editar un post y adjuntar multimedia se guardan en tu cuenta."
        }
      ]
    },
    "related": {
      "title": "Relacionado",
      "features": [
        {
          "slug": "scheduling",
          "title": "Programación",
          "description": "El calendario que muestra el panel."
        },
        {
          "slug": "media",
          "title": "Multimedia",
          "description": "La biblioteca que muestra la galería."
        },
        {
          "slug": "connect-your-ai",
          "title": "Conecta tu IA",
          "description": "Instala Antwork en tu asistente."
        }
      ]
    },
    "cta": {
      "title": "Míralo en tu propio chat.",
      "description": "Sin tarjeta. El plan gratis sigue gratis.",
      "button": "Conecta tu IA"
    }
  }
};
