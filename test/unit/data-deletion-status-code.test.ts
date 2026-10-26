import {
  generateDeletionConfirmationCode,
  isPossibleDeletionConfirmationCode,
} from '@/lib/deletion-confirmation-code'
import { FacebookDataDeletionService } from '@/services/facebook-data-deletion-service'

const docIds: string[] = []

jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({
      doc: (id: string) => {
        docIds.push(id)
        return { get: async () => ({ exists: false, data: () => undefined }) }
      },
    }),
  }),
}))

/**
 * `/data-deletion-status?id=` is public. A probe value (anything with a `/`)
 * makes Firestore's `doc()` throw, which the page would report as an
 * `$exception`. Such a value names no request, so it is a not-found.
 */
describe('isPossibleDeletionConfirmationCode', () => {
  it('accepts every code we mint', () => {
    expect(isPossibleDeletionConfirmationCode(generateDeletionConfirmationCode('abc123'))).toBe(true)
    expect(isPossibleDeletionConfirmationCode(generateDeletionConfirmationCode('a.b@example.com'))).toBe(true)
  })

  it('rejects values Firestore cannot hold as a document id', () => {
    for (const bad of [
      '',
      '<img/src="//attacker.example/x.gif"onload=alert(1)>',
      '<script>alert(1)</script>',
      '.',
      '..',
      '__reserved__',
      'x'.repeat(1501),
    ]) {
      expect(isPossibleDeletionConfirmationCode(bad)).toBe(false)
    }
  })
})

describe('FacebookDataDeletionService.getDeletionStatus', () => {
  beforeEach(() => {
    docIds.length = 0
  })

  it('returns not-found for a scanner payload without touching Firestore', async () => {
    await expect(
      FacebookDataDeletionService.getDeletionStatus('<iframe src=attacker.example></iframe>'),
    ).resolves.toBeNull()
    expect(docIds).toEqual([])
  })

  it('still looks up a well-formed code', async () => {
    const code = generateDeletionConfirmationCode('user1')
    await expect(FacebookDataDeletionService.getDeletionStatus(code)).resolves.toBeNull()
    expect(docIds).toEqual([code])
  })
})
