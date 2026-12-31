import { isInTrial } from './date.ts';
import type { Currency, Subscription } from './types.ts';

// 途中で丸めないよう、年額（円）を分数のまま持つ
export type Fraction = { n: bigint; d: bigint };
export const ZERO: Fraction = { n: BigInt(0), d: BigInt(1) };

const gcd = (a: bigint, b: bigint): bigint => (b === ZERO.n ? a : gcd(b, a % b));
export const add = (a: Fraction, b: Fraction): Fraction => {
  const n = a.n * b.d + b.n * a.d;
  const d = a.d * b.d;
  const g = gcd(n, d);
  return { n: n / g, d: d / g };
};
/** 四捨五入（0以上のみ） */
export const round = (f: Fraction, divisor = 1): number => {
  const d = f.d * BigInt(divisor);
  return Number((BigInt(2) * f.n + d) / (BigInt(2) * d));
};

/** 年額（円）。ドルでレート未設定なら null */
export function yearlyYen(s: Subscription, rate: number | null): Fraction | null {
  const perYear = s.cycle_unit === 'week' ? 52 : s.cycle_unit === 'month' ? 12 : 1;
  const f = { n: BigInt(s.amount_minor) * BigInt(perYear), d: BigInt(s.cycle_count) };
  if (s.currency !== 'USD') return f;
  // セント × レート100倍 → 円
  return rate === null ? null : { n: f.n * BigInt(rate), d: f.d * BigInt(10000) };
}

export function totals(subs: Subscription[], rate: number | null, today: string) {
  let sum = ZERO;
  let trial = ZERO;
  let trialCount = 0;
  let excluded = 0;
  for (const s of subs) {
    if (s.status !== 'active') continue;
    const y = yearlyYen(s, rate);
    if (!y) excluded++;
    if (isInTrial(s, today)) {
      trialCount++;
      if (y) trial = add(trial, y);
    } else if (y) sum = add(sum, y);
  }
  return {
    monthly: round(sum, 12),
    yearly: round(sum),
    trialMonthly: round(trial, 12),
    trialYearly: round(trial),
    trialCount,
    excluded,
  };
}

export const yen = (n: number) => `${n.toLocaleString('ja-JP')}円`;

export function formatPrice(amountMinor: number, currency: Currency): string {
  if (currency === 'JPY') return yen(amountMinor);
  return `$${Math.floor(amountMinor / 100).toLocaleString('en-US')}.${String(amountMinor % 100).padStart(2, '0')}`;
}

export function cycleLabel(s: Pick<Subscription, 'cycle_unit' | 'cycle_count'>): string {
  if (s.cycle_unit === 'week') return '毎週';
  if (s.cycle_unit === 'year') return '毎年';
  return s.cycle_count === 1 ? '毎月' : `${s.cycle_count}か月ごと`;
}
