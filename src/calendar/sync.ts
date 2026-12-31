// 保存済みの内容をカレンダーへ反映する。失敗しても契約データは変えない
import { addDays, addMonths, formatDate } from '../domain/date.ts';
import type { Subscription } from '../domain/types.ts';
import type { Repo } from '../db/repo.ts';
import { marker, planEvents, repeatLabel, type EventSpec } from './plan.ts';
import { calendarLabel, type CalendarInfo, type CalendarPort, type FoundEvent } from './port.ts';

class CalendarProblem extends Error {}

export function describeError(e: unknown): string {
  if (e instanceof CalendarProblem) return e.message;
  const text = (e instanceof Error ? e.message : String(e))
    .replace(/[0-9A-F]{8}-[0-9A-F-]{27,}(:\S+)?/gi, '（ID）')
    .slice(0, 200);
  return `iPhone のカレンダーでエラーが起きました（${text}）`;
}

async function ownEvents(port: CalendarPort, calendarId: string, mark: string, from: string, to: string) {
  const events = await port.listEvents(calendarId, from, to);
  // 印が完全に一致する、今日以降の予定だけ。印のない予定には触らない
  return events.filter((e: FoundEvent) => e.notes.trim() === mark && e.date >= from);
}

/** この印の今日以降の予定をすべて消す */
export async function removeFuture(port: CalendarPort, calendarId: string, mark: string, today: string, until: string) {
  for (let i = 0; i < 200; i++) {
    const [first] = await ownEvents(port, calendarId, mark, today, until);
    if (!first) return;
    await first.remove();
  }
  throw new CalendarProblem('予定を消しきれませんでした。もう一度お試しください');
}

export type Env = {
  repo: Repo;
  port: CalendarPort;
  today: () => string;
  now: () => Date;
};

const searchUntil = (today: string, dates: string[]) =>
  dates.reduce((max, d) => (addDays(d, 40) > max ? addDays(d, 40) : max), addMonths(today, 25, 1));

async function loadCalendars(port: CalendarPort): Promise<CalendarInfo[]> {
  const permission = await port.getPermission();
  if (permission !== 'full') {
    throw new CalendarProblem('カレンダーの「フルアクセス」が許可されていません。設定画面の案内を確認してください');
  }
  return port.listCalendars();
}

async function syncOne(env: Env, id: string): Promise<string | null> {
  const { repo, port } = env;
  const today = env.today();
  const sub = repo.get(id);
  const settings = repo.settings();
  const records = repo.events(id);
  const target = sub && sub.status === 'active' ? settings.calendar_id : null;
  const mark = marker(id);
  const used = new Set(records.map((r) => r.calendar_id));
  if (settings.calendar_id) used.add(settings.calendar_id);

  const before = JSON.stringify([sub, settings]);
  let message: string | null = null;
  if (used.size > 0) {
    const calendars = await loadCalendars(port);
    const specs = sub && target ? planEvents(sub, today) : [];
    const until = searchUntil(today, [...specs.map((s) => s.date), ...records.map((r) => r.start_date)]);
    let removed = false;
    for (const calendarId of used) {
      const found = calendars.find((c) => c.id === calendarId);
      if (!found) continue; // カレンダーがなくなっていれば、予定も残っていない
      if (!found.writable) throw new CalendarProblem(`${calendarLabel(found)}に書き込めません。別のカレンダーを選んでください`);
      await removeFuture(port, calendarId, mark, today, until);
      removed = true;
    }
    repo.clearEvents(id);
    if (sub && target) {
      const calendar = calendars.find((c) => c.id === target);
      if (!calendar) throw new CalendarProblem('選んだカレンダーが見つかりません。設定画面で選び直してください');
      for (const spec of specs) await create(env, sub, calendar, spec);
      const first = specs[0];
      message = first
        ? `「${sub.name}」を${calendarLabel(calendar)}に入れました：${formatDate(first.date)}（${repeatLabel(first)}${specs.length > 1 ? `ほか、全${specs.length}件` : ''}）`
        : null;
    } else if (removed) {
      message = `「${sub?.name ?? '削除した契約'}」の今日以降の予定を消しました`;
    }
  }
  // 反映中に内容が変わった場合は「未反映」のままにして、次の回でやり直す
  if (sub && JSON.stringify([repo.get(id), repo.settings()]) === before) {
    repo.setState(id, target ? 'synced' : 'off');
  }
  return message;
}

