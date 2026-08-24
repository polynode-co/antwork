import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';
import { getMessages, createTranslator } from '@/lib/translations';
import { SocialsHubPage, type HubPlatformFacts } from '@/components/socials/socials-hub-page';
import {
  automationClients,
  automationPlatformsForClient,
  getClientMark,
  getPlatformFacts,
} from '@/lib/automation-pages';
import { MCP_CLIENTS } from '@/lib/mcp-install';

/** The eight slugs the hub renders, in the order the grid shows them. */
const HUB_PLATFORMS = ['linkedin', 'x', 'instagram', 'facebook', 'youtube', 'tiktok', 'threads', 'pinterest'] as const;

export const revalidate = 3600;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params;
  setRequestLocale(locale);

  const messages = getMessages(locale);
  const t = createTranslator(messages, 'publicSocials');

  const isDev = process.env.NEXT_PUBLIC_ENV === 'dev' || process.env.NEXT_PUBLIC_ENV === 'stg' || process.env.NODE_ENV === 'development';

  return generatePageMetadata({
    locale,
    title: String(t('meta.title')),
    description: String(t('meta.description')),
    path: '/socials',
    noIndex: isDev,
  });
}

export default async function SocialsPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  const l = locale === 'es' ? 'es' : 'en';

  const facts: Record<string, HubPlatformFacts> = {};
  for (const slug of HUB_PLATFORMS) {
    const f = getPlatformFacts(slug, l);
    facts[slug] = { textLimit: f.textLimit, maxTotalItems: f.maxTotalItems };
  }

  const clients = automationClients();
  const agents = clients.map((client) => {
    const meta = MCP_CLIENTS.find((c) => c.id === client);
    const mark = getClientMark(client);
    return {
      client,
      name: meta?.name ?? client,
      href: `/automate/${client}`,
      logo: mark?.src ?? null,
      logoInvert: mark?.invert ?? false,
    };
  });

  const pairCount = clients.reduce(
    (total, client) => total + automationPlatformsForClient(client).length,
    0
  );

  return <SocialsHubPage facts={facts} agents={agents} pairCount={pairCount} />;
}
