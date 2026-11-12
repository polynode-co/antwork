'use client'

import { useParams } from 'next/navigation'
import { ApiKeysView } from '@/components/developer/api-keys-view'

/** Developer › API keys. The page itself is `ApiKeysView`. */
export default function ApiKeysPage() {
  const { workspaceId } = useParams<{ workspaceId: string }>()
  return <ApiKeysView key={workspaceId} workspaceId={workspaceId} />
}
