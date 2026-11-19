import { derivedMetricsNoteFields, YOUTUBE_DERIVED_METRICS_NOTE } from '@/lib/metrics/derived-metrics-note'

describe('derivedMetricsNoteFields', () => {
  it('labels an answer with a YouTube account in view', () => {
    expect(derivedMetricsNoteFields({ accounts: [{ platform: 'instagram' }, { platform: 'youtube' }], rows: [] })).toEqual({
      derivedMetricsNote: YOUTUBE_DERIVED_METRICS_NOTE,
    })
  })

  it('labels an answer with a YouTube post in view', () => {
    expect(derivedMetricsNoteFields({ accounts: [], rows: [{ platform: 'youtube' }] }).derivedMetricsNote).toBe(YOUTUBE_DERIVED_METRICS_NOTE)
  })

  it('adds nothing without YouTube', () => {
    expect(derivedMetricsNoteFields({ accounts: [{ platform: 'tiktok' }], rows: [{ platform: 'x' }] })).toEqual({})
    expect(derivedMetricsNoteFields({})).toEqual({})
  })

  it('says the rates are Antwork\'s and the counts are YouTube\'s', () => {
    expect(YOUTUBE_DERIVED_METRICS_NOTE).toMatch(/calculated by Antwork from YouTube data/)
    expect(YOUTUBE_DERIVED_METRICS_NOTE).toMatch(/not provided by YouTube/)
  })
})
