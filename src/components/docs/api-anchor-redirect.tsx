'use client'

import { useEffect } from 'react'
import { useRouter } from '@/i18n/routing'

/**
 * Forwards the one-page API reference's old anchors to the pages that replaced
 * them.
 *
 * `/docs/api` carried every topic as a section, and links into it — from the
 * API-keys page in the app, from assistants that read `llms.txt`, from anyone
 * who bookmarked one — point at `#create`, `#poll` and the rest. A fragment
 * never reaches the server, so this is the only place that can see it.
 */
const MOVED: Record<string, string> = {
  auth: '/docs/api/keys',
  create: '/docs/api/create-post',
  options: '/docs/api/create-post#options',
  poll: '/docs/api/get-post',
  accounts: '/docs/api/list-accounts',
  remove: '/docs/api/delete-post',
  idempotency: '/docs/api/idempotency',
  errors: '/docs/api/errors',
}

export function ApiAnchorRedirect() {
  const router = useRouter()
  useEffect(() => {
    const target = MOVED[window.location.hash.slice(1)]
    if (target) router.replace(target)
  }, [router])
  return null
}
