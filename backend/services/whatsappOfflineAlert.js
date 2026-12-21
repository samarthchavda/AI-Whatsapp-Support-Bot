const emailService = require('./emailService');
const { getFrontendUrl } = require('./urlHelper');

const DEFAULT_REASON = 'Your Meta access token has expired, or the connection credentials are invalid. While disconnected, your bot cannot automatically respond to incoming customers.';

// Emails the merchant that a WhatsApp number stopped working, with a reconnect link
async function sendWhatsappOfflineAlert(user, { req = null, reason = DEFAULT_REASON } = {}) {
  const emailHtml = `
    <!DOCTYPE html>
    <html>
    <head>
      <style>
        body { font-family: 'Inter', Arial, sans-serif; background: #f3f4f6; margin: 0; padding: 0; }
        .container { max-width: 600px; margin: 40px auto; background: white; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 24px rgba(0,0,0,0.1); }
        .header { background: #ef4444; padding: 30px; text-align: center; }
        .header h1 { color: white; margin: 0; font-size: 24px; font-weight: 700; }
        .content { padding: 40px; }
        .content h2 { color: #1f2937; font-size: 20px; margin-bottom: 16px; }
        .content p { color: #6b7280; line-height: 1.6; margin-bottom: 16px; }
        .alert-box { background: #fef2f2; border: 1px solid #fee2e2; border-left: 4px solid #ef4444; padding: 20px; border-radius: 8px; margin: 24px 0; }
        .alert-title { color: #991b1b; font-weight: 700; font-size: 15px; margin-bottom: 6px; }
        .alert-desc { color: #7f1d1d; font-size: 14px; margin: 0; }
        .button { display: inline-block; background: #ef4444; color: white; padding: 12px 28px; border-radius: 8px; text-decoration: none; font-weight: 600; margin: 20px 0; }
        .footer { background: #f9fafb; padding: 20px; text-align: center; color: #9ca3af; font-size: 13px; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h1>⚠️ WhatsApp Connection Interrupted</h1>
        </div>
        <div class="content">
          <h2>Hello ${user.name},</h2>
          <p>Our automated monitoring system detected that your Kwickbot WhatsApp chatbot integration has gone offline.</p>
          
          <div class="alert-box">
            <div class="alert-title">Connection Status: Disconnected</div>
            <p class="alert-desc">${reason}</p>
          </div>

          <p>To resolve this, please log in to your dashboard, navigate to <strong>WA Connect</strong> under your accounts section, and reconnect your credentials.</p>
          
          <a href="${getFrontendUrl(req)}/dashboard/whatsapp-connect" class="button">Reconnect WhatsApp</a>

          <p>Best regards,<br><strong>Kwickbot Support Team</strong></p>
        </div>
        <div class="footer">
          <p>© ${new Date().getFullYear()} Kwickbot. All rights reserved.</p>
        </div>
      </div>
    </body>
    </html>
  `;

  const emailText = `Hello ${user.name},\n\nOur system detected that your Kwickbot WhatsApp connection has gone offline.\n\n${reason}\n\nWhile disconnected, your automated chatbot will not respond to customer queries. Please log in and reconnect your account:\n${getFrontendUrl(req)}/dashboard/whatsapp-connect\n\nBest regards,\nKwickbot Support Team`;

  await emailService.sendEmail({
    to: user.email,
    subject: '⚠️ ACTION REQUIRED: Your WhatsApp connection is offline',
    html: emailHtml,
    text: emailText
  });
}

module.exports = { sendWhatsappOfflineAlert };
