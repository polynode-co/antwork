/**
 * Queue import (`src/lib/posts/import/`): another scheduler's CSV export, read
 * by its preset, planned against the workspace's accounts, written row by row.
 *
 * Fixtures follow each tool's documented template (2026-11-07): Metricool's
 * bulk CSV, Buffer's bulk upload, Hootsuite's headerless Bulk Composer,
 * Pinterest's bulk create, Publer's import.
 */

import { parseCsv, sniffDelimiter } from '@/lib/posts/import/csv'
import { detectPreset, extractRows, guessMapping, inferDateOrder, parseDateTime, readFile } from '@/lib/posts/import/presets'
import { isImportable, planImport, platformsNeedingChoice, type ImportAccount } from '@/lib/posts/import/plan'

const METRICOOL = [
  'Text,Date,Time,Draft,Facebook,Twitter/X,LinkedIn,GBP,Instagram,Pinterest,TikTok,YouTube,Threads,Bluesky,Picture Url 1,Picture Url 2,Pinterest Board,Pinterest Pin Title,Pinterest Pin Link,Instagram Post Type,YouTube Video Title',
  '"Launch day, finally 🚀",2026-12-01,10:30:00,FALSE,FALSE,TRUE,FALSE,FALSE,TRUE,FALSE,FALSE,FALSE,FALSE,FALSE,https://cdn.example.com/a.jpg,,,,,REEL,',
  'Pin this,2026-12-02,09:00:00,FALSE,FALSE,FALSE,FALSE,FALSE,FALSE,TRUE,FALSE,FALSE,FALSE,FALSE,https://cdn.example.com/p.png,,Recipes,Best soup,https://example.com/soup,,',
  'A story,2026-12-03,08:00:00,TRUE,FALSE,FALSE,FALSE,FALSE,TRUE,FALSE,FALSE,FALSE,FALSE,FALSE,https://cdn.example.com/s.jpg,,,,,STORY,',
].join('\n')

const BUFFER = ['Text,Image URL,Tags,Posting Time', 'Morning thought,,news,2026-12-01 08:15', '"Two, lines\nhere",https://cdn.example.com/b.jpg,,2026-12-02 09:00'].join('\r\n')

const HOOTSUITE = ['01/12/2026 10:00,Hello from Hootsuite,https://example.com', '13/12/2026 18:30,No link here,N/A'].join('\n')

const PINTEREST = [
  'Title,Media URL,Pinterest board,Thumbnail,Description,Link,Publish date,Keywords',
  'Soup,https://cdn.example.com/soup.jpg,Recipes,,Warm soup for winter,https://example.com/soup,2026-12-05T12:00:00Z,soup',
].join('\n')

const PUBLER = [
  'Date,Text,Link,Media,Title,Label(s),Alt Text(s),Board/Album/Category,CTA,Subtype',
  '2026/12/04 14:00,Publer post,https://example.com/x,"https://cdn.example.com/1.jpg,https://cdn.example.com/2.jpg",,,,,,',
].join('\n')

const ACCOUNTS: ImportAccount[] = [
  { id: 'x1', platform: 'x', accountName: 'Brand', accountHandle: '@brand' },
  { id: 'ig1', platform: 'instagram', accountName: 'Brand IG', accountHandle: 'brand.ig' },
  { id: 'pin1', platform: 'pinterest', accountName: 'Brand Pins', accountHandle: 'brandpins' },
  { id: 'li1', platform: 'linkedin', accountName: 'Me', accountHandle: 'me' },
  { id: 'li2', platform: 'linkedin', accountName: 'Company', accountHandle: 'company' },
  { id: 'tt1', platform: 'tiktok', accountName: 'Brand TT', accountHandle: 'brandtt' },
]

const NOW = Date.UTC(2026, 10, 7, 12, 0)
const plan = (csv: string, opts: Partial<Parameters<typeof planImport>[2]> = {}) => {
  const file = readFile(parseCsv(csv))
  const rows = extractRows(file, file.mapping, opts.timeZone === 'America/New_York' ? 'mdy' : 'dmy')
  return {
    file,
    rows,
    planned: planImport(rows, ACCOUNTS, {
      timeZone: 'Europe/Madrid',
      mode: 'schedule',
      accountForPlatform: {},
      defaultAccountIds: [],
      now: NOW,
      ...opts,
    }),
  }
}

