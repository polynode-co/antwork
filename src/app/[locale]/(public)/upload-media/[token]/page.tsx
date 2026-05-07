// Upload landing page for MCP-initiated media uploads.
//
// Verifies the HMAC token server-side to fail fast on expired or
// malformed tokens (so the user sees a friendly message instead of a
// generic 401 from the API). The actual file POST happens client-side
// via UploadMediaClient — multipart, no Firebase auth required.

import { setRequestLocale } from 'next-intl/server';
import { LandingHeader } from '@/components/landing/ai-native/landing-header';
import { LandingFooter } from '@/components/landing/ai-native/landing-footer';
import { verifyMcpConnectToken } from '@/lib/mcp-connect-token';
import { UploadMediaClient } from '@/components/upload-media/upload-media-client';

export const dynamic = 'force-dynamic';

export default async function UploadMediaPage({
  params,
}: {
  params: Promise<{ locale: string; token: string }>;
}) {
  const { locale, token } = await params;
  setRequestLocale(locale);

  const claims = verifyMcpConnectToken(token, 'media-upload');

  return (
    <div className="bg-[#FDFCF9] text-[#1A1A1A] min-h-screen flex flex-col">
      <LandingHeader />

      <main className="flex-1 px-6 md:px-12 py-16 md:py-24 max-w-[760px] mx-auto w-full">
        <div className="flex items-center gap-2.5 mb-5">
          <span className="w-7 h-px bg-[#FF6D1F]" />
          <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#FF6D1F] uppercase">
            Upload to your workspace
          </span>
        </div>
        <h1 className="font-playfair font-semibold text-[40px] md:text-[48px] leading-[1.05] tracking-[-0.015em] mb-4">
          {claims ? 'Drop a file in' : 'Link expired'}
        </h1>
        <p className="font-sans text-[#555555] text-[15px] leading-[1.6] mb-10 max-w-[520px]">
          {claims
            ? 'Pick or drag a file. We\'ll add it to your media library so the AI can attach it to the next post.'
            : 'This upload link is invalid or has expired. Ask the assistant in your chat for a new one — they\'ll generate a fresh link.'}
        </p>

        {claims ? <UploadMediaClient token={token} /> : null}
      </main>

      <LandingFooter />
    </div>
  );
}
