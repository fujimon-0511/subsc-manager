import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createRepo } from '../db/repo.ts';
import { memoryDb } from '../db/testDb.ts';
import { addDays, addMonths, lastDay, toISO } from '../domain/date.ts';
import { sample } from '../domain/sample.ts';
import { alarmOffsetMinutes, planEvents, type EventSpec } from './plan.ts';
import { looksLikeGoogle, type CalendarPort, type Permission } from './port.ts';
import { flush, testConnection, type Env } from './sync.ts';

type Stored = { id: string; calendarId: string; spec: EventSpec; notes: string; until?: string };

/** くり返しを展開できる模擬カレンダー */
function fake() {
  const state = {
    today: '2027-01-01',
    permission: 'full' as Permission,
    failCreate: false,
    events: [] as Stored[],
    calendars: ['google', 'other'],
  };
  let seq = 0;
  const dates = (e: Stored, to: string) => {
    const { repeat, date } = e.spec;
    const out: string[] = [];
    for (let i = 0; i < 500; i++) {
      let d = date;
      if (repeat?.frequency === 'weekly') d = addDays(date, 7 * repeat.interval * i);
      else if (repeat) {
        const step = (repeat.frequency === 'yearly' ? 12 : 1) * repeat.interval;
        d = addMonths(date, step * i, repeat.lastDay ? 31 : Number(date.slice(8)));
      }
      if (d > to || (e.until && d >= e.until)) break;
      out.push(d);
      if (!repeat) break;
    }
    return out;
  };
  const port: CalendarPort = {
    getPermission: async () => state.permission,
    requestPermission: async () => state.permission,
    listCalendars: async () =>
      state.calendars.map((id) => ({ id, title: id, account: 'Gmail', google: true, writable: true })),
    listEvents: async (calendarId, from, to) =>
      state.events
        .filter((e) => e.calendarId === calendarId)
        .flatMap((e) =>
          dates(e, to)
            .filter((d) => d >= from)
            .map((d) => ({
              id: e.id,
              title: e.spec.title,
              date: d,
              notes: e.notes,
              remove: async () => {
                if (e.spec.repeat && d > e.spec.date) e.until = d;
                else state.events = state.events.filter((x) => x !== e);
              },
            }))
        )
        .sort((a, b) => a.date.localeCompare(b.date)),
    createEvent: async (calendarId, spec, notes) => {
      if (state.failCreate) throw new Error('boom');
      const id = `e${seq++}`;
      state.events.push({ id, calendarId, spec, notes });
      return id;
    },
  };
  const repo = createRepo(memoryDb());
  const env: Env = { repo, port, today: () => state.today, now: () => new Date(2027, 0, 1) };
  const titles = () => state.events.map((e) => `${e.calendarId}/${e.spec.date}/${e.spec.title}`);
  return { state, repo, env, titles };
}

const sub = (o: Parameters<typeof sample>[0] = {}) => sample({ name: 'Netflix', amount_minor: 1490, ...o });
const TODAY = '2027-01-01';

test('design.md の表のとおりに作り方を変える', () => {
  const kinds = (o: Parameters<typeof sample>[0]) => {
    const list = planEvents(sub(o), TODAY);
    return [list.length, list[0].repeat?.frequency ?? 'single', list[0].repeat?.lastDay ?? false];
  };
  assert.deepEqual(kinds({ cycle_unit: 'week' }), [1, 'weekly', false]);
  assert.deepEqual(kinds({ base_date: '2027-01-28' }), [1, 'monthly', false]);
  assert.deepEqual(kinds({ cycle_unit: 'year', base_date: '2027-01-30' }), [1, 'yearly', false]);
  assert.deepEqual(kinds({ base_date: '2027-01-31' }), [1, 'monthly', true]);
  assert.deepEqual(kinds({ base_date: '2027-01-30' }), [12, 'single', false]);
  assert.deepEqual(kinds({ base_date: '2027-01-29' }), [12, 'single', false]);
  assert.deepEqual(kinds({ cycle_unit: 'year', base_date: '2028-02-29' }), [1, 'single', false]);
  // 12か月以内になくても次の1回は作る
  assert.equal(planEvents(sub({ cycle_count: 24, base_date: '2028-06-30' }), TODAY)[0].date, '2028-06-30');
});

test('予定の名前と通知時刻', () => {
  const [renewal, trial] = planEvents(sub({ trial_end: '2027-01-10' }), TODAY);
  assert.equal(renewal.title, 'Netflix 1,490円');
  assert.deepEqual([trial.title, trial.date, trial.repeat], ['Netflix 無料体験終了', '2027-01-10', null]);
  const alarm = new Date(new Date(2027, 0, 10).getTime() + alarmOffsetMinutes(3) * 60_000);
  assert.deepEqual([toISO(alarm), alarm.getHours()], ['2027-01-07', 9]);
  assert.equal(lastDay(2028, 2), 29);
});

