import React from 'react';
import { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { automationClients, automationSlug } from '@/lib/automation-pages';
import { MCP_CLIENTS } from '@/lib/mcp-install';
import { socialsHubMetadata, SocialsHubRoutePage } from '@/components/socials/social-route';

export const revalidate = 3600;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params;
  setRequestLocale(locale);
  return socialsHubMetadata(locale);
}

export default async function SocialsPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  // Every agent hub, from the matrix, so the two clusters link both ways.
  const agents = automationClients().map((client) => {
    const meta = MCP_CLIENTS.find((c) => c.id === client);
    return {
      client,
      name: meta?.name ?? client,
      href: `/automate/${automationSlug(client)}`,
      logo: meta?.logo,
    };
  });

  return <SocialsHubRoutePage locale={locale} agents={agents} />;
}
