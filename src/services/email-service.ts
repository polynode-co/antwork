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

}