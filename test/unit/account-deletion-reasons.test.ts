import { DELETION_REASONS, parseDeletionReason } from '@/lib/account-deletion-reasons'
import en from '@/messages/en.json'
import es from '@/messages/es.json'

/**
 * The optional "why are you leaving?" answer on account deletion. It must never
 * block a deletion, so a bad answer is recorded as no answer rather than refused.
 */
describe('parseDeletionReason', () => {
  it('keeps a listed reason', () => {
    expect(parseDeletionReason({ reason: 'missing_feature' })).toEqual({
      reason: 'missing_feature',
      reasonOther: null,
    })
  })

  it('treats a missing or unknown reason as none given', () => {
    expect(parseDeletionReason(undefined)).toEqual({ reason: null, reasonOther: null })
    expect(parseDeletionReason({ reason: 'hacked_the_planet' })).toEqual({ reason: null, reasonOther: null })
  })

  it('keeps free text only for "other", trimmed and capped', () => {
    expect(parseDeletionReason({ reason: 'privacy', reasonOther: 'x' }).reasonOther).toBeNull()
    const other = parseDeletionReason({ reason: 'other', reasonOther: `  ${'a'.repeat(500)} ` })
    expect(other.reasonOther).toHaveLength(300)
  })

  it('has copy for every reason in both locales', () => {
    for (const reason of DELETION_REASONS) {
      expect(en.settings.deleteAccount.reasons[reason]).toBeTruthy()
      expect(es.settings.deleteAccount.reasons[reason]).toBeTruthy()
    }
  })
})
