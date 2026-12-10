'use client';

import { useEffect, useState } from 'react';
import { ArrowUpRight, CreditCard, Download, ExternalLink } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import type { User } from 'firebase/auth';
import { useAuth } from '@/components/auth/auth-context';
import { useSubscriptionContext } from '@/contexts/subscription-context';
import { SettingsCard, SettingsSection } from '@/components/settings/settings-ui';
import { flatButtonClass } from '@/components/ui/flat-button';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { apiResponseError, reportClientFailure } from '@/lib/client-failure';
import type { InvoicePage, InvoiceRow, TaxDocumentLink } from '@/lib/billing/invoices';
import { cn } from '@/lib/utils';

/**
 * Settings · Invoices (`?section=invoices`, #3321): the account's Stripe
 * invoices, newest first, each with its PDF and Stripe's hosted page. For
 * anyone with a Stripe customer, whatever the plan, so someone who paid and
 * then cancelled still gets their invoices for their books. Billing details
 * and the VAT number stay in Stripe's portal ("Card and invoices"), which
 * this section also opens once there is an invoice to show.
 */

async function fetchInvoices(user: User, opts: { limit?: number; startingAfter?: string | null } = {}): Promise<InvoicePage> {
  const query = new URLSearchParams();
  if (opts.limit) query.set('limit', String(opts.limit));
  if (opts.startingAfter) query.set('starting_after', opts.startingAfter);
  const qs = query.toString();
  const response = await fetch(`/api/billing/invoices${qs ? `?${qs}` : ''}`, {
    headers: { Authorization: `Bearer ${await user.getIdToken()}` },
  });
  if (!response.ok) throw await apiResponseError(response, 'Could not load invoices');
  return (await response.json()) as InvoicePage;
}

/**
 * Download one TicketBAI invoice or corrective: the route needs the ID token,
 * so the PDF is fetched and saved as a file rather than linked.
 */
