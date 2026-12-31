import { isInTrial } from './date.ts';
import { ZERO, add, round, yearlyYen, type Fraction } from './money.ts';
import type { Subscription } from './types.ts';

export function byCategory(subs: Subscription[], rate: number | null, today: string) {
  const sums = new Map<string, Fraction>();
  let total = ZERO;
  for (const s of subs) {
    if (s.status !== 'active' || isInTrial(s, today)) continue;
    const y = yearlyYen(s, rate);
    if (!y) continue;
    sums.set(s.category, add(sums.get(s.category) ?? ZERO, y));
    total = add(total, y);
  }
  return [...sums]
    .sort(([, a], [, b]) => Number(a.n) / Number(a.d) < Number(b.n) / Number(b.d) ? 1 : -1)
    .map(([category, f]) => ({
      category,
      monthly: round(f, 12),
      percent: round({ n: f.n * total.d * BigInt(100), d: f.d * total.n }),
    }));
}

export function review(subs: Subscription[], rate: number | null, today: string) {
  let sum = ZERO;
  const items = subs
    .filter(
      (s) =>
        s.status === 'active' &&
        ((s.satisfaction !== null && s.satisfaction <= 2) || s.usage === 'ほとんど使わない')
    )
    .map((sub) => {
      const y = yearlyYen(sub, rate);
      const trial = isInTrial(sub, today);
      if (y && !trial) sum = add(sum, y);
      const reasons = [
        ...(sub.satisfaction !== null && sub.satisfaction <= 2 ? [`満足度が${sub.satisfaction}`] : []),
        ...(sub.usage === 'ほとんど使わない' ? ['ほとんど使わない'] : []),
      ];
      return { sub, trial, yearly: y ? round(y) : null, reasons };
    });
  return { items, savings: round(sum) };
}
