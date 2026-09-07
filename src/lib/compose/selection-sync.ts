/**
 * Should the draft document's account list replace the current selection?
 *
 * The compose canvas seeds its account selection from the draft it is editing.
 * In compose mode the draft carries exactly ONE account (`accountId`), so
 * applying it to a selection that already has several can only shrink it.
 *
 * That mattered because the draft is also written BY the selection: picking the
 * first account calls `onDraftUpdate({ accountId })`, and the draft comes back
 * carrying it. Re-seeding on that echo dropped every account picked in the
 * meantime — a race exactly one Firestore round trip wide, so picking two
 * accounts quickly lost the second and picking them slowly did not.
 *
 * The consequence was silent. The request carried one account, the server had
 * nothing to reject, and the composer showed a plain green success — so a post
 * meant for two accounts went to one and said it had worked.
 *
 * The rule: an account list that is already fully selected tells us nothing we
 * do not know, so it is an echo and must not be applied. Anything else is a
 * genuinely different draft and should seed the selection — including an empty
 * list, which is how the canvas clears after a post is sent.
 */
export function shouldApplyDraftSelection(
  current: readonly string[],
  fromDraft: readonly string[]
): boolean {
  if (fromDraft.length === 0) return true;
  return !fromDraft.every((id) => current.includes(id));
}
