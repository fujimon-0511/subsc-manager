// テスト用の契約データ
import type { Subscription } from './types.ts';

export function sample(o: Partial<Subscription> = {}): Subscription {
  return {
    id: 'a', name: 'サービスA', amount_minor: 1000, currency: 'JPY', cycle_unit: 'month', cycle_count: 1,
    base_date: '2027-01-15', anchor_day: Number((o.base_date ?? '2027-01-15').slice(8)), category: '動画',
    payment_method: null, trial_end: null, satisfaction: null, usage: null, cancel_url: null, memo: null,
    status: 'active', cancelled_on: null, calendar_saved: null,
    ...o,
  };
}