describe('csv', () => {
  it('reads quotes, escaped quotes, newlines in a cell, CRLF and a BOM, and drops blank lines', () => {
    expect(parseCsv('﻿a,b\r\n"x, ""y""","line1\nline2"\r\n\r\n')).toEqual([
      ['a', 'b'],
      ['x, "y"', 'line1\nline2'],
    ])
  })

  it('sniffs semicolons (Excel in Europe) and tabs', () => {
    expect(sniffDelimiter('a;b;c\n1;2;3')).toBe(';')
    expect(sniffDelimiter('a\tb\n1\t2')).toBe('\t')
    expect(parseCsv('a;"b;c"\n1;2')).toEqual([['a', 'b;c'], ['1', '2']])
  })
})

describe('presets are recognised by their headers', () => {
  it.each([
    [METRICOOL, 'metricool'],
    [BUFFER, 'buffer'],
    [HOOTSUITE, 'hootsuite'],
    [PINTEREST, 'pinterest'],
    [PUBLER, 'publer'],
    ['caption,when,image\nhi,2026-12-01 10:00,', 'generic'],
  ])('%#', (csv, preset) => {
    expect(detectPreset(parseCsv(csv)[0])).toBe(preset)
  })
})

describe('dates', () => {
  it('reads ISO with an offset as an instant and the rest as wall-clock', () => {
    expect(parseDateTime('2026-12-05T12:00:00Z', '', 'dmy')).toEqual({ kind: 'instant', ms: Date.UTC(2026, 11, 5, 12) })
    expect(parseDateTime('2026-12-01', '10:30:00', 'dmy')).toMatchObject({ kind: 'wall', month: 12, day: 1, hour: 10, minute: 30 })
    expect(parseDateTime('12/01/2026 3:05 PM', '', 'mdy')).toMatchObject({ month: 12, day: 1, hour: 15, minute: 5 })
    expect(parseDateTime('12/01/2026', '', 'dmy')).toMatchObject({ month: 1, day: 12 })
    expect(parseDateTime('', '', 'dmy')).toBeNull()
    expect(parseDateTime('next friday', '', 'dmy')).toBeUndefined()
    expect(parseDateTime('2026-13-01', '', 'dmy')).toBeUndefined()
  })

  it('infers day/month order from a date that can only be read one way', () => {
    expect(inferDateOrder(['01/12/2026', '13/12/2026'])).toBe('dmy')
    expect(inferDateOrder(['12/13/2026'])).toBe('mdy')
    expect(inferDateOrder(['01/02/2026'])).toBeNull()
  })
})

describe('Metricool', () => {
  it('turns the network columns into platforms, pictures into media and per-network fields into options', () => {
    const { rows } = plan(METRICOOL)
    expect(rows[0]).toMatchObject({ line: 2, text: 'Launch day, finally 🚀', platforms: ['x', 'instagram'], mediaUrls: ['https://cdn.example.com/a.jpg'] })
    expect(rows[1].perPlatform.pinterest).toEqual({ board: 'Recipes', title: 'Best soup', link: 'https://example.com/soup' })
    expect(rows[2]).toMatchObject({ draft: true, perPlatform: { instagram: { publishType: 'story' } } })
  })

  it('plans each row onto the matching accounts, in the chosen zone', () => {
    const { planned } = plan(METRICOOL)
    expect(planned[0].targets.map((t) => t.accountId)).toEqual(['x1', 'ig1'])
    // 10:30 in Madrid on 1 December is 09:30 UTC.
    expect(planned[0].scheduledFor).toBe('2026-12-01T09:30:00.000Z')
    expect(planned[0].asDraft).toBe(false)
    expect(planned[1].targets[0]).toEqual({
      accountId: 'pin1',
      platform: 'pinterest',
      options: { title: 'Best soup', link: 'https://example.com/soup', board: 'Recipes' },
    })
    expect(planned[2]).toMatchObject({ asDraft: true, targets: [{ accountId: 'ig1', options: { publishType: 'story' } }] })
    expect(planned.every(isImportable)).toBe(true)
  })
})

describe('per-channel files (Buffer, Hootsuite)', () => {
  it('need the user to pick accounts, then go to every picked one', () => {
    const before = plan(BUFFER)
    expect(before.planned.every((r) => r.issues.some((i) => i.code === 'no_account'))).toBe(true)
    const after = plan(BUFFER, { defaultAccountIds: ['x1'] })
    expect(after.planned.map((r) => r.targets.map((t) => t.accountId))).toEqual([['x1'], ['x1']])
    expect(after.rows[1]).toMatchObject({ text: 'Two, lines\nhere', mediaUrls: ['https://cdn.example.com/b.jpg'] })
  })

  it('Hootsuite: headerless, link appended to the message unless N/A', () => {
    const { rows, file } = plan(HOOTSUITE, { defaultAccountIds: ['x1'] })
    expect(file.preset).toBe('hootsuite')
    expect(rows[0]).toMatchObject({ line: 1, text: 'Hello from Hootsuite\n\nhttps://example.com' })
    expect(rows[1]).toMatchObject({ line: 2, text: 'No link here', when: { kind: 'wall', day: 13, month: 12 } })
  })
})

