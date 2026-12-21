import { formatDate } from './format';

const DAY = 24 * 60 * 60 * 1000;

export function trialEnded(user, now = Date.now()) {
  return user?.subscriptionStatus === 'trial' && Boolean(user.subscriptionEndDate) && new Date(user.subscriptionEndDate).getTime() < now;
}

// "Trial ended 8 Dec 2026", "Trial ends in 3 days", or null when there is nothing to flag
export function trialNote(user, now = Date.now()) {
  if (user?.subscriptionStatus !== 'trial' || !user.subscriptionEndDate) return null;
  if (trialEnded(user, now)) return `Trial ended ${formatDate(user.subscriptionEndDate)}`;
  const days = Math.ceil((new Date(user.subscriptionEndDate).getTime() - now) / DAY);
  return days <= 3 ? `Trial ends in ${days} ${days === 1 ? 'day' : 'days'}` : null;
}
