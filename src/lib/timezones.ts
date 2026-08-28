/**
 * IANA timezone list for the two places that pick one: creating a workspace,
 * and editing it afterwards.
 *
 * It lived inside the create modal until the identity modal needed the same
 * list. Two copies of a ~400-entry enumeration is two chances for the labels
 * to drift, and the label format is the part a user compares across screens.
 */

let zoneCache: Array<{ id: string; label: string }> | null = null

/**
 * `Intl.supportedValuesOf` is not in this project's TS lib target, and widening
 * the target to reach one function is a bigger change than naming it here.
 */
type IntlWithSupportedValues = typeof Intl & {
  supportedValuesOf?: (key: 'timeZone') => string[]
}

/**
 * Every zone the runtime knows, each labelled with its current offset.
 *
 * Built once and lazily: the list is ~400 entries and each label costs an Intl
 * format, which is not something to pay on a render that may never open a
 * modal.
 */
export function timezoneOptions(): Array<{ id: string; label: string }> {
  if (zoneCache) return zoneCache

  const enumerate = (Intl as IntlWithSupportedValues).supportedValuesOf
  const supported =
    typeof enumerate === 'function'
      ? enumerate('timeZone')
      : // A runtime without the enumeration still gets the zone it is in, which
        // is the one nearly everybody wants.
        [resolveLocalZone()]

  const built = supported.map((id: string) => ({ id, label: zoneLabel(id) }))

  zoneCache = built
  return built
}

/** `Europe/Madrid · GMT+2`, or the bare id where the formatter refuses it. */
export function zoneLabel(id: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en', {
      timeZone: id,
      timeZoneName: 'shortOffset',
    }).formatToParts(new Date())
    const offset = parts.find((part) => part.type === 'timeZoneName')?.value
    return offset ? `${id} · ${offset}` : id
  } catch {
    // error-reporting: log-only — a zone the formatter rejects still belongs
    // in the list under its own name.
    return id
  }
}

export function resolveLocalZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    // error-reporting: log-only — UTC is a correct answer, just not a local one.
    return 'UTC'
  }
}
