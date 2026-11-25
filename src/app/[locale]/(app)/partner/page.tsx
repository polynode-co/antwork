'use client'

import { PartnerDashboard } from '@/components/partners/partner-dashboard'

/**
 * The partner page (#3401). Signed in only, by living in the `(app)` group,
 * and auth-only in `auth-utils.ts`: a partner needs no paid plan. The figures
 * are a partner's only (`/api/user/partner` answers 404 to anyone else).
 */
export default function PartnerPage() {
  return <PartnerDashboard />
}
