import { nextRenewal, renewalsWithin, toISO } from '../domain/date.ts';
import type { Subscription } from '../domain/types.ts';
import { cycleLabel, formatPrice } from '../domain/money.ts';

function rule(s: Subscription): string {
  if (s.cycle_unit === 'week') return `FREQ=WEEKLY${s.cycle_count > 1 ? `;INTERVAL=${s.cycle_count}` : ''}`;
  if (s.cycle_unit === 'year') {
    const [, month, day] = s.base_date.split('-').map(Number);
    if (month === 2 && s.anchor_day === 29) return 'FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=-1';
    return `FREQ=YEARLY;BYMONTH=${month};BYMONTHDAY=${s.anchor_day}`;
  }
  const interval = s.cycle_count > 1 ? `;INTERVAL=${s.cycle_count}` : '';
  const day = s.anchor_day;
  if (day === 31) return `FREQ=MONTHLY${interval};BYMONTHDAY=-1`;
  if (day >= 29) return `FREQ=MONTHLY${interval};BYMONTHDAY=${Array.from({length: day - 27}, (_, i) => i + 28).join(',')};BYSETPOS=-1`;
  return `FREQ=MONTHLY${interval};BYMONTHDAY=${day}`;
}
const compact = (date: string) => date.replaceAll('-', '');
function url(title: string, date: string, details: string, recur?: string): string {
  const next = new Date(`${date}T00:00:00`); next.setDate(next.getDate() + 1);
  const params = new URLSearchParams({ action: 'TEMPLATE', text: title, dates: `${compact(date)}/${compact(`${next.getFullYear()}-${String(next.getMonth()+1).padStart(2,'0')}-${String(next.getDate()).padStart(2,'0')}`)}`, details });
  if (recur) params.set('recur', `RRULE:${recur}`);
  return `https://calendar.google.com/calendar/render?${params}`;
}
export function renewalUrl(s: Subscription, today = toISO(new Date())): string { return url(`${s.name} ${formatPrice(s.amount_minor, s.currency)}`, nextRenewal(s, today), `サブスク管理: ${cycleLabel(s)}の更新予定。Google カレンダーで保存してください。`, rule(s)); }
export function trialUrl(s: Subscription): string | null { return s.trial_end ? url(`${s.name} 無料体験終了`, s.trial_end, '無料体験の終了日です。Google カレンダーで保存してください。') : null; }
export function recurrenceRule(s: Subscription): string { return rule(s); }

/** Values that determine the renewal event title, date and RRULE. */
export function calendarEventKey(s: Subscription): string {
  return JSON.stringify([s.name, s.amount_minor, s.currency, s.cycle_unit, s.cycle_count, s.base_date, s.anchor_day, rule(s)]);
}
export function calendarStatus(s: Subscription): 'unsaved' | 'saved' | 'stale' {
  if (!s.calendar_saved) return 'unsaved';
  return s.calendar_saved.key === calendarEventKey(s) ? 'saved' : 'stale';
}
export function recurrenceMatchesDomain(s: Subscription, years = 5): boolean {
  const end = `${Number(s.base_date.slice(0,4)) + years}-12-31`;
  const domain = renewalsWithin(s, s.base_date, end);
  const r = rule(s);
  if (s.cycle_unit === 'week') return domain.every((d, i) => { const dt = new Date(`${s.base_date}T00:00:00`); dt.setDate(dt.getDate() + 7*s.cycle_count*i); return d === `${dt.getFullYear()}-${String(dt.getMonth()+1).padStart(2,'0')}-${String(dt.getDate()).padStart(2,'0')}`; });
  const [y0,m0] = s.base_date.split('-').map(Number);
  const generated: string[] = [];
  for(let i=0;i<domain.length;i++) { let y=y0,m=m0; if(s.cycle_unit==='year') y += i*s.cycle_count; else { const t=y*12+(m-1)+i*s.cycle_count; y=Math.floor(t/12);m=t%12+1; } const d=r.includes('BYMONTHDAY=-1')?new Date(y,m,0).getDate():Math.min(s.anchor_day,new Date(y,m,0).getDate()); generated.push(`${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`); }
  return domain.length === generated.length && domain.every((d,i)=>d===generated[i]);
}
