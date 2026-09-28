import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata, featureStructuredData, faqStructuredData, siteConfig } from '@/lib/seo';
import { WorkspacesFeature } from '@/components/features/pages/workspaces-feature';
import { StructuredData } from '@/components/seo/structured-data';

export const revalidate = 3600;

const META = {
  "en": {
    "title": "Multiple brands in one account | Antwork",
    "description": "One workspace per brand or client, each with its own accounts, voice and calendar. Switch from any panel in your AI."
  },
  "es": {
    "title": "Varias marcas en una cuenta | Antwork",
    "description": "Un espacio por marca o cliente, cada uno con sus cuentas, su voz y su calendario. Cambia desde cualquier panel en tu IA."
  }
};

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  setRequestLocale(locale);
  const m = META[locale === 'es' ? 'es' : 'en'];
  const isDev = process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development';
  return generatePageMetadata({ locale, title: m.title, description: m.description, type: 'feature', path: '/features/workspaces', noIndex: isDev });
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
      <WorkspacesFeature
        locale={locale}
        hero={c.hero}
        howItWorks={c.howItWorks}
        highlights={c.highlights}
        faq={c.faq}
        related={c.related}
        cta={c.cta}
      />
      <StructuredData data={[
        featureStructuredData({ name: c.hero.title, description: meta.description, url: `${siteConfig.url}${localePath}/features/workspaces`, locale }),
        faqStructuredData(c.faq.items),
      ]} />
    </>
  );
}

const CONTENT = {
  "en": {
    "hero": {
      "title": "One account, several brands",
      "subtitle": "Each workspace keeps its own connected accounts, voice profiles, media and calendar — so a client's post can't go out on another client's account.",
      "cta": "Connect your AI"
    },
    "howItWorks": {
      "title": "How workspaces work",
      "steps": [
        {
          "title": "Create one per brand",
          "description": "A workspace holds the accounts, media and calendar for a single brand or client."
        },
        {
          "title": "Antwork picks the right one",
          "description": "With one workspace it auto-selects. With several it uses your default, or asks once and remembers."
        },
        {
          "title": "Switch when you need to",
          "description": "From the header of any panel in the chat. Your AI is told the workspace changed."
        }
      ]
    },
    "highlights": {
      "title": "What stays separate",
      "items": [
        {
          "title": "Connected accounts",
          "description": "Each workspace authorizes its own accounts. Nothing is shared across brands."
        },
        {
          "title": "Voice profiles",
          "description": "Voice is learned per account, so brands don't bleed into each other."
        },
        {
          "title": "Media",
          "description": "A client's assets appear only in that client's library."
        },
        {
          "title": "Calendar and posts",
          "description": "Each workspace has its own queue, history and analytics."
        }
      ]
    },
    "faq": {
      "title": "Common questions",
      "items": [
        {
          "question": "Is there a limit?",
          "answer": "Workspace count follows your plan's connected-account allowance."
        },
        {
          "question": "How does my AI know which one?",
          "answer": "It resolves your default automatically; every answer states the active workspace."
        },
        {
          "question": "Can I switch mid-conversation?",
          "answer": "Yes, from any panel header. Your assistant is told the context changed and re-reads what it needs."
        }
      ]
    },
    "related": {
      "title": "Related",
      "features": [
        {
          "slug": "voice-profiles",
          "title": "Voice profiles",
          "description": "Read per account from its own recent posts."
        },
        {
          "slug": "mcp-apps",
          "title": "Interactive panels",
          "description": "Where the switcher lives."
        },
        {
          "slug": "analytics",
          "title": "Analytics",
          "description": "Reported per workspace."
        }
      ]
    },
    "cta": {
      "title": "Keep your clients apart.",
      "description": "No credit card. The free plan stays free.",
      "button": "Connect your AI"
    }
  },
  "es": {
    "hero": {
      "title": "Una cuenta, varias marcas",
      "subtitle": "Cada espacio mantiene sus cuentas conectadas, sus perfiles de voz, su multimedia y su calendario, para que el post de un cliente no salga en la cuenta de otro.",
      "cta": "Conecta tu IA"
    },
    "howItWorks": {
      "title": "Cómo funcionan",
      "steps": [
        {
          "title": "Crea uno por marca",
          "description": "Un espacio guarda las cuentas, la multimedia y el calendario de una sola marca o cliente."
        },
        {
          "title": "Antwork elige el correcto",
          "description": "Con uno solo lo selecciona automáticamente. Con varios usa tu predeterminado, o pregunta una vez y lo recuerda."
        },
        {
          "title": "Cambia cuando lo necesites",
          "description": "Desde la cabecera de cualquier panel. Tu IA recibe aviso del cambio."
        }
      ]
    },
    "highlights": {
      "title": "Qué queda separado",
      "items": [
        {
          "title": "Cuentas conectadas",
          "description": "Cada espacio autoriza sus cuentas. No se comparte nada entre marcas."
        },
        {
          "title": "Perfiles de voz",
          "description": "La voz se aprende por cuenta, así las marcas no se mezclan."
        },
        {
          "title": "Multimedia",
          "description": "Los recursos de un cliente solo aparecen en su biblioteca."
        },
        {
          "title": "Calendario y posts",
          "description": "Cada espacio tiene su cola, su histórico y sus analíticas."
        }
      ]
    },
    "faq": {
      "title": "Preguntas habituales",
      "items": [
        {
          "question": "¿Hay límite?",
          "answer": "El número de espacios sigue el límite de cuentas conectadas de tu plan."
        },
        {
          "question": "¿Cómo sabe mi IA cuál usar?",
          "answer": "Resuelve tu predeterminado automáticamente; cada respuesta indica el espacio activo."
        },
        {
          "question": "¿Puedo cambiar a media conversación?",
          "answer": "Sí, desde cualquier cabecera de panel. Tu asistente recibe el cambio y vuelve a leer lo que necesite."
        }
      ]
    },
    "related": {
      "title": "Relacionado",
      "features": [
        {
          "slug": "voice-profiles",
          "title": "Perfiles de voz",
          "description": "Aprendidos por cuenta y espacio."
        },
        {
          "slug": "mcp-apps",
          "title": "Paneles interactivos",
          "description": "Donde vive el selector."
        },
        {
          "slug": "analytics",
          "title": "Analíticas",
          "description": "Reportadas por espacio."
        }
      ]
    },
    "cta": {
      "title": "Mantén a tus clientes separados.",
      "description": "Sin tarjeta. El plan gratis sigue gratis.",
      "button": "Conecta tu IA"
    }
  }
};
