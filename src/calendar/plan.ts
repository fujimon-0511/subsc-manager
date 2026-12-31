// 契約から「カレンダーに入れるべき予定」を決める（iPhone の機能を使わないのでテストできる）
import { addDays, addMonths, nextRenewal, renewalsWithin } from '../domain/date.ts';
import { formatPrice } from '../domain/money.ts';
import type { Subscription } from '../domain/types.ts';

export const MARKER_PREFIX = 'subsc-manager:';
export const marker = (id: string) => `${MARKER_PREFIX}${id}`;

export type Repeat = { frequency: 'weekly' | 'monthly' | 'yearly'; interval: number; lastDay: boolean };
export type EventSpec = { kind: 'renewal' | 'trial'; title: string; date: string; repeat: Repeat | null };

/** 終日予定の開始（0時）から数えた通知時刻（分）。days 日前の午前9時。 */
export const alarmOffsetMinutes = (days: number) => -days * 24 * 60 + 9 * 60;

function repeatFor(s: Subscription): Repeat | null {
  const make = (frequency: Repeat['frequency'], lastDay = false) => ({
    frequency,
    interval: s.cycle_count,
    lastDay,
  });
  if (s.cycle_unit === 'week') return make('weekly');
  if (s.cycle_unit === 'year') {
    return s.anchor_day === 29 && s.base_date.slice(5, 7) === '02' ? null : make('yearly');
  }
  if (s.anchor_day <= 28) return make('monthly');
  return s.anchor_day === 31 ? make('monthly', true) : null;
}

export function planEvents(s: Subscription, today: string): EventSpec[] {
  if (s.status !== 'active') return [];
  const title = `${s.name} ${formatPrice(s.amount_minor, s.currency)}`;
  const next = nextRenewal(s, today);
  const repeat = repeatFor(s);
  let events: EventSpec[];
  if (repeat) events = [{ kind: 'renewal', title, date: next, repeat }];
  else {
    // くり返しで表せない日付は、今後12か月分（なくても次の1回）を個別に作る
    const dates = renewalsWithin(s, today, addDays(addMonths(today, 12, Number(today.slice(8))), -1));
    events = (dates.length > 0 ? dates : [next]).map((date) => ({ kind: 'renewal', title, date, repeat: null }));
  }
  if (s.trial_end && s.trial_end >= today) {
    events.push({ kind: 'trial', title: `${s.name} 無料体験終了`, date: s.trial_end, repeat: null });
  }
  return events;
}

export function repeatLabel(e: EventSpec): string {
  if (!e.repeat) return '1回';
  const { frequency, interval, lastDay } = e.repeat;
  if (frequency === 'weekly') return '毎週くり返し';
  if (frequency === 'yearly') return '毎年くり返し';
  return `${interval === 1 ? '毎月' : `${interval}か月ごと`}${lastDay ? 'の最終日' : ''}にくり返し`;
}
