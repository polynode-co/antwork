import fs from 'fs';
import path from 'path';

/**
 * The analytics custom range uses the product's own calendar.
 *
 * It used two `input[type=date]`, which render as three different controls
 * across browsers and none of them is this product's grid — so the one place
 * in the app where you pick a date range looked nothing like the place where
 * you pick a publish date. Picking a fortnight also meant opening two native
 * pickers and keeping their order straight yourself.
 *
 * `CalendarDayButton` had styled `range_start`, `range_middle` and `range_end`
 * from the day it was written; the only thing stopping range mode was
 * `CalendarProps` pinning `selected` to a bare `Date`, because
 * `Omit<DayPickerProps,'locale'>` collapses react-day-picker's own union.
 *
 * Asserted on source: rendering react-day-picker needs a DOM and this repo has
 * no jsdom test setup, so what is worth pinning is that the native inputs do
 * not come back and that both calendar modes stay typed.
 */

const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');

const PICKER = read('src/components/workspace/analytics/range-picker.tsx');
const CALENDAR = read('src/components/ui/calendar.tsx');

describe('the analytics range picker reuses the shared calendar', () => {
  it('renders the shared Calendar in range mode', () => {
    expect(PICKER).toMatch(/from '@\/components\/ui\/calendar'/);
    expect(PICKER).toMatch(/mode="range"/);
  });

  it('does not fall back to native date inputs', () => {
    // The thing being replaced. A regression here is silent: the page still
    // works, it just stops looking like the product.
    expect(PICKER).not.toMatch(/type="date"/);
  });

  it('refuses future days', () => {
    // There is nothing to report on, and a range ending tomorrow reads as a bug
    // in the numbers rather than a bad selection.
    expect(PICKER).toMatch(/disabled=\{\{ after: new Date\(\) \}\}/);
  });

  it('survives a half-picked range', () => {
    // Mid-drag react-day-picker reports `to` as undefined. Keeping the old `to`
    // would draw a range the user never picked.
    expect(PICKER).toMatch(/next\.to \?\? next\.from/);
  });
});

describe('dates are the reader\'s calendar day, not UTC\'s', () => {
  it('builds the ISO string from local parts', () => {
    // `toISOString().slice(0,10)` is wrong east of Greenwich: in Madrid between
    // midnight and 02:00 it returns yesterday, so "last 7 days" quietly became
    // last 8 and `to` excluded today.
    expect(PICKER).not.toMatch(/toISOString\(\)\.slice\(0, 10\)/);
    expect(PICKER).toMatch(/d\.getFullYear\(\)/);
  });
});

describe('CalendarProps keeps both modes', () => {
  it('types single and range as a discriminated union', () => {
    expect(CALENDAR).toMatch(/mode\?: 'single'/);
    expect(CALENDAR).toMatch(/mode: 'range'/);
  });

  it('no longer pins selected to a bare Date for every mode', () => {
    // The single-mode contract still exists inside the union; what must not
    // come back is the unconditional override that made range a type error.
    const union = CALENDAR.slice(CALENDAR.indexOf('export type CalendarProps'));
    expect(union).toMatch(/selected\?: DateRange \| undefined/);
  });
});
