import { DOM_MUTATION_GUARD_SOURCE } from '@/lib/dom-mutation-guard'

/**
 * A minimal stand-in for `Node`: just enough parent bookkeeping to reproduce the
 * NotFoundError React hits when page translation moves a node it still tracks.
 */
class FakeNode {
  parentNode: FakeNode | null = null
  children: FakeNode[] = []

  removeChild(child: FakeNode): FakeNode {
    const i = this.children.indexOf(child)
    if (i === -1) throw new Error('NotFoundError: removeChild')
    this.children.splice(i, 1)
    child.parentNode = null
    return child
  }

  insertBefore(newNode: FakeNode, ref: FakeNode | null): FakeNode {
    const i = ref ? this.children.indexOf(ref) : this.children.length
    if (i === -1) throw new Error('NotFoundError: insertBefore')
    this.children.splice(i, 0, newNode)
    newNode.parentNode = this
    return newNode
  }

  append(child: FakeNode): FakeNode {
    return this.insertBefore(child, null)
  }
}

function install(target: unknown) {
  new Function('Node', DOM_MUTATION_GUARD_SOURCE)(target)
}

describe('DOM mutation guard', () => {
  let warn: jest.SpyInstance
  beforeAll(() => install(FakeNode))
  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => warn.mockRestore())

  it('still removes and inserts normally when the tree is intact', () => {
    const parent = new FakeNode()
    const a = parent.append(new FakeNode())
    const b = parent.insertBefore(new FakeNode(), a)
    expect(parent.children).toEqual([b, a])
    parent.removeChild(a)
    expect(parent.children).toEqual([b])
    expect(warn).not.toHaveBeenCalled()
  })

  it('skips removing a node something else already moved, instead of throwing', () => {
    const parent = new FakeNode()
    const translatedWrapper = new FakeNode()
    const text = parent.append(new FakeNode())
    // What Chrome translate does: rehome the text node under a <font>.
    parent.removeChild(text)
    translatedWrapper.append(text)

    expect(() => parent.removeChild(text)).not.toThrow()
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('skips inserting before a reference node that is no longer a child', () => {
    const parent = new FakeNode()
    const ref = parent.append(new FakeNode())
    parent.removeChild(ref)
    new FakeNode().append(ref)

    const node = new FakeNode()
    expect(parent.insertBefore(node, ref)).toBe(node)
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('installs once, and is a no-op where there is no Node (server)', () => {
    const before = FakeNode.prototype.removeChild
    install(FakeNode)
    expect(FakeNode.prototype.removeChild).toBe(before)
    expect(() => install(undefined)).not.toThrow()
  })
})
