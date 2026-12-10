import { emailEyebrow, emailHeading, emailShell, emailText, escapeHtml } from '@/lib/email-layout';
import { EmailService } from '@/services/email-service';
import { documentFileName, documentTitle, renderInvoicePdf } from './invoice-pdf';
import type { ChargeInvoiceRecord, TaxDocument } from './ticketbai-invoicing';

/**
 * The buyer's copy of an invoice or corrective Batuz accepted, with its PDF
 * attached. Sent once per document by `ticketbai-invoicing.ts`, never before
 * Batuz's answer.
 */

const COPY = {
  en: {
    subject: (title: string, label: string) => `Your Antwork ${title.toLowerCase()} ${label}`,
    eyebrow: 'Billing',
    body: (title: string, label: string, total: string) =>
      `Your ${title.toLowerCase()} <strong style="font-weight:600;">${label}</strong> (${total} EUR) is attached. It is registered with TicketBAI, the Basque tax office's system; the QR code on it lets you check that.`,
    plain: (title: string, label: string, total: string) =>
      `Your ${title.toLowerCase()} ${label} (${total} EUR) is attached. It is registered with TicketBAI, the Basque tax office's system; the QR code on it lets you check that.`,
    settings: 'You can download it again from Settings · Invoices.',
  },
  es: {
    subject: (title: string, label: string) => `Tu ${title.toLowerCase()} de Antwork ${label}`,
    eyebrow: 'Facturación',
    body: (title: string, label: string, total: string) =>
      `Te adjuntamos tu ${title.toLowerCase()} <strong style="font-weight:600;">${label}</strong> (${total} EUR). Está registrada en TicketBAI, el sistema de la Hacienda Foral; puedes comprobarlo con su código QR.`,
    plain: (title: string, label: string, total: string) =>
      `Te adjuntamos tu ${title.toLowerCase()} ${label} (${total} EUR). Está registrada en TicketBAI, el sistema de la Hacienda Foral; puedes comprobarlo con su código QR.`,
    settings: 'Puedes volver a descargarla en Ajustes · Facturas.',
  },
} as const;

export function renderTaxDocumentEmail(doc: Pick<TaxDocument, 'series' | 'number' | 'type' | 'corrects' | 'total'>, locale: 'en' | 'es') {
  const copy = COPY[locale];
  const title = documentTitle(doc, locale);
  const label = `${doc.series} ${doc.number}`;
  const total = new Intl.NumberFormat(locale === 'es' ? 'es-ES' : 'en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(doc.total);
  const body = [emailEyebrow(escapeHtml(copy.eyebrow)), emailHeading(escapeHtml(`${title} ${label}`)), emailText(copy.body(escapeHtml(title), escapeHtml(label), total)), emailText(escapeHtml(copy.settings), { last: true })].join('\n');
  const plain = copy.plain(title, label, total);
  return {
    subject: copy.subject(title, label),
    html: emailShell({ preheader: plain.slice(0, 120), body }),
    text: [`${title} ${label}`, '', plain, '', copy.settings].join('\n'),
  };
}

export async function sendTaxDocumentEmail(record: ChargeInvoiceRecord, doc: TaxDocument): Promise<void> {
  if (!record.buyer?.email) throw new Error('No buyer email');
  const email = renderTaxDocumentEmail(doc, record.locale);
  const pdf = await renderInvoicePdf(record, doc, record.locale);
  await EmailService.sendTaxDocument(record.buyer.email, { ...email, attachment: { filename: documentFileName(doc), content: Buffer.from(pdf) } });
}
