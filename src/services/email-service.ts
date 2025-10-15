import { Resend } from 'resend';

export interface WelcomeEmailData {
  email: string;
  displayName: string;
}

export class EmailService {
  // Using notifications.polynode.co subdomain (already configured in DNS and Resend)
  // IMPORTANT: Must use @notifications.polynode.co (the verified subdomain), not @polynode.co
  private static fromEmail = process.env.RESEND_FROM_EMAIL || 'Antwork <hello@notifications.polynode.co>';
  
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
        html: this.getWelcomeEmailTemplate(data),
      });
      
      console.log('✅ Welcome email sent successfully to', data.email, '- Result:', result);
    } catch (error) {
      console.error('❌ Failed to send welcome email:', error);
      // Don't throw - we don't want email failures to block user signup
    }
  }

  /**
   * Generate the HTML template for the welcome email
   */
  private static getWelcomeEmailTemplate(data: WelcomeEmailData): string {
    return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Welcome to Antwork</title>
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
      line-height: 1.6;
      color: #183b4e;
      margin: 0;
      padding: 0;
      background-color: #f3e7d0;
    }
    .container {
      max-width: 600px;
      margin: 40px auto;
      background: #ffffff;
      border-radius: 12px;
      overflow: hidden;
      box-shadow: 0 4px 12px rgba(24, 59, 78, 0.15);
      border: 1px solid #e0e0e0;
    }
    .header {
      background: #f3e7d0;
      padding: 40px 20px;
      text-align: center;
      color: #183b4e;
      position: relative;
      overflow: hidden;
    }
    .ant {
      position: absolute;
      font-size: 40px;
      user-select: none;
      pointer-events: none;
    }
    .ant-1 { top: 15%; left: 8%; opacity: 0.25; font-size: 50px; }
    .ant-2 { top: 20%; right: 15%; opacity: 0.2; font-size: 35px; }
    .ant-3 { bottom: 1%; left: 20%; opacity: 0.15; font-size: 45px; }
    .ant-4 { bottom: 15%; right: 10%; opacity: 0.25; font-size: 30px; }
    .ant-5 { top: 60%; left: 12%; opacity: 0.15; font-size: 25px; }
    .ant-6 { top: 35%; right: 5%; opacity: 0.2; font-size: 35px; }
    .header h1 {
      margin: 0;
      font-size: 32px;
      font-weight: 700;
      color: #183b4e;
      position: relative;
      z-index: 1;
    }
    .content {
      padding: 40px 30px;
    }
    .content h2 {
      color: #183b4e;
      font-size: 24px;
      margin-top: 0;
      margin-bottom: 20px;
      font-weight: 600;
    }
    .content p {
      margin: 16px 0;
      color: #183b4e;
      font-size: 16px;
    }
    .cta-button {
      display: inline-block;
      margin: 30px 0;
      padding: 16px 36px;
      background: linear-gradient(135deg, #FFC700 0%, #f3e7d0 100%);
      color: #183b4e;
      text-decoration: none;
      border-radius: 8px;
      font-weight: 700;
      font-size: 16px;
      transition: all 0.3s ease;
      box-shadow: 0 4px 12px rgba(255, 199, 0, 0.3);
    }
    .cta-button:hover {
      transform: translateY(-2px);
      box-shadow: 0 6px 16px rgba(255, 199, 0, 0.4);
    }
    .features {
      margin: 30px 0;
      padding: 0;
      list-style: none;
    }
    .features li {
      padding: 12px 0;
      padding-left: 35px;
      position: relative;
      color: #183b4e;
      font-size: 15px;
    }
    .features li:before {
      content: "✓";
      position: absolute;
      left: 0;
      color: #FFC700;
      font-weight: bold;
      font-size: 20px;
      background: #183b4e;
      width: 24px;
      height: 24px;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 14px;
    }
    .footer {
      padding: 30px;
      text-align: center;
      background-color: #f3e7d0;
      border-top: 1px solid #e0e0e0;
    }
    .footer p {
      margin: 8px 0;
      font-size: 14px;
      color: #183b4e;
    }
    .footer a {
      color: #3A86FF;
      text-decoration: none;
      font-weight: 500;
    }
    .footer a:hover {
      text-decoration: underline;
    }
    .brand-highlight {
      color: #FFC700;
      font-weight: 600;
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <!-- Background Ants -->
      <div class="ant ant-1">🐜</div>
      <div class="ant ant-2">🐜</div>
      <div class="ant ant-3">🐜</div>
      <div class="ant ant-4">🐜</div>
      <div class="ant ant-5">🐜</div>
      <div class="ant ant-6">🐜</div>
      
      <h1>🎉 Welcome to Antwork!</h1>
    </div>
    
    <div class="content">
      <h2>Hi ${data.displayName || 'there'}! 👋</h2>
      
      <p>
        We're thrilled to have you on board! Antwork is your all-in-one platform for scheduling and 
        managing social media content across LinkedIn, X (Twitter), Facebook, and Threads.
      </p>
      
      <p>Here's what you can do with Antwork:</p>
      
      <ul class="features">
        <li><strong>Visual Calendar:</strong> Schedule posts across all platforms with an intuitive calendar interface</li>
        <li><strong>Multiple Accounts:</strong> Connect personal profiles and company pages from different platforms</li>
        <li><strong>Team Collaboration:</strong> Organize content with Teams, Projects, and Campaigns</li>
        <li><strong>One Dashboard:</strong> Manage everything from a single, unified interface</li>
      </ul>
      
      <p>Ready to get started?</p>
      
      <center>
        <a href="https://antwork.io/onboarding" class="cta-button">
          Complete Your Setup →
        </a>
      </center>
      
      <p>
        If you have any questions or need help getting started, feel free to reach out to our support team at <strong>hello@antwork.io</strong>.
        We're here to help!
      </p>
      
      <p>
        Happy posting! 🚀<br>
        <strong>The Antwork Team</strong>
      </p>
    </div>
    
    <div class="footer">
      <p>
        <a href="https://antwork.io">Visit Antwork</a> • 
        <a href="https://antwork.io/privacy">Privacy Policy</a> • 
        <a href="https://antwork.io/terms">Terms of Service</a>
      </p>
      <p>
        © ${new Date().getFullYear()} Antwork. All rights reserved.
      </p>
    </div>
  </div>
</body>
</html>
    `.trim();
  }
}

