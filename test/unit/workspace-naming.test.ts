/**
 * A workspace takes its first account's name while it still has the one
 * nobody chose.
 *
 * Workspaces kept "My brand" or "My Workspace" unless renamed.
 * Claude, reading "My brand" as not the user's brand, created a second empty
 * workspace beside the one holding their Instagram.
 */
import { readdirSync, readFileSync, statSync } from 'fs'
import { join } from 'path'

const updates: Array<Record<string, unknown>> = []
let workspaceName: string | undefined
let accountDocs: Array<Record<string, unknown>> = []

jest.mock('firebase-admin/firestore', () => ({
  FieldValue: { increment: (n: number) => ({ increment: n }) },
  Timestamp: { now: () => 'NOW' },
}))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) =>
      name === 'workspaces'
        ? {
            doc: () => ({
              get: async () => ({ exists: workspaceName !== undefined, get: () => workspaceName }),
              update: async (data: Record<string, unknown>) => {
                updates.push(data)
              },
            }),
          }
        : { where: () => ({ get: async () => ({ docs: accountDocs.map((d) => ({ data: () => d })) }) }) },
  }),
}))

import {
  isPlaceholderWorkspaceName,
  nameWorkspaceAfterAccount,
  pickWorkspaceName,
} from '@/lib/workspace-naming'

const at = (ms: number) => ({ toMillis: () => ms })

describe('pickWorkspaceName', () => {
  it('uses the account the user connected', () => {
    expect(pickWorkspaceName([{ accountName: '_example_brand', isActive: true, connectedAt: at(1) }])).toBe(
      '_example_brand'
    )
  })

  it('prefers a page or organisation over a personal profile', () => {
    expect(
      pickWorkspaceName([
        { accountName: 'Jordan Example', accountType: 'personal', isActive: true, connectedAt: at(1) },
        { accountName: 'EXAMPLE CO', accountType: 'organization', isActive: true, connectedAt: at(2) },
      ])
    ).toBe('EXAMPLE CO')
  })

  it('takes the earliest-connected when no account is a brand', () => {
    expect(
      pickWorkspaceName([
        { accountName: 'second', isActive: true, connectedAt: at(2) },
        { accountName: 'first', isActive: true, connectedAt: at(1) },
      ])
    ).toBe('first')
  })

  it('ignores inactive accounts, strips a leading @, and caps the length', () => {
    expect(pickWorkspaceName([{ accountName: 'gone', isActive: false }])).toBeNull()
    expect(pickWorkspaceName([{ accountName: '@shop', isActive: true }])).toBe('shop')
    expect(pickWorkspaceName([{ accountName: 'x'.repeat(100), isActive: true }])).toHaveLength(60)
  })

  it('never picks a placeholder', () => {
    expect(pickWorkspaceName([{ accountName: 'My brand', isActive: true }])).toBeNull()
  })
})

describe('nameWorkspaceAfterAccount', () => {
  beforeEach(() => {
    updates.length = 0
    workspaceName = 'My brand'
    accountDocs = [{ accountName: '_example_brand', isActive: true, connectedAt: at(1) }]
  })

  it.each(['My brand', 'My Workspace'])('renames a "%s" workspace and bumps brandVersion', async (name) => {
    workspaceName = name
    await nameWorkspaceAfterAccount('w1')
    expect(updates).toEqual([{ name: '_example_brand', brandVersion: { increment: 1 }, updatedAt: 'NOW' }])
  })

  it('never touches a name the user chose', async () => {
    workspaceName = 'Fine Print'
    await nameWorkspaceAfterAccount('w1')
    expect(updates).toEqual([])
  })

  it('does nothing without a usable account or a workspace', async () => {
    accountDocs = []
    await nameWorkspaceAfterAccount('w1')
    workspaceName = undefined
    await nameWorkspaceAfterAccount('w1')
    await nameWorkspaceAfterAccount(undefined)
    expect(updates).toEqual([])
  })

  it('recognises the placeholders', () => {
    expect(isPlaceholderWorkspaceName(' My brand ')).toBe(true)
    expect(isPlaceholderWorkspaceName('My Workspace')).toBe(true)
    expect(isPlaceholderWorkspaceName('Acme')).toBe(false)
  })
})

describe('every connect callback names the workspace', () => {
  const root = join(process.cwd(), 'src/app/api/socials')
  const routes: string[] = []
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const p = join(dir, entry)
      if (statSync(p).isDirectory()) walk(p)
      else if (entry === 'route.ts') routes.push(p)
    }
  }
  walk(root)
  const connecting = routes.filter((p) => readFileSync(p, 'utf8').includes('await captureSocialConnected({'))

  it('finds the connect callbacks', () => {
    expect(connecting.length).toBeGreaterThanOrEqual(11)
  })

  it.each(connecting.map((p) => [p.slice(root.length + 1)]))('%s', (rel) => {
    const src = readFileSync(join(root, rel), 'utf8')
    const capture = src.indexOf('await captureSocialConnected({')
    const naming = src.indexOf('await nameWorkspaceAfterAccount(')
    expect(naming).toBeGreaterThan(capture)
  })
})
