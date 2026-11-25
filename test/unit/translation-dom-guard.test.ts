import { installTranslationDomGuard, isTranslatedPage } from '@/lib/translation-dom-guard'

// A stand-in for Node.prototype whose originals throw the way the DOM does.
function fakeProto() {
  const calls: string[] = []
  const proto = {
    removeChild(this: unknown, child: { parentNode: unknown }) {
      calls.push('removeChild')
      if (child.parentNode !== this) throw new Error("NotFoundError: Failed to execute 'removeChild' on 'Node'")
      return child
    },
    insertBefore(this: unknown, node: { parentNode: unknown }, reference: { parentNode: unknown } | null) {
      calls.push('insertBefore')
      if (reference && reference.parentNode !== this) {
        throw new Error("NotFoundError: Failed to execute 'insertBefore' on 'Node'")
      }
      return node
    },
  }
  return { proto, calls }
}

function setup(rootClass: string) {
  const { proto, calls } = fakeProto()
  let className = rootClass
  const warn = jest.fn()
  installTranslationDomGuard({ proto, rootClassName: () => className, warn })
  const parent = Object.create(proto)
  const elsewhere = Object.create(proto)
  return { proto, calls, parent, elsewhere, warn, setClass: (c: string) => (className = c) }
}

describe('isTranslatedPage', () => {
  it.each(['translated-ltr', 'translated-rtl', 'js translated-rtl'])('true for %s', (c) => {
    expect(isTranslatedPage(c)).toBe(true)
  })
  it.each(['', 'dark', 'not-translated-ltrx'])('false for "%s"', (c) => {
    expect(isTranslatedPage(c)).toBe(false)
  })
})

describe('installTranslationDomGuard', () => {
  it('skips a removeChild of a moved node on a translated page', () => {
    const { proto, parent, elsewhere, warn } = setup('translated-rtl')
    const moved = { parentNode: elsewhere }
    expect(proto.removeChild.call(parent, moved)).toBe(moved)
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('skips an insertBefore against a moved reference on a translated page', () => {
    const { proto, parent, elsewhere, warn } = setup('translated-ltr')
    const node = { parentNode: null }
    expect(proto.insertBefore.call(parent, node, { parentNode: elsewhere })).toBe(node)
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('still throws on an untranslated page, so a real bug reaches Error Tracking', () => {
    const { proto, parent, elsewhere, warn } = setup('')
    expect(() => proto.removeChild.call(parent, { parentNode: elsewhere })).toThrow('NotFoundError')
    expect(() => proto.insertBefore.call(parent, { parentNode: null }, { parentNode: elsewhere })).toThrow(
      'NotFoundError'
    )
    expect(warn).not.toHaveBeenCalled()
  })

  it('reads the class at call time, not install time', () => {
    const { proto, parent, elsewhere, setClass } = setup('')
    setClass('translated-ltr')
    const moved = { parentNode: elsewhere }
    expect(proto.removeChild.call(parent, moved)).toBe(moved)
  })

  it('passes ordinary calls to the originals', () => {
    const { proto, calls, parent } = setup('translated-ltr')
    const child = { parentNode: parent }
    expect(proto.removeChild.call(parent, child)).toBe(child)
    expect(proto.insertBefore.call(parent, { parentNode: null }, null)).toEqual({ parentNode: null })
    expect(calls).toEqual(['removeChild', 'insertBefore'])
  })

  it('installs once', () => {
    const { proto } = fakeProto()
    expect(installTranslationDomGuard({ proto, rootClassName: () => '' })).toBe(true)
    const patched = proto.removeChild
    expect(installTranslationDomGuard({ proto, rootClassName: () => '' })).toBe(false)
    expect(proto.removeChild).toBe(patched)
  })
})
