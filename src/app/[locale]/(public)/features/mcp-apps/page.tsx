import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata, featureStructuredData, faqStructuredData, siteConfig } from '@/lib/seo';
import { McpAppsFeature } from '@/components/features/pages/mcp-apps-feature';
import { StructuredData } from '@/components/seo/structured-data';

export const revalidate = 3600;

const META = {
  "en": {
    "title": "Your post, rendered inside your AI | Antwork",
    "description": "Antwork renders each post as a real card inside Claude and ChatGPT, where you add media and schedule or publish it without leaving the chat."
  },
  "es": {
    "title": "Tu post, renderizado dentro de tu IA | Antwork",
    "description": "Antwork muestra cada post como una tarjeta real dentro de Claude y ChatGPT, donde añades multimedia y lo programas o publicas sin salir del chat."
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
      "subtitle": "Draft a post and the post itself appears in the chat, not a description of it. You add media, schedule it or publish it right there.",
      "cta": "Connect your AI"
    },
    "howItWorks": {
      "title": "How the post card works",
      "steps": [
        {
          "title": "Ask for a post",
          "description": "Draft one, open one, or change one. The tool that answers also ships the card."
        },
        {
          "title": "The card renders in the chat",
          "description": "It runs inside the assistant, scoped to the workspace the answer came from."
        },
        {
          "title": "You act on it",
          "description": "Attach an image, schedule it, publish it. The change is saved, not just displayed."
        }
      ]
    },
    "highlights": {
      "title": "What renders",
      "items": [
        {
          "title": "Post preview",
          "description": "A single post as it will appear, with one line saying whether it is ready to go."
        },
        {
          "title": "Your media, inside the card",
          "description": "Upload new images and video, or reuse what is already in your library, without leaving the post."
        },
        {
          "title": "Schedule or publish",
          "description": "Pick a time or send it now from the card. Text changes happen in the chat or in the web composer."
        },
        {
          "title": "Everything else in the chat",
          "description": "Your calendar, post lists and media library arrive as a plain answer with a link to the matching page."
        }
      ]
    },
    "faq": {
      "title": "Common questions",
      "items": [
        {
          "question": "Which AI tools support this?",
          "answer": "Any MCP client that supports the UI extension, including Claude and ChatGPT. Everywhere else you get the same post as text with a link to it."
        },
        {
          "question": "Do I still need the web app?",
          "answer": "Not for day-to-day work. The card and the chat cover drafting, media and scheduling; the web app is one link away for the full calendar and library."
        },
        {
          "question": "Is it read-only?",
          "answer": "No. Attaching media, scheduling and publishing a post all write through to your account."
        }
      ]
    },
    "related": {
      "title": "Related",
      "features": [
        {
          "slug": "scheduling",
          "title": "Scheduling",
          "description": "The calendar your scheduled posts land on."
        },
        {
          "slug": "media",
          "title": "Media",
          "description": "The library the card attaches from."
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
      "subtitle": "Redacta un post y el propio post aparece en el chat, no una descripción. Ahí mismo añades multimedia, lo programas o lo publicas.",
      "cta": "Conecta tu IA"
    },
    "howItWorks": {
      "title": "Cómo funciona la tarjeta del post",
      "steps": [
        {
          "title": "Pides un post",
          "description": "Redactar uno, abrirlo o cambiarlo. La herramienta que responde también envía la tarjeta."
        },
        {
          "title": "La tarjeta aparece en el chat",
          "description": "Se ejecuta dentro del asistente, con el espacio de trabajo del que vino la respuesta."
        },
        {
          "title": "Actúas sobre él",
          "description": "Adjunta una imagen, prográmalo, publícalo. El cambio se guarda, no solo se muestra."
        }
      ]
    },
    "highlights": {
      "title": "Qué se renderiza",
      "items": [
        {
          "title": "Vista previa",
          "description": "Un post tal como se verá, con una línea que dice si está listo para salir."
        },
        {
          "title": "Tu multimedia, dentro de la tarjeta",
          "description": "Sube imágenes y vídeos nuevos, o reutiliza lo que ya tienes en tu biblioteca, sin salir del post."
        },
        {
          "title": "Programa o publica",
          "description": "Elige una hora o envíalo ya desde la tarjeta. El texto se cambia en el chat o en el editor web."
        },
        {
          "title": "Todo lo demás, en el chat",
          "description": "Tu calendario, tus listas de posts y tu biblioteca llegan como respuesta normal con un enlace a la página correspondiente."
        }
      ]
    },
    "faq": {
      "title": "Preguntas habituales",
      "items": [
        {
          "question": "¿Qué herramientas de IA lo soportan?",
          "answer": "Cualquier cliente MCP con soporte de extensión de UI, incluidos Claude y ChatGPT. En el resto recibes el mismo post como texto con un enlace."
        },
        {
          "question": "¿Sigo necesitando la web?",
          "answer": "No para el día a día. La tarjeta y el chat cubren redacción, multimedia y programación; la web está a un enlace para el calendario completo y la biblioteca."
        },
        {
          "question": "¿Es solo lectura?",
          "answer": "No. Adjuntar multimedia, programar y publicar un post se guardan en tu cuenta."
        }
      ]
    },
    "related": {
      "title": "Relacionado",
      "features": [
        {
          "slug": "scheduling",
          "title": "Programación",
          "description": "El calendario donde caen tus posts programados."
        },
        {
          "slug": "media",
          "title": "Multimedia",
          "description": "La biblioteca desde la que adjunta la tarjeta."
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
