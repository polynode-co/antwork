import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { invoiceTotals } from './invoice-plan';
import type { ChargeInvoiceRecord, TaxDocument } from './ticketbai-invoicing';

/**
 * The customer's invoice PDF, in English or Spanish: Verifacti registers the
 * invoice with TicketBAI but makes no PDF, so the app draws its own, with the
 * TicketBAI code, the QR Verifacti returned and the verification URL. Drawn
 * only for a document Batuz accepted (the email and the download both check).
 *
 * The seller is the company in the legal notice. A line not subject to
 * Spanish VAT says why: an EU business accounts for the VAT itself (reverse
 * charge), a buyer outside the EU is outside its scope (place of supply).
 */

export const SELLER = {
  name: 'POLYNODE TECHNOLOGIES, SL',
  taxId: 'B75994186',
  address: ['CL/GORDONIZ, 22 - 7', '48012 BILBAO (BIZKAIA)', 'España / Spain'],
} as const;

const COPY = {
  en: {
    invoice: 'Invoice',
    simplified: 'Simplified invoice',
    corrective: 'Corrective invoice',
    number: 'Number',
    issued: 'Issue date',
    operation: 'Operation date',
    seller: 'Seller',
    buyer: 'Customer',
    taxId: 'Tax ID',
    corrects: (series: string, number: string, date: string, code: string) =>
      `Corrects invoice ${series} ${number} of ${date} (${code}, by differences).`,
    description: 'Description',
    base: 'Base',
    vatRate: 'VAT %',
    vat: 'VAT',
    total: 'Total',
    vatAt: (p: number) => `VAT ${p}%`,
    notSubject: 'Not subject to VAT',
    totalEur: 'Total (EUR)',
    reverseCharge: 'Reverse charge: VAT to be accounted for by the customer (Inversión del sujeto pasivo).',
    placeOfSupply: 'Not subject to Spanish VAT under the place-of-supply rules (no sujeta por reglas de localización).',
    ticketbai: 'TicketBAI',
    verify: 'Verify this invoice with the Basque tax office:',
  },
  es: {
    invoice: 'Factura',
    simplified: 'Factura simplificada',
    corrective: 'Factura rectificativa',
    number: 'Número',
    issued: 'Fecha de expedición',
    operation: 'Fecha de operación',
    seller: 'Emisor',
    buyer: 'Cliente',
    taxId: 'NIF / ID fiscal',
    corrects: (series: string, number: string, date: string, code: string) =>
      `Rectifica la factura ${series} ${number} del ${date} (${code}, por diferencias).`,
    description: 'Concepto',
    base: 'Base',
    vatRate: 'IVA %',
    vat: 'IVA',
    total: 'Total',
    vatAt: (p: number) => `IVA ${p}%`,
    notSubject: 'No sujeto a IVA',
    totalEur: 'Total (EUR)',
    reverseCharge: 'Inversión del sujeto pasivo: el IVA lo declara el cliente.',
    placeOfSupply: 'Operación no sujeta al IVA español por reglas de localización.',
    ticketbai: 'TicketBAI',
    verify: 'Verifica esta factura en la Hacienda Foral:',
  },
} as const;

export type PdfLocale = keyof typeof COPY;

/** The title of a document in a language. */
export function documentTitle(doc: Pick<TaxDocument, 'type' | 'corrects'>, locale: PdfLocale): string {
  const copy = COPY[locale];
  return doc.corrects ? copy.corrective : doc.type === 'simplified' ? copy.simplified : copy.invoice;
}

/** The file name of a document's PDF. */
export function documentFileName(doc: Pick<TaxDocument, 'series' | 'number'>): string {
  return `antwork-${doc.series}-${doc.number}.pdf`.replace(/[^A-Za-z0-9._-]/g, '-');
}

const INK = rgb(0.1, 0.09, 0.08);
const MUTED = rgb(0.42, 0.4, 0.37);
const RULE = rgb(0.85, 0.83, 0.8);