async function downloadTaxDocument(user: User, link: TaxDocumentLink, locale: string): Promise<void> {
  const query = new URLSearchParams({ doc: link.doc, locale: locale.startsWith('es') ? 'es' : 'en' });
  const response = await fetch(`/api/billing/invoices/${encodeURIComponent(link.chargeId)}/pdf?${query}`, {
    headers: { Authorization: `Bearer ${await user.getIdToken()}` },
  });
  if (!response.ok) throw await apiResponseError(response, 'Could not download the invoice');
  const url = URL.createObjectURL(await response.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = `antwork-${link.label.replace(/\s+/g, '-')}.pdf`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** The TicketBAI PDFs of one Stripe invoice: its invoice, then a corrective per refund. */
function TaxDocumentButtons({ links }: { links: TaxDocumentLink[] }) {
  const t = useTranslations('settings.page.invoices');
  const locale = useLocale();
  const { user } = useAuth();
  const [busy, setBusy] = useState<string | null>(null);
  if (!user) return null;
  return (
    <>
      {links.map((link) => (
        <button
          key={`${link.chargeId}:${link.doc}`}
          type="button"
          disabled={busy !== null}
          title={link.label}
          onClick={() => {
            setBusy(link.doc);
            downloadTaxDocument(user, link, locale)
              .catch((error) => {
                reportClientFailure(error, 'settings.invoices.tax_pdf');
                toast.error(t('taxDownloadFailed'));
              })
              .finally(() => setBusy(null));
          }}
          className="inline-flex items-center gap-1 font-sans text-[12.5px] text-ink underline-offset-2 hover:underline disabled:opacity-60"
        >
          <Download className="h-3.5 w-3.5" aria-hidden />
          {link.corrective ? t('taxCorrective') : t('taxInvoice')}
        </button>
      ))}
    </>
  );
}

/** An amount in minor units, tax included, signed (a credit reads negative). */
export function formatInvoiceAmount(amount: number, currency: string, locale: string): string {
  const format = new Intl.NumberFormat(locale, { style: 'currency', currency: currency.toUpperCase() });
  const digits = format.resolvedOptions().maximumFractionDigits ?? 2;
  return format.format(amount / 10 ** digits);
}

/**
 * Whether the account has at least one invoice: what keeps "Card and
 * invoices" on Plan & billing after the plan ended. Asks only when `enabled`
 * (a Stripe customer with nothing live to manage); null until it knows.
 */
export function useHasInvoices(enabled: boolean): boolean | null {
  const { user } = useAuth();
  const [has, setHas] = useState<boolean | null>(null);
  useEffect(() => {
    if (!enabled || !user) return;
    let cancelled = false;
    fetchInvoices(user, { limit: 5 })
      .then((page) => {
        if (!cancelled) setHas(page.invoices.length > 0);
      })
      .catch((error) => {
        // The button stays hidden, as before this existed; the Invoices section says so itself.
        reportClientFailure(error, 'billing.invoices_probe');
        if (!cancelled) setHas(false);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, user]);
  return enabled ? has : null;
}

/** Open Stripe's customer portal for the signed-in user, back to `/billing`. */
export function useOpenPortal(): { open: () => Promise<void>; opening: boolean } {
  const t = useTranslations('settings.page.invoices');
  const { user } = useAuth();
  const { subscription } = useSubscriptionContext();
  const [opening, setOpening] = useState(false);
  const open = async () => {
    if (!user || !subscription?.stripeCustomerId) return;
    setOpening(true);
    try {
      const { StripeService } = await import('@/services/stripe-service');
      const { url } = await StripeService.createCustomerPortalSession(
        { customerId: subscription.stripeCustomerId, returnUrl: `${window.location.origin}/billing` },
        await user.getIdToken()
      );
      window.location.href = url;
    } catch (error) {
      reportClientFailure(error, 'billing.invoices_portal');
      toast.error(t('portalFailed'));
      setOpening(false);
    }
  };
  return { open, opening };
}

type State =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; invoices: InvoiceRow[]; nextCursor: string | null; loadingMore: boolean };

export function InvoicesSection() {
  const t = useTranslations('settings.page.invoices');
  const { user } = useAuth();
  const { subscription, loading: subscriptionLoading } = useSubscriptionContext();
  const hasCustomer = Boolean(subscription?.stripeCustomerId);
  const [fetched, setState] = useState<State>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const portal = useOpenPortal();
  // No Stripe customer: the empty state, and Stripe is not asked.
  const state: State =
    !subscriptionLoading && !hasCustomer ? { kind: 'ready', invoices: [], nextCursor: null, loadingMore: false } : fetched;

  useEffect(() => {
    if (!user || subscriptionLoading || !hasCustomer) return;
    let cancelled = false;
    fetchInvoices(user)
      .then((page) => {
        if (!cancelled) setState({ kind: 'ready', invoices: page.invoices, nextCursor: page.nextCursor, loadingMore: false });
      })
      .catch((error) => {
        reportClientFailure(error, 'billing.invoices_list');
        if (!cancelled) setState({ kind: 'failed' });
      });
    return () => {
      cancelled = true;
    };
  }, [user, hasCustomer, subscriptionLoading, attempt]);

  const loadMore = async () => {
    if (!user || state.kind !== 'ready' || !state.nextCursor || state.loadingMore) return;
    setState({ ...state, loadingMore: true });
    try {
      const page = await fetchInvoices(user, { startingAfter: state.nextCursor });
      setState((prev) =>
        prev.kind === 'ready'
          ? { kind: 'ready', invoices: [...prev.invoices, ...page.invoices], nextCursor: page.nextCursor, loadingMore: false }
          : prev
      );
    } catch (error) {
      reportClientFailure(error, 'billing.invoices_more');
      toast.error(t('failed'));
      setState((prev) => (prev.kind === 'ready' ? { ...prev, loadingMore: false } : prev));
    }
  };

  const hasInvoices = state.kind === 'ready' && state.invoices.length > 0;

  return (
    <SettingsSection
      id="invoices"
      title={t('title')}
      description={t('description')}
      action={
        hasCustomer && hasInvoices ? (
          <button type="button" onClick={() => void portal.open()} disabled={portal.opening} className={flatButtonClass('neutral', 'sm')}>
            <CreditCard className="h-3.5 w-3.5" aria-hidden />
            {portal.opening ? t('loading') : t('portal')}
            <ArrowUpRight className="h-3 w-3 text-ink-warm" aria-hidden />
          </button>
        ) : undefined
      }
    >
      {state.kind === 'loading' ? (
        <SettingsCard>
          <div className="px-4 py-8">
            <BrandedLoading />
          </div>
        </SettingsCard>
      ) : state.kind === 'failed' ? (
        <SettingsCard>
          <div role="alert" className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="font-sans text-[13px] text-ink">{t('failed')}</p>
            <button type="button" onClick={() => {
                setState({ kind: 'loading' });
                setAttempt((n) => n + 1);
              }} className={flatButtonClass('neutral', 'sm', 'self-start sm:self-auto')}>
              {t('retry')}
            </button>
          </div>
        </SettingsCard>
      ) : state.invoices.length === 0 ? (
        <SettingsCard>
          <p data-testid="invoices-empty" className="px-4 py-8 text-center font-sans text-[13px] text-ink-soft">
            {t('empty')}
          </p>
        </SettingsCard>
      ) : (
        <>
          <InvoiceList invoices={state.invoices} />
          {state.nextCursor && (
            <button
              type="button"
              onClick={() => void loadMore()}
              disabled={state.loadingMore}
              className={flatButtonClass('neutral', 'sm', 'self-start')}
            >
              {state.loadingMore ? t('loading') : t('loadMore')}
            </button>
          )}
          <p className="font-sans text-[12px] leading-[17px] text-ink-muted">{t('portalNote')}</p>
        </>
      )}
    </SettingsSection>
  );
}

/** Date and number, item, amount, status, links: the header and every row share it. */
const COLUMNS = 'md:grid-cols-[120px_minmax(0,1fr)_84px_64px_160px]';

export function InvoiceList({ invoices }: { invoices: InvoiceRow[] }) {
  const t = useTranslations('settings.page.invoices');
  const locale = useLocale();
  const date = (iso: string) =>
    new Date(iso).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const head = 'font-mono text-[9.5px] uppercase tracking-[0.14em] text-ink-warm';

  return (
    <SettingsCard>
      <div className={cn('hidden md:grid gap-3 px-4 py-2.5', COLUMNS, head)}>
        <span>{t('date')}</span>
        <span>{t('item')}</span>
        <span className="text-right">{t('amount')}</span>
        <span>{t('status')}</span>
        <span className="sr-only">{t('download')}</span>
      </div>
      {invoices.map((invoice) => (
        <div
          key={invoice.id}
          data-testid="invoice-row"
          className={cn('grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 px-4 py-3 md:items-center', COLUMNS)}
        >
          {/* The number under the date, so the item keeps its width. */}
          <span className="flex min-w-0 flex-col">
            <span className="font-sans text-[13px] text-ink">{date(invoice.date)}</span>
            <span className="truncate font-mono text-[10.5px] text-ink-muted" title={t('number')}>{invoice.number ?? ''}</span>
          </span>
          <span className="col-span-2 min-w-0 truncate font-sans text-[13px] text-ink-soft md:col-span-1" title={invoice.description ?? undefined}>
            {invoice.description || t('noDescription')}
          </span>
          <span className="font-sans text-[13px] tabular-nums text-ink md:text-right">
            {formatInvoiceAmount(invoice.total, invoice.currency, locale)}
          </span>
          <span
            className={cn(
              'font-mono text-[10px] uppercase tracking-[0.12em]',
              invoice.status === 'paid' ? 'text-[#3F7D58]' : invoice.status === 'open' ? 'text-flame' : 'text-ink-warm'
            )}
          >
            {t(`statusLabel.${invoice.status}`)}
          </span>
          <span className="col-span-2 flex flex-wrap items-center gap-3 md:col-span-1 md:justify-end">
            {invoice.taxDocuments && invoice.taxDocuments.length > 0 && <TaxDocumentButtons links={invoice.taxDocuments} />}
            {invoice.pdfUrl && (
              <a
                href={invoice.pdfUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-sans text-[12.5px] text-ink underline-offset-2 hover:underline"
              >
                <Download className="h-3.5 w-3.5" aria-hidden />
                {t('download')}
              </a>
            )}
            {invoice.hostedUrl && (
              <a
                href={invoice.hostedUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-sans text-[12.5px] text-ink-soft underline-offset-2 hover:underline"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                {t('view')}
              </a>
            )}
          </span>
        </div>
      ))}
    </SettingsCard>
  );
}
