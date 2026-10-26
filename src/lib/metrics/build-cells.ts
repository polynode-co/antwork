import { CUMULATIVE_METRIC_FIELDS, type CumulativeMetricField } from '@/lib/platforms/common/metrics-fetch';
import type { PlatformMetrics } from '@/types/database';
import { capabilityFor, reachBasisFor, type CapabilityVariant } from './capabilities';
import { isNeverMeasured } from './unmeasured';
import {
  awaitingPermission,
  measured,
  neverFetched,
  unreadable,
  unsupported,
  type MetricCell,
} from './metric-model';

/**
 * Turn one stored `platformMetrics.<platform>` row into cells the UI can render
 * without ever inventing a number.
 *
 * This is the single place a stored value becomes a displayable one, which is
 * what makes the guarantee hold: `MetricTile` only accepts a `MetricCell`, and
 * only this function produces them.
 *
 * Precedence matters. The capability table is consulted BEFORE the stored value,
 * because the stored value is exactly what cannot be trusted — three years of
 * hardcoded zeros are sitting in Firestore right now. A field the platform
 * cannot report reads as `unsupported` no matter what number is next to it.
 */
export function buildMetricCells(
  platform: string,
  stored: PlatformMetrics | undefined,
  variant?: CapabilityVariant,
): Record<CumulativeMetricField, MetricCell> {
  const cells = {} as Record<CumulativeMetricField, MetricCell>;

  const degraded = new Set<CumulativeMetricField>(stored?.degradedFields ?? []);
  const inapplicable = new Set<CumulativeMetricField>(stored?.inapplicableFields ?? []);
  const asOf = toIso(stored?.fetchedAt);
  // A row's own `basis` wins over the table — it records what THIS read
  // measured, which is the point for X's scope and a mid-migration platform.
  const rowBasis = stored?.basis ?? {};

  for (const field of CUMULATIVE_METRIC_FIELDS) {
    const capability = capabilityFor(platform, field, variant);

    // The platform has no such endpoint. Renders as a dash with a reason,
    // regardless of any zero sitting in the document.
    //
    // An ABSENT row counts the same way, which is what `PlatformCapabilities`
    // has always documented ("absent = the platform never reports it at all")
    // and what this function did not do: falling through left LinkedIn's saves,
    // reach and bookmarks as `never_fetched`, so a 12-post card reported "37
    // counters not measured" about three fields LinkedIn has no endpoint for.
    // Every platform's row is partial by design — the completeness test allows
    // omission precisely because omission is meant to carry this meaning.
    if (!capability || !capability.supported) {
      cells[field] = unsupported(capability ? capability.reason : 'not_exposed_by_api');
      continue;
    }

    if (!stored) {
      cells[field] = neverFetched();
      continue;
    }

    // The platform has the field, this post's type cannot (watch time on a
    // photo, Instagram profile visits on a reel). The fetcher said so.
    if (inapplicable.has(field)) {
      cells[field] = unsupported('not_available_for_type');
      continue;
    }

    const value = stored.metrics?.[field];

    // The field's own basis first: LinkedIn's and Instagram's `reach` cell is
    // distinct people even though their headline number is impressions/views.
    const basis =
      field === 'impressions' || field === 'reach'
        ? rowBasis[field] ?? capability.basis ?? reachBasisFor(platform, variant)
        : undefined;

    // Withheld by the platform, never measured: the 0 (or the absent key, for a
    // field with no placeholder) is not a reading, so it must not reach the
    // screen as one. Keeps its basis so the label still says "Views".
    if (isNeverMeasured(platform, field, stored)) {
      cells[field] = awaitingPermission({ basis, asOf });
      continue;
    }

    if (value == null) {
      // Absent because the guard dropped it, or because this post predates the
      // field. Either way it was not measured.
      cells[field] = neverFetched();
      continue;
    }

    // Carried forward by `applyMonotonicGuard` after a failed read. Still shown
    // — a stale number beats a blank as long as the staleness is visible — but
    // never summed, and rendered with its age.
    cells[field] = degraded.has(field)
      ? unreadable(value, asOf)
      : measured(value, { basis, asOf });
  }

  return cells;
}

/** Firestore hands back a Timestamp, a Date, or (after JSON) a string. */
function toIso(value: unknown): string | undefined {
  if (!value) return undefined;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && value !== null && 'toDate' in value) {
    const d = (value as { toDate: () => Date }).toDate();
    return d instanceof Date ? d.toISOString() : undefined;
  }
  return undefined;
}
