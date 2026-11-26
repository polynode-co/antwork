/**
 * Keeps React alive on a page the browser has translated.
 *
 * Chrome's built-in translation (and Edge's, the same engine) replaces our text
 * nodes with its own `<font>` wrappers. When React later removes or moves one of
 * the nodes it rendered, that node is no longer where React left it, and the
 * DOM throws `NotFoundError: Failed to execute 'removeChild' on 'Node'` (or the
 * `insertBefore` twin) in the commit phase. The nearest error boundary then
 * shows "Something went wrong" for a page that was fine. A known React issue
 * (facebook/react#11538) with no fix in React itself.
 *
 * Seen 2026-11-25 (#3315): one Chrome visitor with a non-English browser hit it
 * on `/` and `/home`, both caught by a boundary.
 *
 * The guard only acts when the call would throw because the node moved AND a
 * translator moved it: the page is marked translated (Chrome puts
 * `translated-ltr` / `translated-rtl` on `<html>`), or the node now sits inside
 * a `<font>`, the wrapper translators put text in and that we never render.
 * Anywhere else the original method runs untouched, so a genuine React or
 * portal bug on an untranslated page still throws and still reaches Error
 * Tracking.
 *
 * The `<font>` test exists because the class is not always there (#3426): on
 * 2026-11-26 an Android Chrome visitor's sign-in button changed state in a page
 * whose text sat in translator `<font>` wrappers, `<html>` carried no
 * `translated-*` class, and `insertBefore` threw through this guard three
 * times. The inline guard in `dom-mutation-guard.ts` was not in that call
 * chain either, so this one cannot rely on it.
 *
 * Error tier: log line. We know what this is and skipping the stale removal
 * recovers it.
 */

const TRANSLATED_CLASS = /\btranslated-(?:ltr|rtl)\b/

/** Marks a prototype already patched, so a remount never wraps it twice. */
const INSTALLED = Symbol.for('antwork.translationDomGuard')

interface GuardableNode {
  parentNode: unknown
}

interface GuardablePrototype {
  removeChild: (this: unknown, child: GuardableNode) => unknown
  insertBefore: (this: unknown, node: GuardableNode, reference: GuardableNode | null) => unknown
  [INSTALLED]?: boolean
}

interface GuardDeps {
  proto: GuardablePrototype
  /** `<html>`'s class list as a string, read at the moment of the call. */
  rootClassName: () => string
  warn?: (...args: unknown[]) => void
}

export function isTranslatedPage(rootClassName: string): boolean {
  return TRANSLATED_CLASS.test(rootClassName)
}

/** True when `node` now sits inside a translator's `<font>` wrapper. */
export function isInTranslatorWrapper(node: GuardableNode): boolean {
  const parent = node.parentNode as { nodeName?: unknown } | null | undefined
  return typeof parent?.nodeName === 'string' && parent.nodeName.toUpperCase() === 'FONT'
}

/**
 * Patch `removeChild` and `insertBefore` on `proto`. Returns false when it was
 * already installed. The patch stays for the life of the page: an unpatch on
 * unmount would race React's own commits.
 */
export function installTranslationDomGuard(deps: GuardDeps): boolean {
  const { proto, rootClassName } = deps
  const warn = deps.warn ?? ((...args: unknown[]) => console.warn(...args))
  if (proto[INSTALLED]) {
    return false
  }
  const translatorMoved = (node: GuardableNode) => isTranslatedPage(rootClassName()) || isInTranslatorWrapper(node)

  const originalRemoveChild = proto.removeChild
  proto.removeChild = function (this: unknown, child: GuardableNode) {
    if (child && child.parentNode !== this && translatorMoved(child)) {
      warn('[translation-dom-guard] skipped removeChild of a node the page translation moved')
      return child
    }
    return originalRemoveChild.call(this, child)
  }

  const originalInsertBefore = proto.insertBefore
  proto.insertBefore = function (this: unknown, node: GuardableNode, reference: GuardableNode | null) {
    if (reference && reference.parentNode !== this && translatorMoved(reference)) {
      warn('[translation-dom-guard] skipped insertBefore against a node the page translation moved')
      return node
    }
    return originalInsertBefore.call(this, node, reference)
  }

  proto[INSTALLED] = true
  return true
}

/** Install on the real DOM. A no-op on the server. */
export function installBrowserTranslationDomGuard(): void {
  if (typeof window === 'undefined' || typeof Node === 'undefined') {
    return
  }
  installTranslationDomGuard({
    proto: Node.prototype as unknown as GuardablePrototype,
    rootClassName: () => document.documentElement.className,
  })
}
