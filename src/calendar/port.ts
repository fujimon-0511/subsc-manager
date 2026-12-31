// カレンダーの操作。本物（device.ts）とテスト用の模擬で同じ形にする
import type { EventSpec } from './plan.ts';

export type Permission = 'unsupported' | 'undetermined' | 'denied' | 'writeOnly' | 'full';

export type CalendarInfo = {
  id: string;
  title: string;
  account: string;
  google: boolean;
  writable: boolean;
};

export type FoundEvent = {
  id: string;
  title: string;
  date: string;
  notes: string;
  /** くり返し予定なら、この日以降すべてを消す */
  remove(): Promise<void>;
};

export type CalendarPort = {
  getPermission(): Promise<Permission>;
  requestPermission(): Promise<Permission>;
  listCalendars(): Promise<CalendarInfo[]>;
  listEvents(calendarId: string, from: string, to: string): Promise<FoundEvent[]>;
  createEvent(calendarId: string, spec: EventSpec, notes: string, notifyDays: number): Promise<string>;
};

export const calendarLabel = (c: { title: string; account: string }) =>
  `「${c.title}」（アカウント：${c.account}）`;

/** Google のカレンダーかどうかの推定。iPhone は Google を CalDAV として扱う。 */
export function looksLikeGoogle(sourceType: string, account: string, title: string): boolean {
  if (sourceType !== 'caldav' || /icloud/i.test(account)) return false;
  return /gmail|google|@/i.test(account) || /@(gmail\.com|group\.calendar\.google\.com)/i.test(title);
}
