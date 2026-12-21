// Emails a merchant whose trial ended, or ends within 3 days, with a link to choose a plan.
const Admin = require('../models/Admin');
const emailService = require('./emailService');
const { getFrontendUrl } = require('./urlHelper');

const DAY = 24 * 60 * 60 * 1000;
const SOON_DAYS = 3;
const REPEAT_AFTER = DAY;

const escapeHtml = (value) => String(value ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const refuse = (message, status = 400) => Object.assign(new Error(message), { status });

function checkTrial(user, now = Date.now()) {
  if (user.role === 'super_admin' || user.subscriptionStatus !== 'trial' || !user.subscriptionEndDate) {
    throw refuse('This merchant is not on a trial.');
  }
  if (user.isActive === false) throw refuse('This account is deactivated. Activate it first.');
  const left = new Date(user.subscriptionEndDate).getTime() - now;
  if (left > SOON_DAYS * DAY) throw refuse('This trial does not end in the next 3 days.');
  return { ended: left < 0 };
}

function buildEmail(user, { ended, billingUrl }) {
  const date = new Date(user.subscriptionEndDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });
  const subject = ended ? 'Your Kwickbot trial has ended' : 'Your Kwickbot trial is ending soon';
  const lead = ended ? `Your Kwickbot free trial ended on ${date}.` : `Your Kwickbot free trial ends on ${date}.`;
  const body = 'Choose a plan to keep your WhatsApp chatbot, order messages and cart reminders running. Your store, contacts and settings are saved.';
  const help = 'If you have a question about the plans, contact us from the Support page in your dashboard.';
  const name = user.name || user.businessName || 'there';
  return {
    subject,
    text: `Hello ${name},\n\n${lead}\n\n${body}\n\nChoose a plan: ${billingUrl}\n\n${help}\n\nKwickbot Support Team`,
    html: `<!DOCTYPE html>
<html>
<body style="margin:0;padding:32px 16px;background:#f3f4f6;font-family:Arial,sans-serif;color:#374151;line-height:1.6">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;padding:32px">
    <h1 style="margin:0 0 16px;font-size:20px;color:#111827">${subject}</h1>
    <p>Hello ${escapeHtml(name)},</p>
    <p>${lead}</p>
    <p>${body}</p>
    <p style="margin:24px 0"><a href="${escapeHtml(billingUrl)}" style="display:inline-block;background:#059669;color:#ffffff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:600">Choose a plan</a></p>
    <p>${help}</p>
    <p>Kwickbot Support Team</p>
  </div>
</body>
</html>`
  };
}

async function sendTrialFollowUp(userId, { req = null } = {}) {
  const user = await Admin.findById(userId);
  if (!user) throw refuse('User not found', 404);
  const { ended } = checkTrial(user);

  // Claimed in the database first, so two clicks or two admins cannot send it twice
  const sentAt = new Date();
  const previous = user.trialFollowUpSentAt || null;
  const claimed = await Admin.findOneAndUpdate(
    { _id: user._id, $or: [{ trialFollowUpSentAt: null }, { trialFollowUpSentAt: { $lte: new Date(sentAt.getTime() - REPEAT_AFTER) } }] },
    { $set: { trialFollowUpSentAt: sentAt } }
  );
  if (!claimed) throw refuse('A follow-up was already sent in the last 24 hours.', 409);

  try {
    const email = buildEmail(user, { ended, billingUrl: `${getFrontendUrl(req)}/dashboard/billing` });
    const result = await emailService.sendEmail({ to: user.email, ...email });
    if (!result?.success) throw new Error(result?.message || 'Email not sent');
  } catch (error) {
    await Admin.updateOne({ _id: user._id, trialFollowUpSentAt: sentAt }, { $set: { trialFollowUpSentAt: previous } });
    console.error('Trial follow-up email failed:', error.message);
    throw refuse('The email could not be sent. Check the email settings.', 502);
  }
  return { user, sentAt, ended };
}

module.exports = { sendTrialFollowUp, checkTrial, buildEmail };