async function create(env: Env, sub: Subscription, calendar: CalendarInfo, spec: EventSpec) {
  const eventId = await env.port.createEvent(calendar.id, spec, marker(sub.id), env.repo.settings().notify_days);
  env.repo.addEvent({
    subscription_id: sub.id,
    kind: spec.kind,
    event_id: eventId,
    start_date: spec.date,
    calendar_id: calendar.id,
    calendar_label: calendarLabel(calendar),
    repeat_label: repeatLabel(spec),
  });
}

/** くり返しで表せない日付は、時間がたつと足りなくなるので追加する */
async function topUp(env: Env, sub: Subscription) {
  const calendarId = env.repo.settings().calendar_id;
  if (!calendarId) return;
  const today = env.today();
  const specs = planEvents(sub, today).filter((s) => s.kind === 'renewal' && !s.repeat);
  if (specs.length === 0) return;
  const calendar = (await loadCalendars(env.port)).find((c) => c.id === calendarId);
  if (!calendar) throw new CalendarProblem('選んだカレンダーが見つかりません。設定画面で選び直してください');
  const until = searchUntil(today, specs.map((s) => s.date));
  const existing = new Set(
    (await ownEvents(env.port, calendarId, marker(sub.id), today, until)).map((e) => `${e.date}|${e.title}`)
  );
  for (const spec of specs) {
    if (!existing.has(`${spec.date}|${spec.title}`)) await create(env, sub, calendar, spec);
  }
}

let queue: Promise<unknown> = Promise.resolve();

/**
 * 未反映の契約と、削除待ちの予定を反映する。同時に2回動かないように順番に実行する。
 * withTopUp は起動時に使う。
 */
export function flush(env: Env, withTopUp = false): Promise<void> {
  const run = async () => {
    const results: string[] = [];
    let failed = false;
    const attempt = async (id: string, name: string, action: () => Promise<string | null | void>) => {
      try {
        const message = await action();
        if (message) results.push(message);
      } catch (e) {
        failed = true;
        env.repo.setState(id, 'pending');
        results.push(`「${name}」を反映できませんでした：${describeError(e)}`);
      }
    };
    const subs = env.repo.list();
    const pending = new Set(subs.filter((s) => s.calendar_state === 'pending').map((s) => s.id));
    for (const id of env.repo.orphanEventIds()) pending.add(id);
    for (const id of pending) {
      await attempt(id, env.repo.get(id)?.name ?? '削除した契約', () => syncOne(env, id));
    }
    if (withTopUp) {
      for (const sub of subs) {
        if (sub.calendar_state === 'synced') await attempt(sub.id, sub.name, () => topUp(env, sub));
      }
    }
    if (results.length > 0) {
      env.repo.setLastResult({ ok: !failed, at: env.now().toISOString(), lines: results.slice(0, 20) });
    }
  };
  const result = queue.then(run);
  queue = result.catch(() => {});
  return result;
}

export type TestStep = { label: string; ok: boolean };

/** テスト予定を作成 → 読み戻し → 削除。iPhone のカレンダーへの書き込みまでを確かめる */
export async function testConnection(env: Env, calendarId: string): Promise<{ ok: boolean; lines: string[] }> {
  const lines: string[] = [];
  const today = env.today();
  const mark = `${marker('test')}-${env.now().getTime()}`;
  let ok = false;
  let step = 'カレンダーの確認';
  try {
    const calendar = (await loadCalendars(env.port)).find((c) => c.id === calendarId);
    if (!calendar) throw new CalendarProblem('選んだカレンダーが見つかりません。選び直してください');
    lines.push(`入れた先：${calendarLabel(calendar)}`, `入れた日：${formatDate(today)}`);
    step = '予定の作成';
    await env.port.createEvent(calendarId, { kind: 'trial', title: '接続テスト（すぐ消えます）', date: today, repeat: null }, mark, 0);
    lines.push('○ 予定を作成できました');
    step = '予定の読み戻し';
    const until = addDays(today, 2);
    if ((await ownEvents(env.port, calendarId, mark, today, until)).length === 0) {
      throw new CalendarProblem('作った予定が見つかりません');
    }
    lines.push('○ 作った予定を読み戻せました');
    step = '予定の削除';
    await removeFuture(env.port, calendarId, mark, today, until);
    lines.push('○ テスト予定を削除できました');
    ok = true;
  } catch (e) {
    lines.push(`× ${step}に失敗しました：${describeError(e)}`);
  }
  env.repo.setLastResult({ ok, at: env.now().toISOString(), lines: [`接続テスト：${ok ? '成功' : '失敗'}`, ...lines] });
  return { ok, lines };
}
