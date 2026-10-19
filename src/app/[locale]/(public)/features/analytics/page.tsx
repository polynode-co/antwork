import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata, featureStructuredData, faqStructuredData, siteConfig } from '@/lib/seo';
import { AnalyticsFeature } from '@/components/features/pages/analytics-feature';
import { StructuredData } from '@/components/seo/structured-data';

export const revalidate = 3600;

const META = {
  "en": {
    "title": "Social media analytics in your AI | Antwork",
    "description": "Ask your assistant how a post did. Antwork pulls impressions, engagement and reach per account and answers in the chat."
  },
  "es": {
    "title": "Analíticas de redes en tu IA | Antwork",
    "description": "Pregunta a tu asistente cómo fue un post. Antwork trae impresiones, interacciones y alcance por cuenta y responde en el chat."
  }
};

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  setRequestLocale(locale);
  const m = META[locale === 'es' ? 'es' : 'en'];
  const isDev = process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development';
  return generatePageMetadata({ locale, title: m.title, description: m.description, type: 'feature', path: '/features/analytics', noIndex: isDev });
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
      <AnalyticsFeature
        locale={locale}
        hero={c.hero}
        howItWorks={c.howItWorks}
        highlights={c.highlights}
        faq={c.faq}
        related={c.related}
        cta={c.cta}
      />
      <StructuredData data={[
        featureStructuredData({ name: c.hero.title, description: meta.description, url: `${siteConfig.url}${localePath}/features/analytics`, locale }),
        faqStructuredData(c.faq.items),
      ]} />
    </>
  );
}

const CONTENT = {
  "en": {
    "hero": {
      "title": "Ask how it did",
      "subtitle": "Impressions, engagement and reach per account, re-read from each platform on a schedule and answered in the same conversation where you wrote the post.",
      "cta": "Connect your AI"
    },
    "howItWorks": {
      "title": "How the numbers get there",
      "steps": [
        {
          "title": "You publish through Antwork",
          "description": "Each post keeps the platform's own id, so its metrics can be found later."
        },
        {
          "title": "Antwork refreshes on a schedule",
          "description": "It re-reads each platform every six hours for a post's first two days, then less often as the post settles. X posts on the Free plan are read at 1, 3 and 7 days."
        },
        {
          "title": "The answer lands in the chat",
          "description": "Totals, per-post breakdowns, and what changed since last time."
        }
      ]
    },
    "highlights": {
      "title": "What you can ask for",
      "items": [
        {
          "title": "Performance per account",
          "description": "Impressions, likes, comments and reach for a window you choose."
        },
        {
          "title": "Engagement history",
          "description": "How a specific post did over time, not just its final number."
        },
        {
          "title": "What worked",
          "description": "Rank your published posts by engagement to see which hooks and formats land, per account."
        },
        {
          "title": "Post history",
          "description": "What went out, when, and to which account."
        }
      ]
    },
    "faq": {
      "title": "Common questions",
      "items": [
        {
          "question": "Is the data live?",
          "answer": "Close to it. A post's metrics refresh every six hours for its first two days, about daily until day seven, then every three days until day 30. X posts on the Free plan are read at 1, 3 and 7 days instead. An Instagram or Threads figure that has never been measured reads Not available yet."
        },
        {
          "question": "Which platforms report metrics?",
          "answer": "It depends on what each platform's API exposes. Posts published through Antwork keep the id needed to ask."
        },
        {
          "question": "Do I need a dashboard?",
          "answer": "No. The answer arrives in the chat, and the calendar page in the web app shows the same posts if you want to scan them."
        }
      ]
    },
    "related": {
      "title": "Related",
      "features": [
        {
          "slug": "scheduling",
          "title": "Scheduling",
          "description": "Publish through Antwork so metrics can be traced."
        },
        {
          "slug": "voice-profiles",
          "title": "Voice profiles",
          "description": "What worked feeds the next draft."
        },
        {
          "slug": "workspaces",
          "title": "Workspaces",
          "description": "One per brand, each with its own numbers."
        }
      ]
    },
    "cta": {
      "title": "Stop exporting CSVs.",
      "description": "No credit card. The free plan stays free.",
      "button": "Connect your AI"
    }
  },
  "es": {
    "hero": {
      "title": "Pregunta cómo fue",
      "subtitle": "Impresiones, interacciones y alcance por cuenta, leídos de nuevo desde cada plataforma de forma periódica y respondidos en la misma conversación donde escribiste el post.",
      "cta": "Conecta tu IA"
    },
    "howItWorks": {
      "title": "Cómo llegan los números",
      "steps": [
        {
          "title": "Publicas con Antwork",
          "description": "Cada post guarda el id de la plataforma, para poder encontrar sus métricas después."
        },
        {
          "title": "Antwork actualiza de forma periódica",
          "description": "Vuelve a leer cada plataforma cada seis horas durante los dos primeros días de un post, y luego con menos frecuencia a medida que se asienta. Los posts de X del plan Gratis se leen a los 1, 3 y 7 días."
        },
        {
          "title": "La respuesta llega al chat",
          "description": "Totales, desglose por post y qué ha cambiado desde la última vez."
        }
      ]
    },
    "highlights": {
      "title": "Qué puedes pedir",
      "items": [
        {
          "title": "Rendimiento por cuenta",
          "description": "Impresiones, likes, comentarios y alcance en el periodo que elijas."
        },
        {
          "title": "Histórico de interacción",
          "description": "Cómo evolucionó un post concreto, no solo su número final."
        },
        {
          "title": "Lo que funcionó",
          "description": "Ordena tus posts publicados por interacción para ver qué ganchos y formatos funcionan, por cuenta."
        },
        {
          "title": "Histórico de posts",
          "description": "Qué salió, cuándo y en qué cuenta."
        }
      ]
    },
    "faq": {
      "title": "Preguntas habituales",
      "items": [
        {
          "question": "¿Los datos son en vivo?",
          "answer": "Casi. Las métricas de un post se actualizan cada seis horas durante sus dos primeros días, más o menos a diario hasta el día siete y luego cada tres días hasta el día 30. Los posts de X del plan Gratis se leen a los 1, 3 y 7 días. Una cifra de Instagram o Threads que nunca se ha medido aparece como Aún no disponible."
        },
        {
          "question": "¿Qué plataformas dan métricas?",
          "answer": "Depende de lo que exponga cada API. Los posts publicados con Antwork guardan el id necesario."
        },
        {
          "question": "¿Necesito un dashboard?",
          "answer": "No. La respuesta llega al chat, y la página del calendario en la web muestra los mismos posts si prefieres verlos."
        }
      ]
    },
    "related": {
      "title": "Relacionado",
      "features": [
        {
          "slug": "scheduling",
          "title": "Programación",
          "description": "Publica con Antwork para poder rastrear métricas."
        },
        {
          "slug": "voice-profiles",
          "title": "Perfiles de voz",
          "description": "Lo que funcionó alimenta el siguiente borrador."
        },
        {
          "slug": "workspaces",
          "title": "Espacios de trabajo",
          "description": "Uno por marca, cada uno con sus números."
        }
      ]
    },
    "cta": {
      "title": "Deja de exportar CSVs.",
      "description": "Sin tarjeta. El plan gratis sigue gratis.",
      "button": "Conecta tu IA"
    }
  }
};
