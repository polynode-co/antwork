import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { billingOffNotFound } from '@/lib/billing/billing-off-route';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { stripeCustomerOf } from '@/lib/billing/invoices';
import { customerTaxDocument, ticketbaiCustomerDocuments } from '@/lib/billing/invoicing/ticketbai-invoicing';
import { documentFileName, renderInvoicePdf } from '@/lib/billing/invoicing/invoice-pdf';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET: the PDF of one TicketBAI document of the signed-in user's own charge
 * (Settings · Invoices): `?doc=invoice` (default) or `?doc=<refund id>` for a
 * corrective, `?locale=es|en`. Only a document Batuz accepted, and only on the
 * caller's own Stripe customer, read from their user document; anything else
 * is a 404. Every request is a 404 unless `TICKETBAI_CUSTOMER_DOCUMENTS=on`
 * (dev): customers see Stripe's invoices only.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ chargeId: string }> }) {
  const off = billingOffNotFound();
  if (off) return off;
  if (!ticketbaiCustomerDocuments()) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  let userId: string | undefined;
  try {
    const authResult = await verifyAuthOrRespond(request, { checkRevoked: true });
    if (authResult instanceof NextResponse) return authResult;
    userId = authResult.userId;
    const { chargeId } = await params;
    const search = request.nextUrl.searchParams;
    const docKey = search.get('doc') || 'invoice';
    if (!/^(ch|py)_[A-Za-z0-9]+$/.test(chargeId) || !/^(invoice|re_[A-Za-z0-9]+|pyr_[A-Za-z0-9]+)$/.test(docKey)) {
      return NextResponse.json({ error: 'not_found' }, { status: 404 });
    }
    const customer = await stripeCustomerOf(userId);
    const found = customer ? await customerTaxDocument(customer, chargeId, docKey) : null;
    if (!found) return NextResponse.json({ error: 'not_found' }, { status: 404 });
    const locale = search.get('locale') === 'es' ? 'es' : search.get('locale') === 'en' ? 'en' : found.record.locale;
    const pdf = await renderInvoicePdf(found.record, found.doc, locale);
    return new NextResponse(Buffer.from(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${documentFileName(found.doc)}"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.billing.invoices.pdf', { distinctId: userId, body: { error: 'Failed to render the invoice' } });
  }
}
