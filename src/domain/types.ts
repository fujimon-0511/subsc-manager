export const CATEGORIES = ['動画', '音楽', 'ゲーム', '本・ニュース', '仕事・学習', 'クラウド・ツール', '生活', 'その他'] as const;
export const USAGES = ['毎日', '週に数回', '月に数回', 'ほとんど使わない'] as const;

export type Currency = 'JPY' | 'USD';
export type CycleUnit = 'week' | 'month' | 'year';

/** 日付は '2027-01-31' の形の文字列 */
export type Subscription = {
  id: string;
  name: string;
  amount_minor: number;
  currency: Currency;
  cycle_unit: CycleUnit;
  cycle_count: number;
  base_date: string;
  anchor_day: number;
  category: string;
  payment_method: string | null;
  trial_end: string | null;
  satisfaction: number | null;
  usage: string | null;
  cancel_url: string | null;
  memo: string | null;
  status: 'active' | 'cancelled';
  cancelled_on: string | null;
  calendar_saved: { on: string; key: string } | null;
};

export type Settings = {
  usd_rate_x100: number | null;
  rate_mode: 'auto' | 'manual';
  rate_date: string | null;
  rate_checked_on: string | null;
};
