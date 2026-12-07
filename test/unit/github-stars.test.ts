import { formatStars, getRepoStars, shownStars, STAR_THRESHOLD } from '@/lib/github-stars'

describe('github stars', () => {
  it('shows no number below the threshold, the count from it', () => {
    expect(shownStars(null)).toBeNull()
    expect(shownStars(0)).toBeNull()
    expect(shownStars(STAR_THRESHOLD - 1)).toBeNull()
    expect(shownStars(STAR_THRESHOLD)).toBe(STAR_THRESHOLD)
  })

  it('writes counts the way GitHub does', () => {
    expect(formatStars(312)).toBe('312')
    expect(formatStars(1234)).toBe('1.2k')
    expect(formatStars(12345)).toBe('12k')
  })

  describe('getRepoStars', () => {
    const realFetch = global.fetch
    afterEach(() => {
      global.fetch = realFetch
    })

    it('reads stargazers_count from the public API, cached an hour', async () => {
      const fetchMock = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ stargazers_count: 77 }) })
      global.fetch = fetchMock as never
      await expect(getRepoStars()).resolves.toBe(77)
      expect(fetchMock.mock.calls[0][0]).toBe('https://api.github.com/repos/polynode-co/antwork')
      expect(fetchMock.mock.calls[0][1].next).toEqual({ revalidate: 3600 })
    })

    it('falls back to no number on a non-200 or an error', async () => {
      global.fetch = jest.fn().mockResolvedValue({ ok: false }) as never
      await expect(getRepoStars()).resolves.toBeNull()
      global.fetch = jest.fn().mockRejectedValue(new Error('offline')) as never
      jest.spyOn(console, 'warn').mockImplementation(() => {})
      await expect(getRepoStars()).resolves.toBeNull()
    })
  })
})
