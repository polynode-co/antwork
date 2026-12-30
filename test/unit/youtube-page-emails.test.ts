/**
 * The YouTube page's emails: when a reminder is due and when it stays quiet,
 * one email per cause of failure, one summary a day, and the off switch.
 */
import type { MemoryFirestore } from '../utils/memory-firestore'

jest.mock('@/lib/firebase-admin', () => {
  const { MemoryFirestore: Store } = jest.requireActual('../utils/memory-firestore')
  const store = new Store()
  return {
    getAdminDb: () => store,
    getAdminAuth: () => ({ getUser: async (uid: string) => ({ uid, email: `${uid}@example.com`, displayName: 'Marta Ruiz' }) }),
    getAdminStorage: () => ({ bucket: () => ({ name: 'bucket' }) }),
  }
})
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn(async () => undefined) }))
jest.mock('@/services/email-service', () => ({ EmailService: { sendYouTubePageEmail: jest.fn(async () => undefined) } }))

import { reviewWorkspace } from '@/lib/youtube-uploads/approver'
import { emailFailure, noteOwnerLooked, setReminders, sweepYouTubeEmails } from '@/lib/youtube-uploads/notify'
import { fileIdOf } from '@/lib/youtube-uploads/store'
import { reportServerError } from '@/lib/server-error-reporting'
import { EmailService } from '@/services/email-service'

const db = (jest.requireMock('@/lib/firebase-admin') as { getAdminDb: () => MemoryFirestore }).getAdminDb()
const mail = EmailService.sendYouTubePageEmail as jest.Mock
const subjects = () => mail.mock.calls.map(([, email]) => email.subject)
const link = (name: string) => `https://firebasestorage.googleapis.com/v0/b/bucket/o/${encodeURIComponent(`workspaces/ws/media/${name}.mp4`)}?alt=media`
const NOW = new Date('2027-01-13T12:00:00Z')
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000)
const ahead = (minutes: number) => ago(-minutes)
const video = (name: string, saved: Date, over: Record<string, unknown> = {}) =>
  db.seed('media', name, { workspaceId: 'ws', type: 'video', url: link(name), name: `${name}.mp4`, title: name, description: 'text', suggestedAt: '2027-01-14T16:00:00.000Z', uploadedAt: saved, ...over })
const upload = (id: string, status: string, over: Record<string, unknown> = {}) => {
  db.seed('youtube_uploads', id, {
    workspaceId: 'ws', accountId: 'yt', status, fileId: fileIdOf('ws', link(id)), fileName: `${id}.mp4`, platformMetadata: { yt: { title: id } },
    approval: { by: 'owner', byName: 'Marta', at: ago(600) }, scheduledFor: ago(5), sourceUrl: link(id), ...over,
  })
  db.seed('youtube_queue_state', fileIdOf('ws', link(id)), { workspaceId: 'ws', upload: { id, accountId: 'yt' } })
}
const workspace = async () => (await reviewWorkspace('owner', 'ws'))!
const env = { ...process.env }

beforeEach(() => {
  process.env = { ...env, YOUTUBE_PAGE_ENABLED: 'true', APP_URL: 'https://app.example' }
  jest.clearAllMocks()
  db.data.clear()
  db.seed('users', 'owner', { preferredLocale: 'en' })
  db.seed('workspaces', 'ws', { ownerId: 'owner', name: 'Nighthawk Pizza', isActive: true, members: ['ana'], settings: { defaultPostingSchedule: { timezone: 'Europe/Madrid' } } })
  db.seed('social_accounts', 'yt', { platform: 'youtube', workspaceId: 'ws', accountName: 'Nighthawk', isActive: true, tokenHealthStatus: 'healthy' })
})
afterAll(() => {
  process.env = env
})

