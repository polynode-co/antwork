import { Resend } from 'resend';
import { TemplateEngine } from '@/lib/template-engine';
import {
  DATA_DELETION_DONE_SUBJECT,
  renderDataDeletionConfirmation,
  renderDataDeletionConfirmationText,
  renderDataDeletionVerification,
} from '@/lib/emails/data-deletion';
import { renderWorkspaceInvite, type WorkspaceInviteInput } from '@/lib/emails/workspace-invite';
import {
  renderClientApprovalRequest,
  type ClientApprovalRequestInput,
} from '@/lib/emails/client-approval-request';
import { renderClientReport, type ClientReportEmailInput } from '@/lib/emails/client-report';
import { renderYouTubeConsentRequest, type YouTubeConsentRequestInput } from '@/lib/emails/youtube-consent-request';

/** The address every Resend email goes out from, whatever name it shows. */
const DEFAULT_FROM_ADDRESS = 'iker.gonzalez@mail.antwork.io';

/**
 * `"<name>" <address>`, keeping the address `RESEND_FROM_EMAIL` sets (bare or
 * as `Name <address>`). The name is quoted, with quotes and backslashes
 * escaped and line breaks dropped, so a workspace called `Acme, Inc."` cannot
 * break the header.
 */
export function senderFrom(name: string, configured: string | undefined = process.env.RESEND_FROM_EMAIL): string {
  const address = configured?.match(/<([^>]+)>/)?.[1]?.trim() || configured?.trim() || DEFAULT_FROM_ADDRESS;
  const safe = name.replace(/[\r\n]+/g, ' ').replace(/(["\\])/g, '\\$1').trim();
  return `"${safe}" <${address}>`;
}

export interface DataDeletionVerificationData {
  email: string;
  displayName: string;
  verificationLink: string;
}

export interface DataDeletionConfirmationData {
  email: string;
  displayName: string;
  confirmationCode: string;
  deletedAccountsCount: number;
  deletedPlatforms: string[];
  statusUrl: string;
}

export interface ContactMessageData {
  name: string;
  email: string;
  subject: string;
  message: string;
  /** One of the `contact.form.types` keys the page offers. */
  type: string;
}

export interface FeatureRequestData {
  /** `feature` (sidebar → "Request feature") or `issue` ("Report issue"). */
  kind: 'feature' | 'issue';
  /** The app path they sent it from. */
  page: string | null;
  /** The signed-in user's address; replies go here. */
  email: string;
  name: string;
  userId: string;
  workspaceId: string | null;
  request: string;
  /** Optional: why it matters to them. */
  why: string;
}

export class EmailService {
  // Using mail.antwork.io subdomain (verified in Resend)
  // Who an email reads as from follows `SENDER_NAMES` (src/lib/emails/lifecycle/types.ts):
  // the internal ones (contact form, feature request) keep this; the user- and
  // client-facing ones name their sender through `senderFrom`.
  private static fromEmail = process.env.RESEND_FROM_EMAIL || 'Iker @ antwork 🐜 <iker.gonzalez@mail.antwork.io>';
  private static replyToEmail = 'iker.gonzalez@antwork.io';
  private static adminEmail = process.env.ADMIN_EMAIL || 'iker.gonzalez@antwork.io';

  // Lazy initialization of Resend client to avoid build-time errors
  private static getResendClient(): Resend {
    return new Resend(process.env.RESEND_API_KEY);
  }

  // The welcome email is NOT here. It is a PostHog workflow keyed on `sign_up`
  // — see `src/lib/emails/lifecycle/welcome.ts`. It moved because the trigger
  // was the broken part: a `keepalive` fetch from the browser could only reach
  // people who opened the web app, so MCP-first accounts never got one.
  //
  // So did the heads-ups to Iker (new signup, held signup, deletion request,
  // testimonial): they are `admin_notice` events now, emailed by the PostHog
  // workflow "Admin notices" (`src/lib/admin-notice.ts`).
  //
  // What is left here must stay. A send whose caller has to know it succeeded
  // cannot go through a workflow, which acks on accept rather than on delivery:
  // the invite revokes itself and the data-deletion verification deletes its
  // token when the send fails, and the contact form IS the delivery.

  /**
   * Deliver a contact-form message to the admin inbox.
   *
   * Sent in every environment, unlike the admin notices, which are heads-ups
   * about something already recorded elsewhere, so skipping dev costs nothing;
   * this one IS the delivery, and a dev deploy where the contact form
   * silently drops messages is exactly the state this method exists to end.
   * The environment is stamped in the body instead.
   *
   * `text`, never `html`: the body is a stranger's prose going into our inbox,
   * and plain text has nowhere for markup to execute. `TemplateEngine.render`
   * does not re-scan what it substitutes, so a message containing `{{email}}`
   * stays literal.
   *
   * `replyTo` is the visitor, which is the point — answering is a reply, not a
   * copy-paste. The address has already been shape-checked by the route, and it
   * travels as a JSON field rather than a raw header, so it cannot inject one.
   *
   * Throws on failure. The caller turns that into an `$exception` and tells the
   * visitor their message did not send, which is the opposite of what the old
   * console.log did.
   */
  static async sendContactMessage(data: ContactMessageData): Promise<void> {
    const resend = this.getResendClient();

    const { error } = await resend.emails.send({
      from: this.fromEmail,
      replyTo: data.email,
      to: this.adminEmail,
      subject: `✉️ Contact form: ${data.subject}`,
      text: TemplateEngine.render('contact-message', {
        name: data.name,
        email: data.email,
        topic: data.type,
        subject: data.subject,
        message: data.message,
        env: process.env.NEXT_PUBLIC_ENV || 'dev',
        timestamp: new Date().toISOString(),
      }),
    });

    // The SDK reports a refused send in the result rather than by throwing, so
    // a bad key or an unverified domain would otherwise look like success.
    if (error) {
      throw new Error(`Resend refused the contact message: ${error.message}`);
    }
  }

  /**
   * Deliver an in-app feature request or issue report (sidebar → "Request
   * feature" / "Report issue") to the admin inbox. Same shape and reasons as `sendContactMessage`: plain text,
   * `replyTo` the requester so answering is a reply, sent in every environment
   * with the environment stamped in the body. Throws when Resend refuses it.
   */
  static async sendFeatureRequest(data: FeatureRequestData): Promise<void> {
    const resend = this.getResendClient();
    const firstLine = data.request.split('\n')[0].slice(0, 80);
    const issue = data.kind === 'issue';

    const { error } = await resend.emails.send({
      from: this.fromEmail,
      replyTo: data.email,
      to: this.adminEmail,
      subject: issue ? `🐞 Issue report: ${firstLine}` : `💡 Feature request: ${firstLine}`,
      text: [
        `From: ${data.name} <${data.email}>`,
        `User: ${data.userId}`,
        `Workspace: ${data.workspaceId ?? '-'}`,
        `Page: ${data.page ?? '-'}`,
        `Env: ${process.env.NEXT_PUBLIC_ENV || 'dev'}`,
        '',
        issue ? 'What happened:' : 'What they want to do:',
        data.request,
        '',
        issue ? 'What they expected:' : 'Why it matters:',
        data.why || '-',
      ].join('\n'),
    });

    if (error) {
      throw new Error(`Resend refused the ${issue ? 'issue report' : 'feature request'}: ${error.message}`);
    }
  }

  /**
   * A workspace invitation. Throws when Resend refuses it, so the invite route
   * can say the email did not go rather than report an invite nobody received.
   */
  static async sendWorkspaceInvite(to: string, data: WorkspaceInviteInput): Promise<void> {
    const email = renderWorkspaceInvite(data);
    const { error } = await this.getResendClient().emails.send({
      from: senderFrom('Antwork'),
      replyTo: this.replyToEmail,
      to,
      subject: email.subject,
      html: email.html,
      text: email.text,
    });
    if (error) {
      throw new Error(`Resend refused the workspace invite: ${error.message}`);
    }
  }

  /**
   * To a client, from their client link: posts wait for their approval. The
   * reader has no Antwork account, so no PostHog workflow can reach them.
   * Throws when Resend refuses it; the caller logs it.
   */
  static async sendClientApprovalRequest(to: string, data: ClientApprovalRequestInput): Promise<void> {
    const email = renderClientApprovalRequest(data);
    const { error } = await this.getResendClient().emails.send({
      from: senderFrom(`${data.workspaceName} via Antwork`),
      replyTo: data.replyTo || this.replyToEmail,
      to,
      subject: email.subject,
      html: email.html,
      text: email.text,
    });
    if (error) {
      throw new Error(`Resend refused the client approval request: ${error.message}`);
    }
  }

  /** YouTube videos wait for the channel owner's approval (`platforms/youtube/consent-notify.ts`). Throws when Resend refuses. */
  static async sendYouTubeConsentRequest(to: string, data: YouTubeConsentRequestInput): Promise<void> {
    const email = renderYouTubeConsentRequest(data);
    const { error } = await this.getResendClient().emails.send({
      from: senderFrom('Antwork'),
      replyTo: this.replyToEmail,
      to,
      subject: email.subject,
      html: email.html,
      text: email.text,
    });
    if (error) {
      throw new Error(`Resend refused the YouTube approval request: ${error.message}`);
    }
  }

  /** The YouTube page's emails to the workspace owner (`youtube-uploads/notify.ts`). Throws when Resend refuses. */
  static async sendYouTubePageEmail(to: string, email: { subject: string; html: string; text: string }): Promise<void> {
    const { error } = await this.getResendClient().emails.send({
      from: senderFrom('Antwork'),
      replyTo: this.replyToEmail,
      to,
      subject: email.subject,
      html: email.html,
      text: email.text,
    });
    if (error) throw new Error(`Resend refused a YouTube page email: ${error.message}`);
  }

  /** Last month's client report is ready (`lib/client-links/report-email.ts`). Throws when Resend refuses. */
  static async sendClientReport(to: string, data: ClientReportEmailInput): Promise<void> {
    const email = renderClientReport(data);
    const { error } = await this.getResendClient().emails.send({
      from: senderFrom(`${data.workspaceName} via Antwork`),
      replyTo: data.replyTo || this.replyToEmail,
      to,
      subject: email.subject,
      html: email.html,
      text: email.text,
    });
    if (error) {
      throw new Error(`Resend refused the client report: ${error.message}`);
    }
  }

  /**
   * The buyer's copy of an invoice or corrective TicketBAI accepted, with its
   * PDF (`billing/invoicing/tax-document-email.ts`). Throws when Resend
   * refuses it; the caller keeps it unsent and tries again on its next run.
   */
  static async sendTaxDocument(
    to: string,
    data: { subject: string; html: string; text: string; attachment: { filename: string; content: Buffer } }
  ): Promise<void> {
    const { error } = await this.getResendClient().emails.send({
      from: senderFrom('Antwork'),
      replyTo: this.replyToEmail,
      to,
      subject: data.subject,
      html: data.html,
      text: data.text,
      attachments: [{ filename: data.attachment.filename, content: data.attachment.content }],
    });
    if (error) {
      throw new Error(`Resend refused the invoice email: ${error.message}`);
    }
  }

  /**
   * Send data deletion verification email to user
   */
  static async sendDataDeletionVerification(data: DataDeletionVerificationData): Promise<void> {
    try {
      const resend = this.getResendClient();
      const verification = renderDataDeletionVerification(
        (data.displayName || 'there').split(' ')[0],
        data.verificationLink,
      );
      const result = await resend.emails.send({
        from: senderFrom('Antwork'),
        replyTo: this.replyToEmail,
        to: data.email,
        subject: verification.subject,
        html: verification.html,
        text: verification.text,
      });
      
      console.log('✅ Data deletion verification email sent successfully to', data.email, '- Result:', result);
    } catch (error) {
      console.error('❌ Failed to send data deletion verification email:', error);
      throw error; // Throw error so caller knows verification email failed
    }
  }


  /**
   * Send data deletion confirmation email to user
   */
  static async sendDataDeletionConfirmation(data: DataDeletionConfirmationData): Promise<void> {
    try {
      const resend = this.getResendClient();
      
      const content = {
        // First name, as the verification greets ("Hey <first name>").
        displayName: (data.displayName || 'there').split(' ')[0],
        confirmationCode: data.confirmationCode,
        deletedAccountsCount: data.deletedAccountsCount,
        deletedPlatforms: data.deletedPlatforms,
        statusUrl: data.statusUrl,
      };

      const result = await resend.emails.send({
        from: senderFrom('Antwork'),
        replyTo: this.replyToEmail,
        to: data.email,
        subject: DATA_DELETION_DONE_SUBJECT,
        html: renderDataDeletionConfirmation(content),
        text: renderDataDeletionConfirmationText(content),
      });
      
      console.log('✅ Data deletion confirmation email sent successfully to', data.email, '- Result:', result);
    } catch (error) {
      console.error('❌ Failed to send data deletion confirmation email:', error);
      throw error;
    }
  }


}
