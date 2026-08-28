import { buildAnalyticsCsv, csvField, csvFilename } from '@/lib/metrics/analytics-csv'
import type { PerformanceRow } from '@/lib/metrics/performance'

const row = (over: Partial<PerformanceRow>): PerformanceRow => ({
  postId: 'p',
  platform: 'linkedin',
  text: 'hello',
  publishedAt: '2026-08-01T09:00:00.000Z',
  metrics: {} as PerformanceRow['metrics'],
  engagement: null,
  rate: null,
  degraded: [],
  ...over,
})

describe('csvField', () => {
  it('escapes the separator, quotes and newlines', () => {
    // A post body contains all three routinely, and one unescaped comma shifts
    // every later column on that row under the wrong header.
    expect(csvField('a,b')).toBe('"a,b"')
    expect(csvField('she said "no"')).toBe('"she said ""no"""')
    expect(csvField('line one\nline two')).toBe('"line one\nline two"')
  })

  it('neutralises a formula', () => {
    // Excel and Sheets execute a cell opening with = + - @ on open, and post
    // text is anyone's to write.
    expect(csvField('=1+1')).toBe('"\'=1+1"')
    expect(csvField('@SUM(A1)')).toBe('"\'@SUM(A1)"')
    expect(csvField('+34 600 000 000')).toBe('"\'+34 600 000 000"')
  })

  it('leaves an empty cell empty rather than quoting nothing', () => {
    expect(csvField(null)).toBe('')
    expect(csvField(undefined)).toBe('')
    expect(csvField('')).toBe('')
  })

  it('keeps ordinary text and numbers unremarkable', () => {
    expect(csvField('hello')).toBe('"hello"')
    expect(csvField(42)).toBe('"42"')
    expect(csvField(0)).toBe('"0"')
  })
})

describe('buildAnalyticsCsv', () => {
  it('writes a header even with no rows', () => {
    const csv = buildAnalyticsCsv([])
    expect(csv.split('\n')).toHaveLength(1)
    expect(csv).toContain('engagement_rate')
  })

  it('leaves an unmeasurable counter blank rather than writing 0', () => {
    // THE POINT. A spreadsheet will average a zero; it cannot average a blank.
    const csv = buildAnalyticsCsv([
      row({
        metrics: {
          impressions: { state: 'unsupported' },
          likes: { state: 'measured', value: 12 },
        } as unknown as PerformanceRow['metrics'],
      }),
    ])
    const cells = csv.split('\n')[1].split(',')
    expect(cells[3]).toBe('') // impressions
    expect(cells[4]).toBe('"12"') // likes
  })

  it('falls back to reach when impressions are unavailable', () => {
    const csv = buildAnalyticsCsv([
      row({
        metrics: {
          reach: { state: 'measured', value: 900 },
        } as unknown as PerformanceRow['metrics'],
      }),
    ])
    expect(csv.split('\n')[1].split(',')[3]).toBe('"900"')
  })

  it('writes the rate as a percentage, to two places', () => {
    // `PerformanceRow.rate` IS a percentage — 6.42 means 6.42%. The first
    // version of this test passed 0.0642 and still expected "6.42", which is
    // how a double conversion survived into three components.
    const csv = buildAnalyticsCsv([row({ rate: 6.42 })])
    expect(csv.split('\n')[1]).toContain('"6.42"')
  })

  it('does not scale a rate that is already a percentage', () => {
    const csv = buildAnalyticsCsv([row({ rate: 8.5 })])
    expect(csv.split('\n')[1]).not.toContain('850')
  })

  it('survives a post whose text would break the row', () => {
    const csv = buildAnalyticsCsv([row({ text: 'a,b\n"c"' })])
    // One data row, however many newlines the body carried — the quoting keeps
    // it inside its own field.
    expect(csv.startsWith('published_at')).toBe(true)
    expect(csv).toContain('"a,b\n""c"""')
  })
})

describe('csvFilename', () => {
  it('names the window it covers', () => {
    expect(csvFilename({ from: '2026-06-01', to: '2026-08-27' })).toBe(
      'antwork-analytics-2026-06-01-to-2026-08-27.csv'
    )
  })
})
