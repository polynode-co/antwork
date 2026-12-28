import { Suspense } from 'react'
import { headers } from 'next/headers'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { FIRST_PAINT_HINT_SOURCE } from '@/lib/first-paint-hint'
import { consentRequestId, readConsentRequestOnServer } from '@/lib/oauth-consent-request'
import { OAuthConsentScreen } from './consent-screen'

type SearchParams = Promise<Record<string, string | string[] | undefined>>

/**
 * Reads the request on the server so the card, naming the app that is asking,
 * is in the HTML (#358). For the picture only: the screen reads the request
 * again in the browser and nothing on the card works until that has answered,
 * so an expired or already approved request ends where it always did.
 */
async function ConsentWithRequest({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams
  const first = (name: string) => [params[name]].flat()[0] ?? null
  const requestId = consentRequestId({ get: first })
  const host = (await headers()).get('host')
  const preview = requestId ? await readConsentRequestOnServer(host, requestId) : null
  return <OAuthConsentScreen preview={preview} />
}

export default function OAuthConsentPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <>
      {/* Raw and before the card, so it has run when the card is painted. */}
      <script dangerouslySetInnerHTML={{ __html: FIRST_PAINT_HINT_SOURCE }} />
      <Suspense fallback={<BrandedLoading />}>
        <ConsentWithRequest searchParams={searchParams} />
      </Suspense>
    </>
  )
}
