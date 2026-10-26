import fs from 'fs';
import path from 'path';
import {
  billableQuantity,
  includedRemaining,
  isPayingForAccounts,
  normalizeAccountAllowance,
} from '@/lib/billing/account-allowance';
import { FREE_ACCOUNT_ALLOWANCE } from '@/lib/plan-limits';

describe('normalizeAccountAllowance', () => {
  it('defaults when the field is absent', () => {
    expect(normalizeAccountAllowance(undefined)).toBe(FREE_ACCOUNT_ALLOWANCE);
  });

  it('honours an explicit null as unlimited', () => {
    // The one non-number that is honoured, because it is the comp. Firestore
    // reports a missing field as `undefined`, so this can only be written
    // deliberately.
    expect(normalizeAccountAllowance(null)).toBeNull();
  });

  it('defaults on anything that is not a usable number', () => {
    // Fails to the default, never to unlimited: an allowance we could not read
    // must not give product away.
    for (const bad of ['5', NaN, Infinity, -1, {}, [], true]) {
      expect(normalizeAccountAllowance(bad)).toBe(FREE_ACCOUNT_ALLOWANCE);
    }
  });

  it('takes a number, floored', () => {
    expect(normalizeAccountAllowance(0)).toBe(0);
    expect(normalizeAccountAllowance(5)).toBe(5);
    expect(normalizeAccountAllowance(5.9)).toBe(5);
  });
});

describe('billableQuantity', () => {
  it('bills nothing inside the allowance', () => {
    expect(billableQuantity(0, 2)).toBe(0);
    expect(billableQuantity(2, 2)).toBe(0);
  });

  it('bills the excess', () => {
    expect(billableQuantity(5, 2)).toBe(3);
  });

  it('bills nothing at all when unlimited', () => {
    // The bug this whole module exists to prevent: the gate lets the accounts
    // through while Stripe keeps a quantity, so the app says free and the
    // invoice disagrees.
    expect(billableQuantity(50, null)).toBe(0);
  });
});

describe('isPayingForAccounts', () => {
  it('is false inside the allowance and true past it', () => {
    expect(isPayingForAccounts(2, 2)).toBe(false);
    expect(isPayingForAccounts(3, 2)).toBe(true);
  });

  it('is never true for a comped account', () => {
    // A comped account counted as a payer corrupts the only number that says
    // how many real payers there are.
    expect(isPayingForAccounts(50, null)).toBe(false);
  });
});

describe('includedRemaining', () => {
  it('counts down to zero', () => {
    expect(includedRemaining(0, 2)).toBe(2);
    expect(includedRemaining(2, 2)).toBe(0);
    expect(includedRemaining(9, 2)).toBe(0);
  });

  it('never runs out when unlimited', () => {
    expect(includedRemaining(99, null)).toBe(Infinity);
  });
});

/**
 * The number is consumed in seven places, and a call site left on the constant
 * disagrees with the rest silently — the app says an account is free while
 * Stripe invoices for it, or the UI shows a paywall the server already waved
 * through. Neither surfaces as an error.
 *
 * So: nothing outside this list may import `FREE_ACCOUNT_ALLOWANCE` for a
 * limit or price decision. Adding a file here is a deliberate act; arriving
 * here by accident is the bug.
 */
const ALLOWED_CONSTANT_IMPORTERS = new Set([
  // The default, and the fallbacks for when there is no user to look one up for.
  'src/lib/billing/account-allowance.ts',
  'src/lib/billing/account-allowance-server.ts',
  'src/lib/billing-analytics.ts',
  'src/lib/social-connect-analytics.ts',
  // Marketing surfaces, all logged out. They quote the default to a reader who
  // has no account yet, so there is no user allowance to prefer and no billing
  // decision being made.
  'src/app/[locale]/(public)/pricing/page.tsx',
  // The pricing footer's closing line, rendered by the layout (the page is a client component).
  'src/app/[locale]/(public)/pricing/layout.tsx',
  'src/app/[locale]/(public)/docs/limits/page.tsx',
  // /docs/zapier's "Is it free?" answer, logged out.
  'src/app/[locale]/(public)/docs/zapier/page.tsx',
  // /automate/zapier's "What does it cost?" answer, logged out.
  'src/app/[locale]/(public)/automate/zapier/page.tsx',
  // Fills /docs/mcp/troubleshooting's "your first {allowance} accounts" line.
  'src/lib/mcp-troubleshooting.ts',
  'src/app/[locale]/(public)/compare/page.tsx',
  // Fills /developers/social-media-api's pricing copy, logged out.
  'src/lib/developers-api-facts.ts',
  'src/components/tools/tool-cta.tsx',
  'src/components/pricing/pricing-calculator.tsx',
  // The /socials/<platform> landing pages: "free for {free} accounts".
  'src/components/socials/social-route.tsx',
  // The landing: the pricing section and the FAQ's cost answer.
  'src/components/landing/v5/landing-v5.tsx',
  // The landing's calculator, the same rule as pricing-calculator.tsx redrawn.
  'src/components/landing/v5/pricing-calculator.tsx',
  // The /automate leaf FAQs: "free for your first {allowance} accounts".
  'src/lib/automation-pages.ts',
]);

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.next') continue;
      walk(full, out);
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

describe('FREE_ACCOUNT_ALLOWANCE is not read directly', () => {
  it('is imported only where the default is the right answer', () => {
    const root = process.cwd();
    // `src/` only. A test importing the constant is asserting on the default,
    // which is exactly what a test should do; the rule is about shipping code.
    const files = walk(path.join(root, 'src'));

    // Imports only. A mention in a comment or a test assertion is prose about
    // the rule, not a call site that can drift from it.
    const importsConstant = /import\s*\{[^}]*\bFREE_ACCOUNT_ALLOWANCE\b[^}]*\}\s*from/;

    const offenders = files
      .filter((file) => importsConstant.test(fs.readFileSync(file, 'utf8')))
      .map((file) => path.relative(root, file).split(path.sep).join('/'))
      .filter((rel) => !ALLOWED_CONSTANT_IMPORTERS.has(rel));

    expect(offenders).toEqual([]);
  });
});
