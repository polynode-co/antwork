import { FieldValue } from 'firebase-admin/firestore'
import { getAdminDb } from '@/lib/firebase-admin'
import { normalizePartnerSlug } from './partner-code'

/**
 * Make an account a partner (#3401). Admin only (`/api/admin/partners`): there
 * is no self-serve yet, an application on `/partners` is read and approved by
 * hand. Writes `partners/{slug}` (the slug is the link's `?via=` and the code
 * typed at Checkout) and `users/{uid}.partner`, both server-only.
 *
 * A slug belongs to one account for good; an account has one slug. Making the
 * same account a partner again with its own slug is a no-op that reactivates it.
 */

export type MakePartnerResult =
  | { ok: true; slug: string; uid: string; created: boolean }
  | { ok: false; reason: 'invalid_slug' | 'no_user' | 'ambiguous_email' | 'slug_taken' | 'already_partner' | 'referred_customer' }

async function resolveUid(input: { uid?: string; email?: string }): Promise<string | 'ambiguous' | null> {
  const db = getAdminDb()
  if (input.uid) return (await db.collection('users').doc(input.uid).get()).exists ? input.uid : null
  const email = input.email?.trim().toLowerCase()
  if (!email) return null
  const matches = await db.collection('users').where('email', '==', email).limit(2).get()
  if (matches.size > 1) return 'ambiguous'
  return matches.docs[0]?.id ?? null
}

export async function makePartner(input: { uid?: string; email?: string; slug: unknown }): Promise<MakePartnerResult> {
  const slug = normalizePartnerSlug(input.slug)
  if (!slug) return { ok: false, reason: 'invalid_slug' }
  const uid = await resolveUid(input)
  if (uid === 'ambiguous') return { ok: false, reason: 'ambiguous_email' }
  if (!uid) return { ok: false, reason: 'no_user' }

  const db = getAdminDb()
  const partnerRef = db.collection('partners').doc(slug)
  const userRef = db.collection('users').doc(uid)
  return db.runTransaction(async (tx) => {
    const [partner, user] = await Promise.all([tx.get(partnerRef), tx.get(userRef)])
    if (partner.exists && partner.get('uid') !== uid) return { ok: false as const, reason: 'slug_taken' as const }
    const current = (user.get('partner') as { slug?: string } | undefined)?.slug
    if (current && current !== slug) return { ok: false as const, reason: 'already_partner' as const }
    // A partner earns on others, so an account attributed to someone else stays a customer.
    if (user.get('partnerReferral')) return { ok: false as const, reason: 'referred_customer' as const }
    if (partner.exists) {
      tx.update(partnerRef, { active: true, updatedAt: FieldValue.serverTimestamp() })
    } else {
      tx.set(partnerRef, { slug, uid, active: true, clicks: 0, createdAt: FieldValue.serverTimestamp() })
    }
    if (!current) tx.update(userRef, { partner: { slug, since: FieldValue.serverTimestamp() } })
    return { ok: true as const, slug, uid, created: !partner.exists }
  })
}
