import { anchorChoices, isValidDate, nextRenewal } from './date.ts';
import { CATEGORIES, USAGES, type Currency, type Subscription } from './types.ts';

export type Period = 'week' | 'month' | 'year' | 'months';

export type Form = {
  name: string;
  amount: string;
  currency: Currency;
  period: Period;
  months: string;
  next_date: string;
  anchor_day: number | null;
  category: string;
  payment_method: string;
  trial_end: string;
  satisfaction: number | null;
  usage: string | null;
  cancel_url: string;
  memo: string;
};

export type FormValue = Omit<Subscription, 'id' | 'status' | 'cancelled_on' | 'calendar_saved'>;
export type Errors = Partial<Record<keyof Form, string>>;

export const emptyForm = (): Form => ({
  name: '', amount: '', currency: 'JPY', period: 'month', months: '3', next_date: '', anchor_day: null,
  category: '', payment_method: '', trial_end: '', satisfaction: null, usage: null, cancel_url: '', memo: '',
});

/** 保存済みの契約を入力欄の形にする。次の更新日は今日以降の回にする。 */
export function toForm(s: Subscription, today: string): Form {
  return {
    name: s.name,
    amount: s.currency === 'JPY' ? String(s.amount_minor) : (s.amount_minor / 100).toFixed(2),
    currency: s.currency,
    period: s.cycle_unit === 'month' && s.cycle_count > 1 ? 'months' : s.cycle_unit,
    months: String(s.cycle_count > 1 ? s.cycle_count : 3),
    next_date: nextRenewal(s, today),
    anchor_day: s.anchor_day,
    category: s.category,
    payment_method: s.payment_method ?? '',
    trial_end: s.trial_end ?? '',
    satisfaction: s.satisfaction,
    usage: s.usage,
    cancel_url: s.cancel_url ?? '',
    memo: s.memo ?? '',
  };
}

/** 全角の数字や桁区切りを受け付けて、小数2桁までの数を100倍の整数にする */
export function parseDecimal2(text: string): number | null {
  const t = text.normalize('NFKC').replace(/[,\s円$]/g, '');
  if (!/^\d{1,9}(\.\d{0,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
}

export function validateForm(
  f: Form,
  today: string
): { ok: true; value: FormValue } | { ok: false; errors: Errors } {
  const errors: Errors = {};
  const name = f.name.trim();
  if (!name) errors.name = 'サービスの名前を入力してください';
  else if ([...name].length > 50) errors.name = '名前は50文字までです';

  const x100 = parseDecimal2(f.amount);
  let amount = 0;
  if (x100 === null || x100 <= 0) errors.amount = '0より大きい金額を数字で入力してください';
  else if (f.currency === 'USD') amount = x100;
  else if (x100 % 100 !== 0) errors.amount = '円の金額は小数なしで入力してください';
  else amount = x100 / 100;

  let count = 1;
  if (f.period === 'months') {
    count = Number(f.months.normalize('NFKC').trim());
    if (!Number.isInteger(count) || count < 2 || count > 24) errors.months = '2〜24の数字を入力してください';
  }
  const unit = f.period === 'months' ? 'month' : f.period;

  if (!isValidDate(f.next_date)) errors.next_date = '次の更新日を選んでください';
  else if (f.next_date < today) errors.next_date = '今日以降の日付を選んでください';

  if (!(CATEGORIES as readonly string[]).includes(f.category)) errors.category = 'カテゴリを選んでください';

  if (f.trial_end) {
    if (!isValidDate(f.trial_end)) errors.trial_end = '日付を選び直してください';
    else if (isValidDate(f.next_date) && f.trial_end > f.next_date)
      errors.trial_end = '次の更新日と同じ日か、それより前を選んでください';
  }
  const url = f.cancel_url.trim();
  if (url && !/^https?:\/\/\S+$/.test(url)) errors.cancel_url = 'http:// か https:// で始まるURLを入力してください';
  if ([...f.memo].length > 500) errors.memo = 'メモは500文字までです';

  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const day = Number(f.next_date.slice(8));
  const choices = anchorChoices(f.next_date, unit);
  return {
    ok: true,
    value: {
      name,
      amount_minor: amount,
      currency: f.currency,
      cycle_unit: unit,
      cycle_count: count,
      base_date: f.next_date,
      anchor_day: f.anchor_day !== null && choices.includes(f.anchor_day) ? f.anchor_day : day,
      category: f.category,
      payment_method: f.payment_method.trim() || null,
      trial_end: f.trial_end || null,
      satisfaction: f.satisfaction,
      usage: f.usage && (USAGES as readonly string[]).includes(f.usage) ? f.usage : null,
      cancel_url: url || null,
      memo: f.memo.trim() ? f.memo : null,
    },
  };
}
