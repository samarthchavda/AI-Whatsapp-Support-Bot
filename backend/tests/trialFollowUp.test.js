jest.mock('../services/emailService', () => ({ sendEmail: jest.fn() }));
const Admin = require('../models/Admin');
const { sendEmail } = require('../services/emailService');
const { sendTrialFollowUp } = require('../services/trialFollowUpService');

const DAY = 86400000;
const merchant = (extra) => ({ _id: 'm1', role: 'admin', name: '<b>Asha</b>', email: 'asha@example.com', isActive: true, subscriptionStatus: 'trial', subscriptionEndDate: new Date(Date.now() - DAY), ...extra });
let claim;

beforeEach(() => {
  sendEmail.mockReset().mockResolvedValue({ success: true });
  jest.spyOn(Admin, 'updateOne').mockResolvedValue({});
  claim = jest.spyOn(Admin, 'findOneAndUpdate').mockResolvedValue({ _id: 'm1' });
});
afterEach(() => jest.restoreAllMocks());

test('emails a merchant whose trial ended, with the billing link', async () => {
  jest.spyOn(Admin, 'findById').mockResolvedValue(merchant());
  await sendTrialFollowUp('m1');
  const mail = sendEmail.mock.calls[0][0];
  expect(mail).toMatchObject({ to: 'asha@example.com', subject: 'Your Kwickbot trial has ended' });
  expect(mail.html).toContain('/dashboard/billing');
  expect(mail.html).toContain('&lt;b&gt;Asha');
});

test.each([
  ['a paying merchant', { subscriptionStatus: 'active' }],
  ['a trial with many days left', { subscriptionEndDate: new Date(Date.now() + 10 * DAY) }],
  ['a deactivated account', { isActive: false }]
])('does not email %s', async (_, extra) => {
  jest.spyOn(Admin, 'findById').mockResolvedValue(merchant(extra));
  await expect(sendTrialFollowUp('m1')).rejects.toMatchObject({ status: 400 });
  expect(sendEmail).not.toHaveBeenCalled();
});

test('does not send twice within 24 hours', async () => {
  jest.spyOn(Admin, 'findById').mockResolvedValue(merchant());
  claim.mockResolvedValue(null);
  await expect(sendTrialFollowUp('m1')).rejects.toMatchObject({ status: 409 });
  expect(sendEmail).not.toHaveBeenCalled();
});

test('a failed email is reported and can be tried again', async () => {
  jest.spyOn(Admin, 'findById').mockResolvedValue(merchant());
  sendEmail.mockResolvedValue({ success: false });
  await expect(sendTrialFollowUp('m1')).rejects.toMatchObject({ status: 502 });
  expect(Admin.updateOne).toHaveBeenCalledWith(expect.objectContaining({ _id: 'm1' }), { $set: { trialFollowUpSentAt: null } });
});
