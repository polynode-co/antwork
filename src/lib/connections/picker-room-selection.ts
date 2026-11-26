/**
 * The account picker's selection on a plan with a hard account limit (#3452).
 *
 * `slotsLeft` is the room the accounts route reports (`pickerRoom`), `paidIds`
 * the accounts already paid for here: ticking one again is a reconnect and
 * takes no slot, as the select routes count it. Null `slotsLeft` means no wall,
 * and the picker ticks everything not already connected, as it always did.
 *
 * Pure, so the rule is tested without rendering the modal.
 */
export interface PickerRoom {
  slotsLeft: number | null
  paidIds: ReadonlySet<string>
}

/** What starts ticked: every reconnect, then only as many additions as fit. */
export function initialRoomSelection(unconnected: readonly string[], room: PickerRoom): Set<string> {
  if (room.slotsLeft === null) return new Set(unconnected)
  const reconnects = unconnected.filter((id) => room.paidIds.has(id))
  const fresh = unconnected.filter((id) => !room.paidIds.has(id)).slice(0, room.slotsLeft)
  return new Set([...reconnects, ...fresh])
}

/**
 * How many ticked additions the plan has no room for. Above zero the picker
 * holds Connect and says why, because the select route could only refuse.
 */
export function additionsOverRoom(selected: Iterable<string>, room: PickerRoom): number {
  if (room.slotsLeft === null) return 0
  const additions = Array.from(selected).filter((id) => !room.paidIds.has(id)).length
  return Math.max(0, additions - room.slotsLeft)
}
