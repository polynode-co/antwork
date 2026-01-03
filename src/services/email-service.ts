import { Resend } from 'resend';
import { TemplateEngine } from '@/lib/template-engine';

export interface WelcomeEmailData {
  email: string;
  displayName: string;
}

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

export interface EmailVerificationData {
  email: string;
  displayName: string;
  verificationLink: string;
}

export interface PasswordResetData {
  email: string;
  displayName: string;
  resetLink: string;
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

export interface DatastoreCreationNotificationData {
  workspaceId: string;
  workspaceName: string;
  domain: string;
  dataStoreId: string;
  userEmail: string;
  userName: string;
  indexedPagesCount?: number;
  pageLimit?: number;
}

export class EmailService {
  // Using notifications.polynode.co subdomain (already configured in DNS and Resend)
  // IMPORTANT: Must use @notifications.polynode.co (the verified subdomain), not @polynode.co
  private static fromEmail = process.env.RESEND_FROM_EMAIL || 'Antwork <hello@notifications.polynode.co>';
  private static adminEmail = process.env.ADMIN_EMAIL || 'hello@antwork.io';
  
  // Lazy initialization of Resend client to avoid build-time errors
  private static getResendClient(): Resend {
    return new Resend(process.env.RESEND_API_KEY);
  }
  
