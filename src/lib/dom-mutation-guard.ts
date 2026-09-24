/**
 * Keeps React alive when something outside the bundle rewrites the DOM.
 *
 * Chrome's built-in page translation replaces text nodes with `<font>` wrappers,
 * and some extensions move nodes around the same way. React still holds the
 * originals, so its next commit calls `removeChild` or `insertBefore` against a
 * parent that no longer owns them, the browser throws a `NotFoundError`, and the
 * nearest error boundary replaces the whole page with "Something went wrong".
 * On 2026-09-20 a user on auto-translate hit that on /login,
 * /oauth/consent and /connections in a single session.
 *
 * #1296 stopped *reporting* those errors; this stops them *happening*. It is the
 * workaround from facebook/react#11538: when the node is not actually a child of
 * the parent React is operating on, skip the operation instead of throwing. The
 * DOM is already out of React's hands at that point, so skipping loses nothing
 * the throw would not have lost too, and the page keeps working.
 *
 * Translation is deliberately NOT disabled (`translate="no"`): Antwork only
 * ships en/es, and a reader in any other language needs the browser to
 * translate for them.
 *
 * Plain-JS source, not a TS function, because it is inlined into the root
 * layout's `<head>` and must run before React hydrates. A function's
 * `toString()` would ship whatever the compiler emitted for it; this string is
 * exactly what runs, and the unit test evaluates the same string.
 */
export const DOM_MUTATION_GUARD_SOURCE = `(function (N) {
  if (!N || !N.prototype || N.prototype.__antworkDomGuard) return;
  var proto = N.prototype;
  proto.__antworkDomGuard = true;
  var removeChild = proto.removeChild;
  proto.removeChild = function (child) {
    if (child && child.parentNode !== this) {
      if (typeof console !== 'undefined') {
        console.warn('[dom-guard] removeChild skipped: node was moved by something outside React (page translation or an extension)');
      }
      return child;
    }
    return removeChild.apply(this, arguments);
  };
  var insertBefore = proto.insertBefore;
  proto.insertBefore = function (newNode, referenceNode) {
    if (referenceNode && referenceNode.parentNode !== this) {
      if (typeof console !== 'undefined') {
        console.warn('[dom-guard] insertBefore skipped: reference node was moved by something outside React (page translation or an extension)');
      }
      return newNode;
    }
    return insertBefore.apply(this, arguments);
  };
})(typeof Node === 'undefined' ? null : Node);`
