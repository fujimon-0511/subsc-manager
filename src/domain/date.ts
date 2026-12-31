import type { CycleUnit, Subscription } from './types.ts';

const pad = (n: number) => String(n).padStart(2, '0');

export const ymd = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
export const toISO = (date: Date) => ymd(date.getFullYear(), date.getMonth() + 1, date.getDate());
export const toDate = (s: string) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};
export const lastDay = (y: number, m: number) => new Date(y, m, 0).getDate();

export function isValidDate(s: unknown): s is string {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && toISO(toDate(s)) === s;
}

export function addDays(s: string, days: number): string {
  const d = toDate(s);
  return toISO(new Date(d.getFullYear(), d.getMonth(), d.getDate() + days));
}

export function daysBetween(from: string, to: string): number {
  const utc = (s: string) => Date.parse(`${s}T00:00:00Z`);
  return Math.round((utc(to) - utc(from)) / 86_400_000);
}

/** ○か月後の日付。その月に支払日がなければ月末日。 */
export function addMonths(base: string, months: number, anchor: number): string {
  const [y, m] = base.split('-').map(Number);
  const total = y * 12 + (m - 1) + months;
  const year = Math.floor(total / 12);
  const month = (total % 12) + 1;
  return ymd(year, month, Math.min(anchor, lastDay(year, month)));
}

export type Cycle = Pick<Subscription, 'base_date' | 'anchor_day' | 'cycle_unit' | 'cycle_count'>;

function occurrence(s: Cycle, index: number): string {
  if (s.cycle_unit === 'week') return addDays(s.base_date, 7 * s.cycle_count * index);
  const step = s.cycle_unit === 'year' ? 12 * s.cycle_count : s.cycle_count;
  return index === 0 ? s.base_date : addMonths(s.base_date, step * index, s.anchor_day);
}

/** from 以降 to 以下の支払日 */
export function renewalsWithin(s: Cycle, from: string, to: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < 6000; i++) {
    const date = occurrence(s, i);
    if (date > to) break;
    if (date >= from) out.push(date);
  }
  return out;
}

/** 今日以降で最初の支払日 */
export function nextRenewal(s: Cycle, today: string): string {
  for (let i = 0; ; i++) {
    const date = occurrence(s, i);
    if (date >= today) return date;
  }
}

export const isSoon = (date: string, today: string) => {
  const days = daysBetween(today, date);
  return days >= 0 && days <= 7;
};

export const isInTrial = (s: { trial_end: string | null }, today: string) =>
  s.trial_end !== null && today <= s.trial_end;

/** 「毎月何日払いか」を確認する必要があるときの選択肢。不要なら空。 */
export function anchorChoices(date: string, unit: CycleUnit): number[] {
  if (unit === 'week') return [];
  const [y, m, d] = date.split('-').map(Number);
  if (d !== lastDay(y, m) || d === 31) return [];
  // 年払いは毎年同じ月なので、日が変わるのは2月だけ
  const max = unit === 'month' ? 31 : m === 2 ? 29 : d;
  if (max === d) return [];
  return Array.from({ length: max - d + 1 }, (_, i) => d + i);
}

export function formatDate(s: string): string {
  const d = toDate(s);
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日（${'日月火水木金土'[d.getDay()]}）`;
}
