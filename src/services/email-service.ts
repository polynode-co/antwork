import { Resend } from 'resend';
import { TemplateEngine } from '@/lib/template-engine';
import { reportServerError } from '@/lib/server-error-reporting';
import { renderWelcomeEmail } from '@/lib/emails/welcome';
import { renderWorkspaceInvitation } from '@/lib/emails/workspace-invitation';
import {
  renderDataDeletionConfirmation,
  renderDataDeletionNotification,
  renderDataDeletionVerification,
} from '@/lib/emails/data-deletion';

export interface NewUserNotificationData {
  email: string;
  displayName: string;
  userId: string;
  signupMethod: string;
  timestamp: string;
}

export interface WorkspaceInvitationEmailData {
  invitedEmail: string;
  invitedByName: string;
  workspaceName: string;
  role: string;
  invitationId: string;
  acceptUrl: string;
  declineUrl: string;
}

export interface DataDeletionNotificationData {
  requestorEmail: string;
  userId: string | null;
  accounts: Array<{
    platform: string;
    accountName: string;
    accountHandle: string;
    appScopedUserId?: string;
    accountId: string;
  }>;
  confirmationCode: string;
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

export interface WelcomeEmailData {
  email: string;
  displayName: string;
  locale?: string;
}

export class EmailService {
  // Using mail.antwork.io subdomain (verified in Resend)
  private static fromEmail = process.env.RESEND_FROM_EMAIL || 'Iker from antwork <iker.gonzalez@mail.antwork.io>';
  private static replyToEmail = 'iker.gonzalez@antwork.io';
  private static adminEmail = process.env.ADMIN_EMAIL || 'iker.gonzalez@antwork.io';

  // Lazy initialization of Resend client to avoid build-time errors
  private static getResendClient(): Resend {
    return new Resend(process.env.RESEND_API_KEY);
  }

  /**
   * Send welcome email to new user after sign up
   */
  static async sendWelcomeEmail(data: WelcomeEmailData): Promise<void> {
    try {
      const resend = this.getResendClient();
      const locale = data.locale === 'es' ? 'es' : 'en';
      const firstName = (data.displayName || (locale === 'es' ? 'amigo' : 'there')).split(' ')[0];
      const { subject, html } = renderWelcomeEmail(locale, firstName);
      const result = await resend.emails.send({
        from: this.fromEmail,
        replyTo: this.replyToEmail,
        to: data.email,
        subject,
        html,
      });

      console.log('✅ Welcome email sent successfully to', data.email, '- Result:', result);
    } catch (error) {
      // Reported: the user completes signup and never hears from us. The causes
      // are all ours — Resend key, verified domain, template render — and
      // nothing else in the product would ever surface it.
      // Deliberately still not rethrown: an email must not block signup.
      await reportServerError(error, 'email.welcome')
    }
  }

  /**
   * Send admin notification when a new user signs up (production only)
   */
  static async sendNewUserNotification(data: NewUserNotificationData): Promise<void> {
    // Only send in production environment
    const env = process.env.NEXT_PUBLIC_ENV || 'dev';
    if (env !== 'prd') {
      console.log('⏭️  Skipping admin notification in non-production environment');
      return;
    }

    try {
      const resend = this.getResendClient();
      const result = await resend.emails.send({
        from: this.fromEmail,
        replyTo: this.replyToEmail,
        to: this.adminEmail,
        subject: `🎉 New User Signup - ${data.displayName || data.email}`,
        text: TemplateEngine.render('new-user-notification', {
          displayName: data.displayName || 'Not provided',
          email: data.email,
          userId: data.userId,
          signupMethod: data.signupMethod,
          timestamp: data.timestamp,
          currentYear: new Date().getFullYear().toString(),
        }),
      });
      
      console.log('✅ Admin notification sent successfully - Result:', result);
    } catch (error) {
      // error-reporting: log-only — an internal heads-up to ourselves. The
      // signup it announces is already recorded as a product event.
      console.error('❌ Failed to send admin notification:', error);
    }
  }

  /**
   * Deliver a contact-form message to the admin inbox.
   *
   * Sent in every environment, unlike `sendNewUserNotification`. That one is a
   * heads-up about something already recorded elsewhere, so skipping dev costs
   * nothing; this one IS the delivery, and a dev deploy where the contact form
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
   * Send workspace invitation email
   */
  static async sendWorkspaceInvitation(data: WorkspaceInvitationEmailData): Promise<void> {
    try {
      const resend = this.getResendClient();
      
      const html = renderWorkspaceInvitation({
        invitedByName: data.invitedByName,
        workspaceName: data.workspaceName,
        role: data.role,
        acceptUrl: data.acceptUrl,
        declineUrl: data.declineUrl,
      });

      const result = await resend.emails.send({
        from: this.fromEmail,
        replyTo: this.replyToEmail,
        to: data.invitedEmail,
        subject: `You've been invited to join ${data.workspaceName} on Antwork`,
        html,
      });
      
      console.log('✅ Workspace invitation email sent successfully to', data.invitedEmail, '- Result:', result);
    } catch (error) {
      console.error('❌ Failed to send workspace invitation email:', error);
      throw error; // Throw error so we know invitation email failed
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
        from: this.fromEmail,
        replyTo: this.replyToEmail,
        to: data.email,
        subject: 'Verify your data deletion request - Antwork',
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
   * Send data deletion request notification to admin
   */
  static async sendDataDeletionNotification(data: DataDeletionNotificationData): Promise<void> {
    try {
      const resend = this.getResendClient();
      
      const html = renderDataDeletionNotification({
        requestorEmail: data.requestorEmail,
        userId: data.userId,
        confirmationCode: data.confirmationCode,
        accounts: data.accounts,
      });

      const result = await resend.emails.send({
        from: this.fromEmail,
        replyTo: this.replyToEmail,
        to: this.adminEmail,
        subject: `🗑️ Data Deletion Request - ${data.requestorEmail} (${data.accounts.length} account(s))`,
        html,
      });
      
      console.log('✅ Data deletion notification sent successfully to', this.adminEmail, '- Result:', result);
    } catch (error) {
      console.error('❌ Failed to send data deletion notification:', error);
      throw error;
    }
  }

  /**
   * Send data deletion confirmation email to user
   */
  static async sendDataDeletionConfirmation(data: DataDeletionConfirmationData): Promise<void> {
    try {
      const resend = this.getResendClient();
      
      const html = renderDataDeletionConfirmation({
        displayName: data.displayName,
        confirmationCode: data.confirmationCode,
        deletedAccountsCount: data.deletedAccountsCount,
        deletedPlatforms: data.deletedPlatforms,
        statusUrl: data.statusUrl,
      });

      const result = await resend.emails.send({
        from: this.fromEmail,
        replyTo: this.replyToEmail,
        to: data.email,
        subject: '✅ Your Data Deletion Request Has Been Completed - Antwork',
        html,
      });
      
      console.log('✅ Data deletion confirmation email sent successfully to', data.email, '- Result:', result);
    } catch (error) {
      console.error('❌ Failed to send data deletion confirmation email:', error);
      throw error;
    }
  }

}