describe('the reminder', () => {
  it('waits an hour after the last video, then covers all of them once a day', async () => {
    video('one', ago(100))
    video('two', ago(30))
    expect(await sweepYouTubeEmails(NOW)).toEqual({ sent: 0, failed: 0 })
    await sweepYouTubeEmails(ahead(31))
    expect(subjects()).toEqual(['2 videos are ready for YouTube'])
    expect(mail.mock.calls[0][0]).toBe('owner@example.com')
    expect(mail.mock.calls[0][1].text).toContain('Hi Marta, their titles, descriptions and times are filled in. Check each one and approve it. The first is planned for')
    expect(mail.mock.calls[0][1].text).toContain('https://app.example/workspace/ws/youtube?reminders=off')
    video('three', ahead(40))
    await sweepYouTubeEmails(ahead(200))
    expect(mail).toHaveBeenCalledTimes(1)
    await sweepYouTubeEmails(ahead(31 + 24 * 60))
    expect(subjects()[1]).toBe('3 videos are ready for YouTube')
    // Nothing new since: quiet from here on.
    await sweepYouTubeEmails(ahead(32 + 48 * 60))
    expect(mail).toHaveBeenCalledTimes(2)
  })

  it('does not wait when a video is planned within three hours', async () => {
    video('soon', ago(5), { suggestedAt: ahead(170).toISOString() })
    await sweepYouTubeEmails(NOW)
    expect(subjects()).toEqual(['1 video is ready for YouTube'])
  })

  it('goes once when two runs meet', async () => {
    video('one', ago(100))
    await Promise.all([sweepYouTubeEmails(NOW), sweepYouTubeEmails(NOW)])
    expect(mail).toHaveBeenCalledTimes(1)
  })

  it('stays quiet once the owner has looked, and not when someone else did', async () => {
    video('one', ago(100))
    expect(await noteOwnerLooked('ana', await workspace())).toBeNull()
    db.seed('youtube_reminders', 'ws', { workspaceId: 'ws', openedAt: ago(90) })
    await sweepYouTubeEmails(NOW)
    expect(mail).not.toHaveBeenCalled()
    db.seed('youtube_reminders', 'ws', { workspaceId: 'ws', openedAt: ago(110) })
    await sweepYouTubeEmails(NOW)
    expect(mail).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['no connected channel', () => db.seed('social_accounts', 'yt', { platform: 'youtube', workspaceId: 'ws', isActive: false })],
    ['the page is off', () => { process.env.YOUTUBE_PAGE_ENABLED = 'false' }],
    ['the only new video is already approved', () => upload('one', 'scheduled')],
  ])('is not sent when %s', async (_, change) => {
    video('one', ago(100))
    change()
    await sweepYouTubeEmails(NOW)
    expect(mail).not.toHaveBeenCalled()
  })

  it('only the owner turns it off, and it can come back', async () => {
    video('one', ago(100))
    expect(await setReminders('ana', await workspace(), false)).toBe(false)
    expect(await setReminders('owner', await workspace(), false)).toBe(true)
    await sweepYouTubeEmails(NOW)
    expect(mail).not.toHaveBeenCalled()
    await setReminders('owner', await workspace(), true)
    await sweepYouTubeEmails(NOW)
    expect(mail).toHaveBeenCalledTimes(1)
  })

  it('is tried again when the email could not be sent', async () => {
    video('one', ago(100))
    mail.mockRejectedValueOnce(new Error('down'))
    expect(await sweepYouTubeEmails(NOW)).toEqual({ sent: 0, failed: 1 })
    expect(reportServerError).toHaveBeenCalledTimes(1)
    expect(await sweepYouTubeEmails(ahead(15))).toEqual({ sent: 1, failed: 0 })
  })

  it('says only what is true, in the owner\'s language', async () => {
    db.seed('users', 'owner', { preferredLocale: 'es' })
    video('one', ago(100), { description: '', suggestedAt: null })
    await sweepYouTubeEmails(NOW)
    const [, { subject, text }] = mail.mock.calls[0]
    expect(subject).toBe('1 vídeo está listo para YouTube')
    expect(text).toContain('Hola, Marta: revísalo y apruébalo.')
    expect(text).not.toContain('ya están puestos')
    expect(text).toContain('https://app.example/es/workspace/ws/youtube')
  })
})