  /**
   * Send a welcome email to a newly registered user
   */
  static async sendWelcomeEmail(data: WelcomeEmailData): Promise<void> {
    try {
      const resend = this.getResendClient();
      const result = await resend.emails.send({
        from: this.fromEmail,
        to: data.email,
        subject: 'Welcome to Antwork! 🎉',
        html: TemplateEngine.render('welcome-email', {
          displayName: data.displayName || 'there',
          currentYear: new Date().getFullYear().toString(),
        }),
      });
      
      console.log('✅ Welcome email sent successfully to', data.email, '- Result:', result);
    } catch (error) {
      console.error('❌ Failed to send welcome email:', error);
      // Don't throw - we don't want email failures to block user signup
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
        to: this.adminEmail,
        subject: `🎉 New User Signup - ${data.displayName || data.email}`,
        html: TemplateEngine.render('new-user-notification', {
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
      console.error('❌ Failed to send admin notification:', error);
      // Don't throw - we don't want email failures to block user signup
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
            
            <p>Accept this invitation to start collaborating on social media content, campaigns, and posts together.</p>
            
            <div class="button-container">
              <a href="${data.acceptUrl}" class="button button-accept">Accept Invitation</a>
              <a href="${data.declineUrl}" class="button button-decline">Decline</a>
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
   * Send email verification email
   */
  static async sendEmailVerification(data: EmailVerificationData): Promise<void> {
    try {
      const resend = this.getResendClient();
      const result = await resend.emails.send({
        from: this.fromEmail,
        to: data.email,
        subject: 'Verify Your Email Address - Antwork',
        html: TemplateEngine.render('email-verification', {
          displayName: data.displayName || 'there',
          verificationLink: data.verificationLink,
          currentYear: new Date().getFullYear().toString(),
        }),
      });
      
      console.log('✅ Email verification sent successfully to', data.email, '- Result:', result);
    } catch (error) {
      console.error('❌ Failed to send email verification:', error);
      throw error; // Throw error so caller knows verification email failed
    }
  }

  /**
   * Send password reset email
   */
  static async sendPasswordReset(data: PasswordResetData): Promise<void> {
    try {
      const resend = this.getResendClient();
      const result = await resend.emails.send({
        from: this.fromEmail,
        to: data.email,
        subject: 'Reset Your Password - Antwork',
        html: TemplateEngine.render('password-reset', {
          displayName: data.displayName || 'there',
          resetLink: data.resetLink,
          currentYear: new Date().getFullYear().toString(),
        }),
      });
      
      console.log('✅ Password reset email sent successfully to', data.email, '- Result:', result);
    } catch (error) {
      console.error('❌ Failed to send password reset email:', error);
      throw error; // Throw error so caller knows password reset email failed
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
        to: data.email,
        subject: 'Verify Your Data Deletion Request - Antwork',
        html: TemplateEngine.render('data-deletion-verification', {
          displayName: data.displayName || 'there',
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
              If you have any questions, please contact our support team at <strong>hello@antwork.io</strong>.
            </p>

            <p style="font-size: 14px; color: #666; margin-top: 20px;">
              Best regards,<br>
              <strong>The Antwork Team</strong>
            </p>
          </div>
        </body>
        </html>
      `;

      const result = await resend.emails.send({
        from: this.fromEmail,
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

  /**
   * Send admin notification when a new datastore is created
   */
  static async sendDatastoreCreationNotification(data: DatastoreCreationNotificationData): Promise<void> {
    try {
      const resend = this.getResendClient();
      
      const indexInfo = data.indexedPagesCount !== undefined
        ? `<p style="margin: 8px 0;"><strong>Indexed Pages:</strong> ${data.indexedPagesCount}${data.pageLimit ? ` (limit: ${data.pageLimit})` : ''}</p>`
        : '';

      const html = `
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
        </head>
        <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
          <div style="background: #fff; border: 1px solid #e0e0e0; border-radius: 8px; padding: 24px;">
            <h1 style="color: #10b981; margin-top: 0; font-size: 24px;">🔍 New Datastore Created</h1>
            
            <p style="font-size: 16px; margin-bottom: 20px;">
              A new Vertex AI datastore has been created and requires domain verification before indexing can begin.
            </p>

            <div style="background: #f0fdf4; border: 1px solid #10b981; border-radius: 4px; padding: 16px; margin-bottom: 20px;">
              <h2 style="font-size: 18px; margin-top: 0; margin-bottom: 12px; color: #10b981;">Datastore Details</h2>
              <p style="margin: 8px 0;"><strong>Workspace ID:</strong> ${data.workspaceId}</p>
              <p style="margin: 8px 0;"><strong>Workspace Name:</strong> ${data.workspaceName}</p>
              <p style="margin: 8px 0;"><strong>Domain:</strong> <code style="background: #fff; padding: 2px 6px; border-radius: 3px;">${data.domain}</code></p>
              <p style="margin: 8px 0;"><strong>Datastore ID:</strong> <code style="background: #fff; padding: 2px 6px; border-radius: 3px;">${data.dataStoreId}</code></p>
              ${indexInfo}
            </div>

            <div style="background: #f5f5f5; padding: 16px; border-radius: 4px; margin-bottom: 20px;">
              <h2 style="font-size: 18px; margin-top: 0; margin-bottom: 12px;">User Information</h2>
              <p style="margin: 8px 0;"><strong>User Name:</strong> ${data.userName}</p>
              <p style="margin: 8px 0;"><strong>User Email:</strong> ${data.userEmail}</p>
            </div>

            <div style="background: #fff3cd; border: 1px solid #ffc107; border-radius: 4px; padding: 12px; margin-bottom: 20px;">
              <p style="margin: 0; font-size: 14px; color: #856404;">
                <strong>⚠️ Action Required:</strong> You need to manually send an association request via Google Search Console
                so that the user can validate ownership of the domain and indexing can start.
              </p>
            </div>

            <div style="background: #e3f2fd; border: 1px solid #2196f3; border-radius: 4px; padding: 12px; margin-bottom: 20px;">
              <h3 style="font-size: 16px; margin-top: 0; margin-bottom: 8px; color: #1976d2;">Next Steps:</h3>
              <ol style="margin: 8px 0; padding-left: 20px; font-size: 14px;">
                <li>Go to <a href="https://console.cloud.google.com/gen-app-builder/data-stores" style="color: #2196f3;">Google Cloud Discovery Engine</a></li>
                <li>Find the datastore: <strong>${data.dataStoreId}</strong></li>
                <li>Send a domain verification request to: <strong>${data.userEmail}</strong></li>
                <li>User must verify domain ownership via Google Search Console</li>
                <li>Once verified, indexing will begin automatically</li>
              </ol>
            </div>

            <p style="font-size: 14px; color: #666; margin-bottom: 0;">
              This is an automated notification from Antwork's datastore creation system.
            </p>
          </div>
        </body>
        </html>
      `;

      const result = await resend.emails.send({
        from: this.fromEmail,
        to: this.adminEmail,
        subject: `🔍 New Datastore Created - ${data.domain} (${data.workspaceName})`,
        html,
      });
      
      console.log('✅ Datastore creation notification sent successfully to', this.adminEmail, '- Result:', result);
    } catch (error) {
      console.error('❌ Failed to send datastore creation notification:', error);
      // Don't throw - we don't want email failures to block datastore creation
    }
  }

}