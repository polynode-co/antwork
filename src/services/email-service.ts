import { Resend } from 'resend';
import { TemplateEngine } from '@/lib/template-engine';
import { reportServerError } from '@/lib/server-error-reporting';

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
      const subject = locale === 'es'
        ? 'bienvenido a antwork'
        : 'welcome to antwork';
      const templateName = `welcome-email-${locale}`;
      const result = await resend.emails.send({
        from: this.fromEmail,
        replyTo: this.replyToEmail,
        to: data.email,
        subject,
        html: TemplateEngine.render(templateName, {
          displayName: (data.displayName || (locale === 'es' ? 'amigo' : 'there')).split(' ')[0],
          currentYear: new Date().getFullYear().toString(),
        }),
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
      
      const html = `
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <style>
            body {
              font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
              line-height: 1.6;
              color: #333;
              max-width: 600px;
              margin: 0 auto;
              padding: 20px;
            }
            .container {
              background: #ffffff;
              border: 1px solid #e0e0e0;
              border-radius: 8px;
              padding: 32px;
              margin: 20px 0;
            }
            .header {
              text-align: center;
              margin-bottom: 32px;
            }
            .logo {
              font-size: 28px;
              font-weight: bold;
              color: #1a1a1a;
            }
            h1 {
              color: #1a1a1a;
              font-size: 24px;
              margin: 0 0 16px 0;
            }
            .invitation-details {
              background: #f5f5f5;
              border-radius: 6px;
              padding: 20px;
              margin: 24px 0;
            }
            .invitation-details p {
              margin: 8px 0;
            }
            .button-container {
              text-align: center;
              margin: 32px 0;
            }
            .button {
              display: inline-block;
              padding: 12px 32px;
              margin: 8px;
              border-radius: 6px;
              text-decoration: none;
              font-weight: 600;
              font-size: 16px;
            }
            .button-accept {
              background: #10b981;
              color: #ffffff;
            }
            .button-decline {
              background: #ef4444;
              color: #ffffff;
            }
            .footer {
              text-align: center;
              color: #666;
              font-size: 14px;
              margin-top: 32px;
              padding-top: 24px;
              border-top: 1px solid #e0e0e0;
            }
          </style>
        </head>
        <body>
          <div class="container">
            <div class="header">
              <div class="logo">Antwork</div>
            </div>
            
            <h1>You've been invited to join a workspace!</h1>
            
            <p>Hi there,</p>
            
            <p><strong>${data.invitedByName}</strong> has invited you to collaborate on the <strong>${data.workspaceName}</strong> workspace on Antwork.</p>
            
            <div class="invitation-details">
              <p><strong>Workspace:</strong> ${data.workspaceName}</p>
              <p><strong>Invited by:</strong> ${data.invitedByName}</p>
              <p><strong>Role:</strong> ${data.role.charAt(0).toUpperCase() + data.role.slice(1)}</p>
            </div>
            
            <p>Accept this invitation to start collaborating on social media content and posts together.</p>
            
            <div class="button-container">
              <a href="${data.acceptUrl}" class="button button-accept">Accept Invitation</a>
              <a href="${data.declineUrl}" class="button button-decline">Decline</a>
            </div>
            
            <div style="text-align: center; padding: 0 32px 24px;">
              <img src="https://antwork.io/profile.jpg" alt="Iker" width="48" height="48" style="border-radius: 50%; width: 48px; height: 48px; object-fit: cover; margin-bottom: 8px;" /><br>
              <span style="font-size: 14px; color: #666;">Iker from antwork</span>
            </div>
            <div class="footer">
              <p>This invitation will expire in 7 days.</p>
              <p>&copy; ${new Date().getFullYear()} Antwork. All rights reserved.</p>
            </div>
          </div>
        </body>
        </html>
      `;
      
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
      const result = await resend.emails.send({
        from: this.fromEmail,
        replyTo: this.replyToEmail,
        to: data.email,
        subject: 'Verify Your Data Deletion Request - Antwork',
        text: TemplateEngine.render('data-deletion-verification', {
          displayName: (data.displayName || 'there').split(' ')[0],
          verificationLink: data.verificationLink,
          currentYear: new Date().getFullYear().toString(),
        }),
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
      
      // Build accounts list HTML
      const accountsList = data.accounts.map(account => {
        const appScopedId = account.appScopedUserId ? `<br><strong>App-Scoped User ID:</strong> ${account.appScopedUserId}` : '';
        return `
          <li style="margin-bottom: 12px; padding: 12px; background: #f5f5f5; border-radius: 4px;">
            <strong>${account.platform.toUpperCase()}</strong><br>
            <strong>Account:</strong> ${account.accountName} (@${account.accountHandle})<br>
            <strong>Account ID:</strong> ${account.accountId}${appScopedId}
          </li>
        `;
      }).join('');

      const html = `
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
        </head>
        <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
          <div style="background: #fff; border: 1px solid #e0e0e0; border-radius: 8px; padding: 24px;">
            <h1 style="color: #d32f2f; margin-top: 0; font-size: 24px;">🗑️ Data Deletion Request</h1>
            
            <p style="font-size: 16px; margin-bottom: 20px;">
              A user has requested deletion of their social media account data.
            </p>

            <div style="background: #f5f5f5; padding: 16px; border-radius: 4px; margin-bottom: 20px;">
              <h2 style="font-size: 18px; margin-top: 0; margin-bottom: 12px;">Request Details</h2>
              <p style="margin: 8px 0;"><strong>Requestor Email:</strong> ${data.requestorEmail}</p>
              ${data.userId ? `<p style="margin: 8px 0;"><strong>User ID:</strong> ${data.userId}</p>` : ''}
              <p style="margin: 8px 0;"><strong>Confirmation Code:</strong> <code style="background: #fff; padding: 2px 6px; border-radius: 3px;">${data.confirmationCode}</code></p>
              <p style="margin: 8px 0;"><strong>Accounts to Delete:</strong> ${data.accounts.length}</p>
            </div>

            <div style="margin-bottom: 20px;">
              <h2 style="font-size: 18px; margin-bottom: 12px;">Connected Accounts</h2>
              <ul style="list-style: none; padding: 0; margin: 0;">
                ${accountsList}
              </ul>
            </div>

            <div style="background: #fff3cd; border: 1px solid #ffc107; border-radius: 4px; padding: 12px; margin-bottom: 20px;">
              <p style="margin: 0; font-size: 14px; color: #856404;">
                <strong>⚠️ Action Required:</strong> Please review and manually process this deletion request. 
                Deletion is not automatic to prevent unintended data loss.
              </p>
            </div>

            <div style="text-align: center; margin: 24px 0;">
              <p style="margin-bottom: 12px; font-size: 14px; color: #666;">
                To process this deletion request:
              </p>
              <div style="background: #f5f5f5; padding: 12px; border-radius: 4px; margin-bottom: 12px;">
                <p style="margin: 0 0 8px 0; font-size: 12px; color: #666; font-weight: 600;">Using the script:</p>
                <code style="display: block; background: #fff; padding: 8px; border-radius: 4px; font-size: 11px; word-break: break-all; margin-bottom: 8px;">
                  node scripts/process-deletion-request.js ${data.confirmationCode}
                </code>
                <p style="margin: 8px 0 0 0; font-size: 11px; color: #666;">
                  Or make a POST request with <code style="background: #fff; padding: 2px 4px; border-radius: 2px;">x-admin-token</code> header
                </p>
              </div>
              <p style="margin: 0; font-size: 11px; color: #666;">
                Confirmation Code: <strong>${data.confirmationCode}</strong>
              </p>
            </div>

            <p style="font-size: 14px; color: #666; margin-bottom: 0;">
              This is an automated notification from AntWork's data deletion system.
            </p>
          </div>
        </body>
        </html>
      `;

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
      
      // Build platforms list
      const platformsList = data.deletedPlatforms.length > 0
        ? data.deletedPlatforms.map(p => p.charAt(0).toUpperCase() + p.slice(1)).join(', ')
        : 'None';

      const html = `
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
        </head>
        <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
          <div style="background: #fff; border: 1px solid #e0e0e0; border-radius: 8px; padding: 24px;">
            <h1 style="color: #10b981; margin-top: 0; font-size: 24px;">✅ Data Deletion Completed</h1>
            
            <p style="font-size: 16px; margin-bottom: 20px;">
              Hi ${data.displayName},
            </p>

            <p style="font-size: 16px; margin-bottom: 20px;">
              Your data deletion request has been processed successfully. All your connected social media account data has been permanently deleted from our system.
            </p>

            <div style="background: #f0fdf4; border: 1px solid #10b981; border-radius: 4px; padding: 16px; margin-bottom: 20px;">
              <h2 style="font-size: 18px; margin-top: 0; margin-bottom: 12px; color: #10b981;">Deletion Summary</h2>
              <p style="margin: 8px 0;"><strong>Confirmation Code:</strong> <code style="background: #fff; padding: 2px 6px; border-radius: 3px;">${data.confirmationCode}</code></p>
              <p style="margin: 8px 0;"><strong>Accounts Deleted:</strong> ${data.deletedAccountsCount}</p>
              <p style="margin: 8px 0;"><strong>Platforms:</strong> ${platformsList}</p>
            </div>

            <div style="background: #f5f5f5; padding: 16px; border-radius: 4px; margin-bottom: 20px;">
              <h2 style="font-size: 18px; margin-top: 0; margin-bottom: 12px;">What Was Deleted</h2>
              <ul style="margin: 8px 0; padding-left: 20px;">
                <li>All stored social account connections</li>
                <li>Authentication tokens and access tokens</li>
                <li>Any cached content from these platforms</li>
              </ul>
              <p style="margin: 12px 0 0 0; font-size: 14px; color: #666;">
                <strong>Note:</strong> Your AntWork account and other data were not affected. Only social media account connections were removed.
              </p>
            </div>

            <div style="text-align: center; margin: 24px 0;">
              <a href="${data.statusUrl}" style="display: inline-block; padding: 12px 24px; background: #FFC700; color: #ffffff; text-decoration: none; border-radius: 6px; font-weight: 600;">
                View Deletion Status →
              </a>
            </div>

            <div style="background: #fff3cd; border: 1px solid #ffc107; border-radius: 4px; padding: 12px; margin-bottom: 20px;">
              <p style="margin: 0; font-size: 14px; color: #856404;">
                <strong>Important:</strong> Data deletion is permanent and cannot be undone. If you wish to use our service again, you will need to reconnect your accounts.
              </p>
            </div>

            <p style="font-size: 14px; color: #666; margin-bottom: 0;">
              If you have any questions, please contact our support team at <strong>iker.gonzalez@antwork.io</strong>.
            </p>

            <p style="font-size: 14px; color: #666; margin-top: 20px; text-align: center;">
              <img src="https://antwork.io/profile.jpg" alt="Iker" width="48" height="48" style="border-radius: 50%; width: 48px; height: 48px; object-fit: cover; margin-bottom: 8px;" /><br>
              Best regards,<br>
              <strong>Iker from antwork</strong>
            </p>
          </div>
        </body>
        </html>
      `;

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