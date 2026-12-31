import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  addDays,
  alarmOffsetMinutes,
  findOwnEvents,
  lastDayOfMonth,
  makeMarker,
} from './trialPlan.ts';

const ymd = (d: Date) => [d.getFullYear(), d.getMonth() + 1, d.getDate()];

test('月の最終日（短い月・うるう年）', () => {
  assert.deepEqual(ymd(lastDayOfMonth(new Date(2027, 1, 1))), [2027, 2, 28]);
  assert.deepEqual(ymd(lastDayOfMonth(new Date(2028, 1, 1))), [2028, 2, 29]);
  assert.deepEqual(ymd(lastDayOfMonth(new Date(2027, 3, 30))), [2027, 4, 30]);
  assert.deepEqual(ymd(lastDayOfMonth(new Date(2026, 11, 31))), [2026, 12, 31]);
});

test('日付の足し算は年をまたぐ', () => {
  assert.deepEqual(ymd(addDays(new Date(2026, 11, 31), 4)), [2027, 1, 4]);
});

test('通知は3日前の午前9時', () => {
  const start = new Date(2027, 0, 10);
  const alarm = new Date(start.getTime() + alarmOffsetMinutes(3) * 60_000);
  assert.deepEqual([...ymd(alarm), alarm.getHours()], [2027, 1, 7, 9]);
});

test('アプリが作った予定だけを対象にする', () => {
  const marker = makeMarker('once', new Date(0));
  const mine = { id: 'a', notes: marker };
  const other = { id: 'b', notes: '自分で作った予定' };
  assert.deepEqual(findOwnEvents([mine, other], 'a', marker), { found: [mine], by: 'id' });
  // IDが変わっても印で見つける
  assert.deepEqual(findOwnEvents([mine, other], 'x', marker), { found: [mine], by: 'marker' });
  // IDが同じでも印がなければ触らない
  assert.equal(findOwnEvents([other], 'b', marker).by, 'none');
  assert.equal(findOwnEvents([{ id: 'c', notes: null }], 'c', '').by, 'none');
});
