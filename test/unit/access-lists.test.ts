import { parseAccessLists } from '@/lib/access-lists'

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64')

describe('parseAccessLists', () => {
  it('reads every list, trimming values and lower-casing emails', () => {
    const lists = parseAccessLists(
      encode({ internalEmails: [' Someone@Example.com '], scopeReviewUids: [' Uid1 '], gatedTesterEmails: ['', 'a@b.co'] })
    )
    expect(lists.internalEmails).toEqual(['someone@example.com'])
    expect(lists.scopeReviewUids).toEqual(['Uid1'])
    expect(lists.gatedTesterEmails).toEqual(['a@b.co'])
    expect(lists.devAllowedUsers).toEqual([])
  })

  it.each([undefined, '', 'not base64 json', encode('a string'), encode({ internalEmails: 'not a list' })])(
    'reads %p as empty lists',
    (value) => {
      const lists = parseAccessLists(value as string | undefined)
      expect(Object.values(lists).every((list) => list.length === 0)).toBe(true)
    }
  )
})

describe('the dev allowlist', () => {
  const original = process.env.NEXT_PUBLIC_ACCESS_LISTS

  afterEach(() => {
    process.env.NEXT_PUBLIC_ACCESS_LISTS = original
    jest.resetModules()
  })

  it('locks the real dev project when the lists are missing, instead of opening it', () => {
    delete process.env.NEXT_PUBLIC_ACCESS_LISTS
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { getConfig } = require('@/lib/config')
      const users: string[] = getConfig().allowedUsers
      expect(users.length).toBeGreaterThan(0)
      expect(users).toEqual(['nobody@invalid'])
    })
  })

  it('uses the configured list when there is one', () => {
    process.env.NEXT_PUBLIC_ACCESS_LISTS = encode({ devAllowedUsers: ['Dev@Example.com'] })
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { getConfig } = require('@/lib/config')
      expect(getConfig().allowedUsers).toEqual(['dev@example.com'])
    })
  })
})
