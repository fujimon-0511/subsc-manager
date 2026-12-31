import { isValidDate, lastDay, toISO } from './date.ts';
import { CATEGORIES, USAGES, type Settings, type Subscription } from './types.ts';

export type BackupSettings = { usd_rate_x100: number | null; notify_days: number };
export type Backup = { settings: BackupSettings; subscriptions: Subscription[] };

export const backupFileName = (now: Date) => `subsc-backup-${toISO(now)}.json`;

export function makeBackup(subs: Subscription[], settings: BackupSettings, now: Date): string {
  const offset = -now.getTimezoneOffset();
  const pad = (n: number) => String(Math.floor(Math.abs(n))).padStart(2, '0');
  const exportedAt =
    `${toISO(now)}T${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}` +
    `${offset < 0 ? '-' : '+'}${pad(offset / 60)}:${pad(offset % 60)}`;
  return JSON.stringify(
    {
      app: 'subsc-manager',
      version: 1,
      exportedAt,
      settings: { usd_rate_x100: settings.usd_rate_x100, notify_days: settings.notify_days },
      subscriptions: subs,
    },
    null,
    2
  );
}

const isInt = (v: unknown, min: number, max: number) =>
  Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
const isText = (v: unknown, max: number) => typeof v === 'string' && [...v].length <= max;
const optional = (v: unknown, check: (v: unknown) => boolean) => v === null || v === undefined || check(v);

function parseSubscription(raw: unknown): Subscription | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const s = raw as Subscription;
  const ok =
    isText(s.id, 100) && s.id !== '' &&
    isText(s.name, 50) && s.name.trim() !== '' &&
    isInt(s.amount_minor, 1, 100_000_000_000) &&
    (s.currency === 'JPY' || s.currency === 'USD') &&
    (s.cycle_unit === 'week' || s.cycle_unit === 'month' || s.cycle_unit === 'year') &&
    isInt(s.cycle_count, 1, s.cycle_unit === 'month' ? 24 : 1) &&
    isValidDate(s.base_date) &&
    isInt(s.anchor_day, 1, 31) &&
    (CATEGORIES as readonly unknown[]).includes(s.category) &&
    optional(s.payment_method, (v) => isText(v, 1000)) &&
    optional(s.trial_end, (v) => isValidDate(v) && v <= s.base_date) &&
    optional(s.satisfaction, (v) => isInt(v, 1, 5)) &&
    optional(s.usage, (v) => (USAGES as readonly unknown[]).includes(v)) &&
    optional(s.cancel_url, (v) => typeof v === 'string' && /^https?:\/\/\S+$/.test(v)) &&
    optional(s.memo, (v) => isText(v, 500)) &&
    (s.status === 'active' || s.status === 'cancelled') &&
    optional((s as Subscription & { cancelled_on?: unknown }).cancelled_on, isValidDate) &&
    optional((s as Subscription & { calendar_saved?: unknown }).calendar_saved, (v) => typeof v === 'object' && v !== null && isValidDate((v as any).on) && isText((v as any).key, 1000));
  if (!ok) return null;
  // 支払日と日付の食い違いは、月末だけ許す
  const [y, m, d] = s.base_date.split('-').map(Number);
  if (s.anchor_day !== d && !(s.anchor_day > d && d === lastDay(y, m))) return null;
  return {
    id: s.id, name: s.name, amount_minor: s.amount_minor, currency: s.currency, cycle_unit: s.cycle_unit,
    cycle_count: s.cycle_count, base_date: s.base_date, anchor_day: s.anchor_day, category: s.category,
    payment_method: s.payment_method ?? null, trial_end: s.trial_end ?? null,
    satisfaction: s.satisfaction ?? null, usage: s.usage ?? null, cancel_url: s.cancel_url ?? null,
    memo: s.memo ?? null, status: s.status, cancelled_on: s.status === 'active' ? null : ((s as Subscription & { cancelled_on?: string | null }).cancelled_on ?? null),
    calendar_saved: (s as Subscription & { calendar_saved?: Subscription['calendar_saved'] }).calendar_saved ?? null,
  };
}

/** ファイル全体を検査する。1か所でも誤りがあれば読み込まない。 */
export function parseBackup(text: string): { ok: true; data: Backup } | { ok: false; reason: string } {
  const fail = (reason: string) => ({ ok: false as const, reason });
  let json: any;
  try {
    json = JSON.parse(text);
  } catch {
    return fail('ファイルが壊れているか、バックアップのファイルではありません');
  }
  if (json?.app !== 'subsc-manager') return fail('このアプリのバックアップのファイルではありません');
  if (json.version !== 1) return fail('このアプリでは読めない版のバックアップです');
  const rate = json.settings?.usd_rate_x100 ?? null;
  const days = json.settings?.notify_days;
  if (!optional(rate, (v) => isInt(v, 1, 100_000_000)) || !isInt(days, 1, 14))
    return fail('設定の内容に誤りがあります');
  if (!Array.isArray(json.subscriptions)) return fail('契約の一覧がありません');
  const subscriptions: Subscription[] = [];
  const ids = new Set<string>();
  for (const [i, raw] of json.subscriptions.entries()) {
    const s = parseSubscription(raw);
    if (!s || ids.has(s.id)) return fail(`${i + 1}件目の契約の内容に誤りがあります`);
    ids.add(s.id);
    subscriptions.push(s);
  }
  return { ok: true, data: { settings: { usd_rate_x100: rate, notify_days: days }, subscriptions } };
}
