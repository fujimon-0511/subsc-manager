import assert from 'node:assert/strict';
import { test } from 'node:test';

import { makeBackup, parseBackup } from './backup.ts';
import { anchorChoices, daysBetween, isInTrial, isSoon, nextRenewal, renewalsWithin } from './date.ts';
import { emptyForm, toForm, validateForm } from './form.ts';
import { totals } from './money.ts';
import { sample } from './sample.ts';
import { byCategory, review } from './stats.ts';

const TODAY = '2027-01-01';
const t = (subs: Parameters<typeof totals>[0], rate: number | null = 15025, today = TODAY) =>
  totals(subs, rate, today);

test('金額の計算例（design.md §4）', () => {
  const cases = [
    [sample({ amount_minor: 1000 }), 1000, 12000],
    [sample({ amount_minor: 5900, cycle_unit: 'year' }), 492, 5900],
    [sample({ amount_minor: 300, cycle_unit: 'week' }), 1300, 15600],
    [sample({ amount_minor: 2980, cycle_count: 3 }), 993, 11920],
    [sample({ amount_minor: 999, currency: 'USD' }), 1501, 18012],
  ] as const;
  for (const [s, monthly, yearly] of cases) {
    const r = t([s]);
    assert.deepEqual([r.monthly, r.yearly], [monthly, yearly]);
  }
});

test('丸めは最後に1回だけ', () => {
  const s = sample({ amount_minor: 5900, cycle_unit: 'year' });
  assert.equal(t([s, { ...s, id: 'b' }]).monthly, 983);
});

test('無料体験は終了日まで含めず、翌日から含める。解約済みは除く', () => {
  const trial = sample({ trial_end: '2027-01-10', base_date: '2027-01-10' });
  const cancelled = sample({ id: 'c', status: 'cancelled' });
  const before = t([trial, cancelled], null, '2027-01-10');
  assert.deepEqual([before.yearly, before.trialYearly, before.trialCount], [0, 12000, 1]);
  assert.equal(t([trial, cancelled], null, '2027-01-11').yearly, 12000);
  assert.equal(isInTrial(trial, '2027-01-10'), true);
  assert.equal(daysBetween('2027-01-08', '2027-01-10'), 2);
});

test('レート未設定のドルは除いて件数を出す', () => {
  const r = t([sample({ currency: 'USD', amount_minor: 999 })], null);
  assert.deepEqual([r.yearly, r.excluded], [0, 1]);
});

test('更新日の計算例（design.md §4）', () => {
  const seq = (o: Parameters<typeof sample>[0], from: string, n: number) =>
    renewalsWithin(sample(o), from, '2040-01-01').slice(0, n);
  assert.deepEqual(seq({ base_date: '2027-01-31', anchor_day: 31 }, TODAY, 4), [
    '2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30',
  ]);
  assert.deepEqual(seq({ base_date: '2028-01-31', anchor_day: 31 }, TODAY, 3), [
    '2028-01-31', '2028-02-29', '2028-03-31',
  ]);
  assert.deepEqual(seq({ base_date: '2027-01-30', anchor_day: 30 }, TODAY, 3), [
    '2027-01-30', '2027-02-28', '2027-03-30',
  ]);
  assert.deepEqual(seq({ base_date: '2026-11-30', anchor_day: 30, cycle_count: 3 }, '2026-11-01', 3), [
    '2026-11-30', '2027-02-28', '2027-05-30',
  ]);
  const leap = seq({ base_date: '2028-02-29', anchor_day: 29, cycle_unit: 'year' }, TODAY, 5);
  assert.deepEqual([leap[0], leap[1], leap[4]], ['2028-02-29', '2029-02-28', '2032-02-29']);
  assert.deepEqual(seq({ base_date: '2026-12-28', cycle_unit: 'week' }, '2026-12-28', 2), [
    '2026-12-28', '2027-01-04',
  ]);
});

test('更新日当日は今日、翌日に次の回', () => {
  const s = sample({ base_date: '2027-01-05' });
  assert.equal(nextRenewal(s, '2027-01-05'), '2027-01-05');
  assert.equal(nextRenewal(s, '2027-01-06'), '2027-02-05');
});

test('もうすぐ更新は7日後まで', () => {
  assert.equal(isSoon('2027-01-08', TODAY), true);
  assert.equal(isSoon('2027-01-09', TODAY), false);
});

test('支払日の確認欄の選択肢', () => {
  assert.deepEqual(anchorChoices('2027-04-30', 'month'), [30, 31]);
  assert.deepEqual(anchorChoices('2027-02-28', 'month'), [28, 29, 30, 31]);
  assert.deepEqual(anchorChoices('2027-02-28', 'year'), [28, 29]);
  assert.deepEqual(anchorChoices('2028-02-29', 'month'), [29, 30, 31]);
  assert.deepEqual(anchorChoices('2027-03-31', 'month'), []);
  assert.deepEqual(anchorChoices('2027-04-29', 'month'), []);
  assert.deepEqual(anchorChoices('2027-04-30', 'year'), []);
  assert.deepEqual(anchorChoices('2027-02-28', 'week'), []);
});

test('カテゴリ別の集計（体験中と解約済みは除く）', () => {
  const rows = byCategory(
    [
      sample({ amount_minor: 1000, category: '音楽' }),
      sample({ id: 'b', amount_minor: 3000, category: '動画' }),
      sample({ id: 'c', category: '生活', trial_end: '2027-02-01' }),
      sample({ id: 'd', category: 'ゲーム', status: 'cancelled' }),
    ],
    null,
    TODAY
  );
  assert.deepEqual(rows, [
    { category: '動画', monthly: 3000, percent: 75 },
    { category: '音楽', monthly: 1000, percent: 25 },
  ]);
});