describe('Pinterest and Publer', () => {
  it('Pinterest: the row is a pin with its title, board and destination link', () => {
    const { planned } = plan(PINTEREST)
    expect(planned[0]).toMatchObject({
      text: 'Warm soup for winter',
      scheduledFor: '2026-12-05T12:00:00.000Z',
      targets: [{ accountId: 'pin1', options: { title: 'Soup', board: 'Recipes', link: 'https://example.com/soup' } }],
    })
  })

  it('Publer: several media links in one cell, link joins the caption', () => {
    const { rows } = plan(PUBLER, { defaultAccountIds: ['ig1'] })
    expect(rows[0].mediaUrls).toEqual(['https://cdn.example.com/1.jpg', 'https://cdn.example.com/2.jpg'])
    expect(rows[0].text).toBe('Publer post\n\nhttps://example.com/x')
  })
})

describe('the planner keeps every row, fails rows alone', () => {
  const generic = (body: string) => `text,date,network,account,image\n${body}`

  it('a past time, no date, TikTok and missing media become drafts with a reason', () => {
    const { planned } = plan(
      generic(
        [
          'old,2026-01-01 10:00,x,,',
          'undated,,x,,',
          'tiktok,2026-12-01 10:00,tiktok,,https://cdn.example.com/v.mp4',
          'no picture,2026-12-01 10:00,instagram,,',
        ].join('\n')
      )
    )
    expect(planned.map((r) => [r.asDraft, r.issues.map((i) => i.code)])).toEqual([
      [true, ['past_date_draft']],
      [true, ['no_date_draft']],
      [true, ['tiktok_settings_draft']],
      [true, ['media_required_draft']],
    ])
    expect(planned.every(isImportable)).toBe(true)
  })

  it('an unreadable date, an empty row and an unknown account are skipped', () => {
    const { planned } = plan(generic(['bad,someday,x,,', ',2026-12-01 10:00,x,,', 'who,2026-12-01 10:00,,@nobody,'].join('\n')))
    expect(planned.map((r) => r.issues.map((i) => i.code))).toEqual([['bad_date'], ['empty'], ['account_not_found']])
    expect(planned.some(isImportable)).toBe(false)
  })

  it('matches an account by handle, and asks which one when a network has several', () => {
    const { planned, rows } = plan(generic(['by handle,2026-12-01 10:00,,@brand.ig,https://cdn.example.com/a.jpg', 'linkedin,2026-12-01 10:00,linkedin,,'].join('\n')))
    expect(planned[0].targets.map((t) => t.accountId)).toEqual(['ig1'])
    expect(planned[1].issues.map((i) => i.code)).toEqual(['choose_account'])
    expect(platformsNeedingChoice(rows, ACCOUNTS)).toEqual(['linkedin'])
    const chosen = plan(generic('linkedin,2026-12-01 10:00,linkedin,,'), { accountForPlatform: { linkedin: 'li2' } })
    expect(chosen.planned[0].targets.map((t) => t.accountId)).toEqual(['li2'])
  })

  it('a network with no account is left out with a warning, the rest of the row stays', () => {
    const { planned } = plan(generic('both,2026-12-01 10:00,"x,bluesky",,'))
    expect(planned[0].targets.map((t) => t.platform)).toEqual(['x'])
    expect(planned[0].issues).toEqual([{ code: 'not_connected', level: 'warning', platform: 'bluesky' }])
  })

  it('drafts mode writes every row as a draft, keeping its time as the proposal', () => {
    const { planned } = plan(generic('later,2026-12-01 10:00,x,,'), { mode: 'draft' })
    expect(planned[0]).toMatchObject({ asDraft: true, scheduledFor: '2026-12-01T09:00:00.000Z', issues: [] })
  })
})

describe('generic mapping', () => {
  it('guesses columns from common header names, numbered media columns included', () => {
    expect(guessMapping(['Caption', 'Publish date', 'Image 1', 'Image 2', 'Channel'])).toEqual({
      text: [0],
      date: [1],
      platform: [4],
      media: [2, 3],
    })
  })
})