test('作成・編集・解約・削除。過去の予定と、印のない予定は残す', async () => {
  const { state, repo, env, titles } = fake();
  state.events.push({ id: 'mine', calendarId: 'google', notes: '自分の予定', spec: { kind: 'trial', title: '自分の予定', date: '2027-01-15', repeat: null } });
  repo.saveSettings({ calendar_id: 'google' });
  repo.save(sub());
  await flush(env);
  assert.deepEqual(titles(), ['google/2027-01-15/自分の予定', 'google/2027-01-15/Netflix 1,490円']);
  assert.equal(repo.get('a')!.calendar_state, 'synced');
  assert.match(repo.lastResult()!.lines[0], /「google」（アカウント：Gmail）.*2027年1月15日/);

  // 1か月後に金額を変更：古い回は残り、二重にならない
  state.today = '2027-02-01';
  repo.save(sub({ amount_minor: 1590, base_date: '2027-02-15' }));
  await flush(env);
  const list = await env.port.listEvents('google', '2027-01-01', '2027-03-31');
  assert.deepEqual(list.map((e) => `${e.date} ${e.title}`), [
    '2027-01-15 自分の予定',
    '2027-01-15 Netflix 1,490円',
    '2027-02-15 Netflix 1,590円',
    '2027-03-15 Netflix 1,590円',
  ]);

  repo.save(sub({ status: 'cancelled', base_date: '2027-02-15' }));
  await flush(env);
  assert.equal((await env.port.listEvents('google', '2027-02-01', '2027-12-31')).length, 0);
  repo.remove('a');
  await flush(env);
  assert.equal(repo.orphanEventIds().length, 0);
  assert.ok(titles().includes('google/2027-01-15/自分の予定'));
});

test('連携先と通知日の変更、連携の停止', async () => {
  const { state, repo, env, titles } = fake();
  repo.save(sub());
  assert.equal(repo.get('a')!.calendar_state, 'off');
  repo.saveSettings({ calendar_id: 'google' });
  await flush(env);
  repo.saveSettings({ calendar_id: 'other' });
  await flush(env);
  assert.deepEqual(titles(), ['other/2027-01-15/Netflix 1,490円']);
  repo.saveSettings({ notify_days: 7 });
  await flush(env);
  assert.equal(state.events.length, 1);
  repo.saveSettings({ calendar_id: null });
  await flush(env);
  assert.equal(state.events.length, 0);
  assert.equal(repo.get('a')!.calendar_state, 'off');
});

test('失敗しても契約は残り、再試行で予定は1つだけできる', async () => {
  const { state, repo, env } = fake();
  repo.saveSettings({ calendar_id: 'google' });
  state.failCreate = true;
  repo.save(sub());
  await flush(env);
  assert.equal(repo.get('a')!.calendar_state, 'pending');
  assert.equal(repo.lastResult()!.ok, false);
  state.failCreate = false;
  await Promise.all([flush(env), flush(env)]);
  assert.equal(state.events.length, 1);
  assert.equal(repo.get('a')!.calendar_state, 'synced');
});

test('削除の失敗は記録に残し、あとでやり直す', async () => {
  const { state, repo, env } = fake();
  repo.saveSettings({ calendar_id: 'google' });
  repo.save(sub());
  await flush(env);
  state.permission = 'writeOnly';
  repo.remove('a');
  await flush(env);
  assert.equal(repo.orphanEventIds().length, 1);
  state.permission = 'full';
  await flush(env);
  assert.deepEqual([state.events.length, repo.orphanEventIds().length], [0, 0]);
});

test('個別の予定は、起動時に不足分だけ足す', async () => {
  const { state, repo, env } = fake();
  repo.saveSettings({ calendar_id: 'google' });
  repo.save(sub({ base_date: '2027-01-30' }));
  await flush(env);
  assert.equal(state.events.length, 12);
  state.today = '2027-03-01';
  await flush(env, true);
  assert.equal(state.events.length, 14);
  await flush(env, true);
  assert.equal(state.events.length, 14);
});

test('接続テストは作って読んで消す', async () => {
  const { state, env } = fake();
  const ok = await testConnection(env, 'google');
  assert.equal(ok.ok, true);
  assert.equal(state.events.length, 0);
  assert.match(ok.lines.join('\n'), /「google」.*\n入れた日：2027年1月1日/);
  state.failCreate = true;
  assert.match((await testConnection(env, 'google')).lines.at(-1)!, /予定の作成に失敗/);
});

test('Google らしいカレンダーの見分け', () => {
  assert.equal(looksLikeGoogle('caldav', 'Gmail', '予定'), true);
  assert.equal(looksLikeGoogle('caldav', 'iCloud', 'a@gmail.com'), false);
  assert.equal(looksLikeGoogle('local', 'Default', '予定'), false);
});