test('解約候補と節約額', () => {
  const r = review(
    [
      sample({ id: 'a', satisfaction: 2 }),
      sample({ id: 'b', satisfaction: 3, usage: '月に数回' }),
      sample({ id: 'c' }),
      sample({ id: 'd', usage: 'ほとんど使わない' }),
      sample({ id: 'e', satisfaction: 1, trial_end: '2027-02-01' }),
      sample({ id: 'f', satisfaction: 1, status: 'cancelled' }),
      sample({ id: 'g', satisfaction: 1, currency: 'USD' }),
    ],
    null,
    TODAY
  );
  assert.deepEqual(r.items.map((i) => i.sub.id), ['a', 'd', 'e', 'g']);
  assert.equal(r.savings, 24000);
});

test('入力の検査', () => {
  const bad = validateForm(emptyForm(), TODAY);
  assert.ok(!bad.ok && bad.errors.name && bad.errors.amount && bad.errors.next_date && bad.errors.category);
  const ok = { ...emptyForm(), name: 'Netflix', amount: '1,490', next_date: '2027-01-31', category: '動画' };
  const r = validateForm(ok, TODAY);
  assert.ok(r.ok && r.value.amount_minor === 1490 && r.value.anchor_day === 31);
  for (const patch of [
    { amount: '0' }, { amount: '1.5' }, { next_date: '2026-12-31' }, { trial_end: '2027-02-01' },
    { cancel_url: 'ftp://x' }, { memo: 'a'.repeat(501) }, { name: 'a'.repeat(51) },
    { period: 'months' as const, months: '25' },
  ]) {
    assert.equal(validateForm({ ...ok, ...patch }, TODAY).ok, false, JSON.stringify(patch));
  }
  const usd = validateForm({ ...ok, currency: 'USD', amount: '9.99' }, TODAY);
  assert.ok(usd.ok && usd.value.amount_minor === 999);
});

test('編集画面は本来の支払日を引き継ぐ', () => {
  const s = sample({ base_date: '2027-01-31' });
  const form = toForm(s, '2027-02-01');
  assert.equal(form.next_date, '2027-02-28');
  const r = validateForm(form, '2027-02-01');
  assert.ok(r.ok && r.value.anchor_day === 31);
});

test('バックアップは往復でき、壊れていれば全体を拒否する', () => {
  const subs = [sample(), sample({ id: 'b', currency: 'USD', memo: 'm' })];
  const text = makeBackup(subs, { usd_rate_x100: 15025, notify_days: 5 }, new Date(2027, 0, 31, 9));
  const r = parseBackup(text);
  assert.ok(r.ok);
  assert.deepEqual(r.data.subscriptions, subs);
  assert.deepEqual(r.data.settings, { usd_rate_x100: 15025, notify_days: 5 });
  const json = JSON.parse(text);
  const [first, second] = json.subscriptions;
  const broken = [
    'abc',
    '{}',
    JSON.stringify({ ...json, version: 2 }),
    JSON.stringify({ ...json, subscriptions: [first, { ...second, amount_minor: -1 }] }),
    JSON.stringify({ ...json, subscriptions: [first, first] }),
    JSON.stringify({ ...json, settings: { notify_days: 99 } }),
    JSON.stringify({ ...json, subscriptions: [{ ...first, base_date: '2027-02-30' }] }),
  ];
  for (const b of broken) assert.equal(parseBackup(b).ok, false, b.slice(0, 60));
});

test('古いバックアップは cancelled_on なしでも読み込める', () => {
  const old = JSON.parse(makeBackup([sample({ status: 'cancelled' })], { usd_rate_x100: null, notify_days: 3 }, new Date(2027, 0, 1)));
  delete old.subscriptions[0].cancelled_on;
  const parsed = parseBackup(JSON.stringify(old));
  assert.ok(parsed.ok);
  assert.equal(parsed.data.subscriptions[0].cancelled_on, null);
});

test('解約日はバックアップに保持し、契約中は null に正規化する', () => {
  const subs = [
    sample({ status: 'cancelled', cancelled_on: '2027-01-20' }),
    sample({ id: 'b', cancelled_on: '2027-01-20' }),
  ];
  const parsed = parseBackup(makeBackup(subs, { usd_rate_x100: null, notify_days: 3 }, new Date(2027, 0, 1)));
  assert.ok(parsed.ok);
  assert.deepEqual(parsed.data.subscriptions.map((s) => s.cancelled_on), ['2027-01-20', null]);
  const broken = JSON.parse(makeBackup(subs, { usd_rate_x100: null, notify_days: 3 }, new Date(2027, 0, 1)));
  broken.subscriptions[0].cancelled_on = '2027-02-30';
  assert.equal(parseBackup(JSON.stringify(broken)).ok, false);
});


test('古いバックアップは calendar_saved を null として読み込む', () => {
  const settings = { usd_rate_x100: null, notify_days: 3 };
  const old = { ...sample() } as Record<string, unknown>;
  delete old.calendar_saved;
  const parsed = parseBackup(JSON.stringify({ app: 'subsc-manager', version: 1, settings, subscriptions: [old] }));
  assert.equal(parsed.ok, true);
  if (parsed.ok) assert.equal(parsed.data.subscriptions[0].calendar_saved, null);
});
