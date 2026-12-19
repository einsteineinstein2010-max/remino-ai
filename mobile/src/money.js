// Monthly budget: spending categories and how money is written.
import { colors } from './theme';

// [key, label, icon, colour]. Same keys as the server (BUDGET_CATS in backend/app/models.py).
export const SPEND_CATS = [
  ['food', 'Food & dining', 'restaurant-outline', '#F59E0B'],
  ['groceries', 'Groceries', 'basket-outline', '#22A55B'],
  ['transport', 'Transport', 'bus-outline', '#3B82F6'],
  ['shopping', 'Shopping', 'bag-handle-outline', '#EC4899'],
  ['bills', 'Bills & recharge', 'flash-outline', '#06B6D4'],
  ['entertainment', 'Entertainment', 'film-outline', '#A855F7'],
  ['health', 'Health', 'medkit-outline', '#14B8A6'],
  ['education', 'Education', 'school-outline', '#6366F1'],
  ['other', 'Other', 'ellipsis-horizontal-circle-outline', '#94A3B8'],
];
export const spendCat = (key) => {
  const c = SPEND_CATS.find((x) => x[0] === key) || SPEND_CATS[SPEND_CATS.length - 1];
  return { key: c[0], label: c[1], icon: c[2], color: c[3] };
};

/** ₹1,23,456 (Indian grouping, whole rupees). */
export function rupees(x) {
  const n = Math.round(Math.abs(Number(x) || 0));
  return `${x < 0 && n ? '-' : ''}₹${n.toLocaleString('en-IN')}`;
}

/** ₹950, ₹5.2k, ₹1.4L: for small tiles. */
export function rupeesShort(x) {
  const n = Math.abs(Number(x) || 0);
  const sign = x < 0 && n >= 1 ? '-' : '';
  if (n >= 100000) return `${sign}₹${(n / 100000).toFixed(n >= 1000000 ? 0 : 1).replace(/\.0$/, '')}L`;
  if (n >= 1000) return `${sign}₹${(n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, '')}k`;
  return `${sign}₹${Math.round(n)}`;
}

// ok / near / over -> colours for bars and words.
export function statusTone(status) {
  if (status === 'over') return { bar: colors.red, text: colors.red, soft: colors.redSoft };
  if (status === 'near') return { bar: '#F59E0B', text: colors.amber, soft: colors.amberSoft };
  return { bar: colors.ok, text: colors.ok, soft: colors.okSoft };
}

/** One short line about the month: "83% used, 10 days left". */
export function budgetLine(b) {
  if (!b || !b.monthly_limit) return null;
  const days = b.days_left === 1 ? '1 day left' : `${b.days_left} days left`;
  if (b.status === 'over') return `${rupees(-b.left)} over budget${b.is_current ? `, ${days}` : ''}`;
  return `${b.pct}% used${b.is_current ? `, ${days}` : ''}`;
}

const pad = (n) => String(n).padStart(2, '0');
export const isoDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const monthKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;

/** "Today", "Yesterday", "Mon 17 Nov". */
export function spendDay(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const day = new Date(y, m - 1, d);
  const today = new Date();
  const diff = Math.round((new Date(today.getFullYear(), today.getMonth(), today.getDate()) - day) / 86400000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return day.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
}

// ---------------------------------------------------------------- payment reminders
// Bills, fees, rent, EMI, recharges, subscriptions, insurance: anything you pay. Same rule as the
// server (backend/app/services/amounts.py), so the "To pay" box shows on the same reminders.
const PAY_CATS = ['bill', 'subscription', 'renewal'];
const PAY_WORDS = /\b(pay|fees?|rent|emi|premium|recharge|bill|loan|tax|tuition|instal+ment|insurance)\b/i;

/** Is this reminder about paying money? r: { category, title, extra }. */
export function isPayment(r) {
  if (!r) return false;
  if (r.extra && Number(r.extra.amount) > 0) return true;
  return PAY_CATS.includes(r.category) || PAY_WORDS.test(r.title || '');
}

/** The amount to pay as a number, or 0 when none was added. */
export function payAmount(r) {
  const n = Number(r && r.extra && r.extra.amount);
  return n > 0 ? n : 0;
}

/** ₹1,846 or ₹1,846.50 (paise only when there are some). */
export function rupeesExact(x) {
  const n = Math.abs(Number(x) || 0);
  const whole = Math.floor(n);
  const paise = Math.round((n - whole) * 100);
  return `₹${whole.toLocaleString('en-IN')}${paise ? `.${String(paise).padStart(2, '0')}` : ''}`;
}

/** What a typed amount box holds -> a number, or null if it is empty or not a number. */
export function readAmount(text) {
  const t = String(text || '').replace(/[^\d.]/g, '');
  if (!t) return null;
  const n = Number(t);
  return n > 0 && n <= 100000000 ? Math.round(n * 100) / 100 : null;
}
