import { pickerConnectedIds } from '@/lib/socials/picker-connected-ids'

const doc = (id: string, accountId: unknown) => ({ id, data: () => ({ accountId }) })
const docs = [doc('Ex4mpleAcc0untId0004', 'urn-personal'), doc('Ex4mpleAcc0untId0005', 12345)]

describe('pickerConnectedIds', () => {
  it('greys out every connected account outside a reconnect', () => {
    expect(pickerConnectedIds(docs, undefined)).toEqual(['urn-personal', '12345'])
  })

  it('leaves the reconnect target pickable when the session carries its doc id', () => {
    // What the web app and MCP both send, and what used to match nothing.
    expect(pickerConnectedIds(docs, 'Ex4mpleAcc0untId0004')).toEqual(['12345'])
  })

  it('still accepts a platform account id', () => {
    expect(pickerConnectedIds(docs, '12345')).toEqual(['urn-personal'])
  })

  it('ignores an empty or non-string reauth id', () => {
    expect(pickerConnectedIds(docs, '')).toEqual(['urn-personal', '12345'])
    expect(pickerConnectedIds(docs, 42)).toEqual(['urn-personal', '12345'])
  })
})
