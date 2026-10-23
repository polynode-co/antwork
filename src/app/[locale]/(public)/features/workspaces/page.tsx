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
    "description": "One workspace per brand or client, each with its own accounts, voice and calendar. Ask your AI to switch at any point."
  },
  "es": {
    "title": "Varias marcas en una cuenta | Antwork",
    "description": "Un espacio por marca o cliente, cada uno con sus cuentas, su voz y su calendario. Pide a tu IA que cambie cuando quieras."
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
      "subtitle": "Each workspace keeps its own connected accounts, media and calendar, and each account keeps its own voice — so a client's post can't go out on another client's account.",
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
          "description": "Ask your AI to switch, in plain words. Every answer after that names the active workspace."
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
          "description": "Voice is read per account from its own recent posts, so brands don't bleed into each other."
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
          "answer": "No. Workspaces are unlimited on every plan. What you pay for is connected accounts."
        },
        {
          "question": "How does my AI know which one?",
          "answer": "It resolves your default automatically; every answer states the active workspace."
        },
        {
          "question": "Can I switch mid-conversation?",
          "answer": "Yes. Tell your assistant which workspace to use; it switches, says so, and re-reads what it needs."
        },
        {
          "question": "Can my team work in a workspace too?",
          "answer": "Yes. Invite them by email from Workspace settings. Members draft, schedule and publish on the workspace's accounts, from the app or their own AI."
        },
        {
          "question": "Do members cost extra?",
          "answer": "No. Members are free. The workspace owner pays for its connected accounts, as before, and is the only one who can remove someone."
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
          "slug": "scheduling",
          "title": "Scheduling",
          "description": "Each workspace keeps its own queue."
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
      "subtitle": "Cada espacio mantiene sus cuentas conectadas, su multimedia y su calendario, y cada cuenta conserva su propia voz, para que el post de un cliente no salga en la cuenta de otro.",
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
          "description": "Pide a tu IA que cambie, con tus palabras. Cada respuesta después indica el espacio activo."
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
          "description": "La voz se lee por cuenta a partir de sus posts recientes, así las marcas no se mezclan."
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
          "answer": "No. Los espacios son ilimitados en todos los planes. Lo que pagas son las cuentas conectadas."
        },
        {
          "question": "¿Cómo sabe mi IA cuál usar?",
          "answer": "Resuelve tu predeterminado automáticamente; cada respuesta indica el espacio activo."
        },
        {
          "question": "¿Puedo cambiar a media conversación?",
          "answer": "Sí. Dile a tu asistente qué espacio usar; cambia, te lo confirma y vuelve a leer lo que necesite."
        },
        {
          "question": "¿Puede mi equipo trabajar en un espacio?",
          "answer": "Sí. Invítalos por email desde los ajustes del espacio. Los miembros redactan, programan y publican en las cuentas del espacio, desde la app o con su propia IA."
        },
        {
          "question": "¿Los miembros cuestan algo?",
          "answer": "No. Los miembros son gratis. Quien es titular del espacio paga sus cuentas conectadas, como hasta ahora, y es quien puede quitar a alguien."
        }
      ]
    },
    "related": {
      "title": "Relacionado",
      "features": [
        {
          "slug": "voice-profiles",
          "title": "Perfiles de voz",
          "description": "Leída de los posts recientes de cada cuenta."
        },
        {
          "slug": "scheduling",
          "title": "Programación",
          "description": "Cada espacio tiene su propia cola."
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
