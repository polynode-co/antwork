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

}