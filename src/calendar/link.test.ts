import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calendarEventKey, calendarStatus, recurrenceMatchesDomain, recurrenceRule, renewalUrl, trialUrl } from './link.ts';
import { sample } from '../domain/sample.ts';

test('Google Calendar の繰り返しが domain の更新日と5年間一致する', () => {
  const cases = [
    sample({ cycle_unit: 'week', cycle_count: 2, base_date: '2027-01-01' }),
    sample({ base_date: '2027-01-31', anchor_day: 31 }),
    sample({ base_date: '2027-01-30', anchor_day: 30 }),
    sample({ base_date: '2027-01-29', anchor_day: 29 }),
    sample({ base_date: '2027-01-15', anchor_day: 15, cycle_count: 3 }),
    sample({ cycle_unit: 'year', base_date: '2028-02-29', anchor_day: 29 }),
    sample({ cycle_unit: 'year', base_date: '2027-04-30', anchor_day: 30 }),
  ];
  for (const item of cases) assert.equal(recurrenceMatchesDomain(item, 8), true, recurrenceRule(item));
  assert.match(recurrenceRule(cases[1]), /BYMONTHDAY=-1/);
  assert.match(recurrenceRule(cases[2]), /BYMONTHDAY=28,29,30;BYSETPOS=-1/);
  assert.match(recurrenceRule(cases[5]), /BYMONTH=2;BYMONTHDAY=-1/);
});

test('登録リンクは単発体験と繰り返し更新を作り、金額を題名に含める', () => {
  const item = sample({ name: 'Netflix', amount_minor: 1490, base_date: '2027-01-31', trial_end: '2027-01-25' });
  const renew = new URL(renewalUrl(item));
  assert.equal(renew.origin, 'https://calendar.google.com');
  assert.equal(renew.searchParams.get('text'), 'Netflix 1,490円');
  assert.match(renew.searchParams.get('recur') ?? '', /RRULE:FREQ=MONTHLY;BYMONTHDAY=-1/);
  const trial = new URL(trialUrl(item)!);
  assert.equal(trial.searchParams.get('text'), 'Netflix 無料体験終了');
  assert.equal(trial.searchParams.has('recur'), false);
});


test('calendar key equality, changes and three state classification', () => {
  const item = sample();
  const saved = { ...item, calendar_saved: { on: '2027-01-01', key: calendarEventKey(item) } };
  assert.equal(calendarStatus(item), 'unsaved');
  assert.equal(calendarStatus(saved), 'saved');
  assert.equal(calendarStatus({ ...saved, amount_minor: item.amount_minor + 1 }), 'stale');
  assert.equal(calendarEventKey(item), calendarEventKey({ ...item }));
  assert.notEqual(calendarEventKey(item), calendarEventKey({ ...item, anchor_day: 16 }));
});