export async function renderInvoicePdf(record: Pick<ChargeInvoiceRecord, 'buyer'>, doc: TaxDocument, locale: PdfLocale): Promise<Uint8Array> {
  const copy = COPY[locale];
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${documentTitle(doc, locale)} ${doc.series} ${doc.number}`);
  pdf.setAuthor(SELLER.name);
  pdf.setProducer('Antwork');
  pdf.setCreationDate(new Date(0));
  pdf.setModificationDate(new Date(0));
  const page = pdf.addPage([595.28, 841.89]);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const charset = new Set(regular.getCharacterSet());
  // The standard fonts draw Latin-1 only: anything else (a name in another script) becomes '?' rather than failing the PDF.
  const safe = (text: string) => [...text.normalize('NFC')].map((c) => (charset.has(c.codePointAt(0)!) ? c : '?')).join('');
  const amount = (n: number) =>
    new Intl.NumberFormat(locale === 'es' ? 'es-ES' : 'en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);

  const left = 50;
  const right = 545;
  let y = 790;
  const text = (s: string, x: number, at: number, opts: { font?: PDFFont; size?: number; color?: ReturnType<typeof rgb>; alignRight?: boolean } = {}) => {
    const font = opts.font ?? regular;
    const size = opts.size ?? 10;
    const value = safe(s);
    const width = font.widthOfTextAtSize(value, size);
    page.drawText(value, { x: opts.alignRight ? x - width : x, y: at, size, font, color: opts.color ?? INK });
  };
  const wrap = (s: string, width: number, font: PDFFont, size: number): string[] => {
    const words = safe(s).split(/\s+/);
    const lines: string[] = [];
    let current = '';
    for (const word of words) {
      const next = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) > width && current) {
        lines.push(current);
        current = word;
      } else current = next;
    }
    if (current) lines.push(current);
    return lines;
  };
  const rule = (at: number) => page.drawLine({ start: { x: left, y: at }, end: { x: right, y: at }, thickness: 0.6, color: RULE });

  // Title and number.
  text(documentTitle(doc, locale), left, y, { font: bold, size: 20 });
  text('Antwork', right, y + 4, { font: bold, size: 12, alignRight: true, color: MUTED });
  y -= 28;
  const meta: Array<[string, string]> = [
    [copy.number, `${doc.series} ${doc.number}`],
    [copy.issued, doc.issueDate],
    ...(doc.operationDate && doc.operationDate !== doc.issueDate ? [[copy.operation, doc.operationDate] as [string, string]] : []),
  ];
  for (const [label, value] of meta) {
    text(label, left, y, { size: 9, color: MUTED });
    text(value, left + 110, y, { size: 10 });
    y -= 14;
  }
  y -= 10;

  // Seller and buyer.
  const top = y;
  text(copy.seller.toUpperCase(), left, y, { font: bold, size: 8, color: MUTED });
  y -= 14;
  for (const line of [SELLER.name, `NIF ${SELLER.taxId}`, ...SELLER.address]) {
    text(line, left, y, { size: 10 });
    y -= 13;
  }
  let by = top;
  const buyer = record.buyer;
  const buyerLines: string[] = [];
  if (buyer?.name) buyerLines.push(buyer.name);
  if (doc.type === 'full' && buyer?.id) {
    const id = buyer.id.kind === 'nif' ? buyer.id.nif : buyer.id.number;
    buyerLines.push(`${copy.taxId}: ${id}`);
  }
  const a = buyer?.address;
  if (a && doc.type === 'full') {
    if (a.line1) buyerLines.push([a.line1, a.line2].filter(Boolean).join(', '));
    const cityLine = [a.postalCode, a.city, a.state].filter(Boolean).join(' ');
    if (cityLine) buyerLines.push(cityLine);
  }
  if (a?.country) buyerLines.push(a.country);
  if (buyerLines.length > 0) {
    text(copy.buyer.toUpperCase(), 320, by, { font: bold, size: 8, color: MUTED });
    by -= 14;
    for (const line of buyerLines) {
      for (const part of wrap(line, 225, regular, 10)) {
        text(part, 320, by, { size: 10 });
        by -= 13;
      }
    }
  }
  y = Math.min(y, by) - 14;

  if (doc.corrects) {
    for (const part of wrap(copy.corrects(doc.corrects.series, doc.corrects.number, doc.corrects.issueDate, doc.corrects.code), right - left, regular, 10)) {
      text(part, left, y, { size: 10 });
      y -= 13;
    }
    y -= 8;
  }

  // Lines.
  const totals = invoiceTotals(doc.lines);
  const cols = { base: 360, rate: 410, vat: 470, total: right };
  rule(y + 12);
  text(copy.description, left, y, { font: bold, size: 9, color: MUTED });
  text(copy.base, cols.base, y, { font: bold, size: 9, color: MUTED, alignRight: true });
  text(copy.vatRate, cols.rate, y, { font: bold, size: 9, color: MUTED, alignRight: true });
  text(copy.vat, cols.vat, y, { font: bold, size: 9, color: MUTED, alignRight: true });
  text(copy.total, cols.total, y, { font: bold, size: 9, color: MUTED, alignRight: true });
  y -= 8;
  rule(y);
  y -= 16;
  for (const line of totals.lines) {
    const parts = wrap(line.description, 250, regular, 10);
    text(parts[0] ?? '', left, y);
    text(amount(line.base), cols.base, y, { alignRight: true });
    text(line.notSubject ? '-' : String(line.percentage), cols.rate, y, { alignRight: true });
    text(amount(line.tax), cols.vat, y, { alignRight: true });
    text(amount(line.total), cols.total, y, { alignRight: true });
    for (const extra of parts.slice(1)) {
      y -= 13;
      text(extra, left, y);
    }
    y -= 18;
  }
  rule(y + 8);
  y -= 10;

  // Totals.
  const totalRow = (label: string, value: number, strong = false) => {
    text(label, cols.vat, y, { font: strong ? bold : regular, size: strong ? 11 : 10, alignRight: true });
    text(amount(value), cols.total, y, { font: strong ? bold : regular, size: strong ? 11 : 10, alignRight: true });
    y -= 16;
  };
  for (const v of totals.vat) {
    totalRow(`${copy.base} ${copy.vatAt(v.percentage)}`, v.base);
    totalRow(copy.vatAt(v.percentage), v.tax);
  }
  if (totals.notSubject !== 0) totalRow(copy.notSubject, totals.notSubject);
  totalRow(copy.totalEur, totals.total, true);
  y -= 6;

  // Why a line is not subject, and the amount actually charged.
  const notes: string[] = [];
  if (totals.notSubject !== 0) notes.push(buyer?.id?.kind === 'eu_vat' ? copy.reverseCharge : copy.placeOfSupply);
  if (doc.note) notes.push(doc.note);
  for (const note of notes) {
    for (const part of wrap(note, right - left, regular, 9)) {
      text(part, left, y, { size: 9, color: MUTED });
      y -= 12;
    }
    y -= 4;
  }

  await drawTicketbai(page, pdf, doc, { left, right, regular, bold, text, wrap, copy });
  return pdf.save({ useObjectStreams: false });
}

async function drawTicketbai(
  page: PDFPage,
  pdf: PDFDocument,
  doc: TaxDocument,
  ctx: {
    left: number;
    right: number;
    regular: PDFFont;
    bold: PDFFont;
    text: (s: string, x: number, at: number, opts?: { font?: PDFFont; size?: number; color?: ReturnType<typeof rgb> }) => void;
    wrap: (s: string, width: number, font: PDFFont, size: number) => string[];
    copy: (typeof COPY)[PdfLocale];
  }
) {
  const bottom = 60;
  const qrSize = 96;
  page.drawLine({ start: { x: ctx.left, y: bottom + qrSize + 16 }, end: { x: ctx.right, y: bottom + qrSize + 16 }, thickness: 0.6, color: RULE });
  const textX = ctx.left + qrSize + 18;
  let y = bottom + qrSize - 10;
  ctx.text(ctx.copy.ticketbai, textX, y, { font: ctx.bold, size: 10 });
  y -= 15;
  if (doc.tbai) {
    ctx.text(doc.tbai, textX, y, { size: 9 });
    y -= 15;
  }
  if (doc.url) {
    ctx.text(ctx.copy.verify, textX, y, { size: 8, color: MUTED });
    y -= 11;
    // A URL has no spaces to wrap at: cut it in pieces that fit.
    const width = ctx.right - textX;
    let rest = doc.url;
    while (rest && y > bottom - 20) {
      let n = rest.length;
      while (n > 1 && ctx.regular.widthOfTextAtSize(rest.slice(0, n), 7.5) > width) n--;
      ctx.text(rest.slice(0, n), textX, y, { size: 7.5, color: MUTED });
      rest = rest.slice(n);
      y -= 10;
    }
  }
  await embedQr(page, pdf, doc.qr, { x: ctx.left, y: bottom, size: qrSize });
}

async function embedQr(page: PDFPage, pdf: PDFDocument, qr: string | null, at: { x: number; y: number; size: number }) {
  if (!qr) return;
  await pdf
    .embedPng(Buffer.from(qr.replace(/^data:image\/png;base64,/, ''), 'base64'))
    .then((image) => page.drawImage(image, { x: at.x, y: at.y, width: at.size, height: at.size }))
    .catch(
      // error-reporting: log-only — a QR Verifacti sent that is not a PNG leaves the code and URL, which identify the invoice.
      () => undefined
    );
}