describe('a failure', () => {
  it('is one email per cause, and even with reminders off', async () => {
    await setReminders('owner', await workspace(), false)
    upload('a', 'failed', { problem: 'reconnect' })
    upload('b', 'failed', { problem: 'reconnect' })
    upload('c', 'failed', { problem: 'edit', platformStatus: { youtube: { status: 'failed', actionableAdvice: 'The title is too long.' } } })
    upload('d', 'failed', { problem: 'edit' })
    db.seed('social_accounts', 'yt', { platform: 'youtube', workspaceId: 'ws', accountName: 'Nighthawk', isActive: false })
    expect(await Promise.all(['a', 'b', 'c', 'd'].map((id) => emailFailure('ws', id)))).toEqual([true, false, true, true])
    expect(subjects()).toEqual(['Reconnect Nighthawk to upload your videos', 'YouTube did not accept your video', 'YouTube did not accept your video'])
    expect(mail.mock.calls[0][1].text).toContain('1 more approved video is waiting for this channel.')
    expect(mail.mock.calls[1][1].text).toContain('The title is too long. Edit it and approve it again.')
    expect(mail.mock.calls[0][1].text).toContain('/youtube?tab=attention')
  })

  it('is not sent for an upload that is fine, or while the page is off, and never throws', async () => {
    upload('a', 'scheduled')
    expect(await emailFailure('ws', 'a')).toBe(false)
    upload('b', 'failed', { problem: 'retry' })
    process.env.YOUTUBE_PAGE_ENABLED = 'false'
    expect(await emailFailure('ws', 'b')).toBe(false)
    process.env.YOUTUBE_PAGE_ENABLED = 'true'
    mail.mockRejectedValueOnce(new Error('down'))
    expect(await emailFailure('ws', 'b')).toBe(false)
    expect(reportServerError).toHaveBeenCalledTimes(1)
  })

  it('that was refused, or never tried, goes with the next sweep, once', async () => {
    upload('a', 'failed', { problem: 'retry', updatedAt: ago(5) })
    upload('b', 'failed', { problem: 'limit', updatedAt: ago(5) })
    upload('old', 'failed', { problem: 'check', updatedAt: ago(3 * 24 * 60) })
    mail.mockRejectedValueOnce(new Error('down'))
    await emailFailure('ws', 'a')
    mail.mockClear()
    await sweepYouTubeEmails(NOW)
    await sweepYouTubeEmails(ahead(15))
    expect(subjects().sort()).toEqual(['Your video did not go up on YouTube', 'Your video is still not on YouTube'])
  })

  it('covered by another one\'s email is not sent later either', async () => {
    upload('a', 'failed', { problem: 'reconnect', updatedAt: ago(5) })
    upload('b', 'failed', { problem: 'reconnect', updatedAt: ago(5) })
    await emailFailure('ws', 'a')
    await emailFailure('ws', 'b')
    // The first one is solved; the second still waits, and the owner knows.
    await db.collection('youtube_uploads').doc('a').update({ status: 'scheduled', failureEmailAt: null })
    await sweepYouTubeEmails(NOW)
    expect(mail).toHaveBeenCalledTimes(1)
  })
})

describe('the daily summary', () => {
  const up = (id: string, at: Date) => upload(id, 'published', { publishedAt: at, platformStatus: { youtube: { status: 'success', postId: id, publishedUrl: `https://video.example/${id}` } } })

  it('goes once, in the evening of the workspace\'s own day, with a link to each', async () => {
    up('a', ago(60))
    up('b', ago(30))
    // 19:45 in Madrid, then 20:00.
    await sweepYouTubeEmails(new Date('2027-01-13T18:45:00Z'))
    expect(mail).not.toHaveBeenCalled()
    await sweepYouTubeEmails(new Date('2027-01-13T19:00:00Z'))
    expect(subjects()).toEqual(['2 videos went up on YouTube'])
    expect(mail.mock.calls[0][1].text).toContain('https://video.example/a')
    // One that goes up later that evening waits for the next day's.
    up('c', new Date('2027-01-13T20:00:00Z'))
    await sweepYouTubeEmails(new Date('2027-01-13T21:00:00Z'))
    expect(mail).toHaveBeenCalledTimes(1)
    await sweepYouTubeEmails(new Date('2027-01-14T19:00:00Z'))
    expect(subjects()[1]).toBe('1 video went up on YouTube')
  })

  it('is not sent when the owner turned the emails off', async () => {
    await setReminders('owner', await workspace(), false)
    up('a', ago(60))
    await sweepYouTubeEmails(new Date('2027-01-13T19:00:00Z'))
    expect(mail).not.toHaveBeenCalled()
  })
})
