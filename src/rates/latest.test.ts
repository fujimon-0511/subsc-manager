import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchLatestRate, RATE_URL, shouldCheckRate, type FetchLike } from './latest.ts';

const reply = (body: unknown): Response => new Response(JSON.stringify(body), { status: 200 });
const good = { amount: 1, base: 'USD', date: '2026-12-30', rates: { JPY: 162.53 } };
const fakeFetch = (response: Response): FetchLike => async () => response;

test('accepts the expected rate and sends only the configured GET', async () => {
  let called = false;
  const result = await fetchLatestRate(async (input, init) => {
    called = true;
    assert.equal(input, RATE_URL);
    assert.equal(init?.method, 'GET');
    assert.equal(init?.credentials, 'omit');
    assert.equal(init?.referrerPolicy, 'no-referrer');
    assert.equal(init?.cache, 'no-store');
    assert.ok(init?.signal instanceof AbortSignal);
    return reply(good);
  });
  assert.equal(called, true);
  assert.deepEqual(result, { rate: 162.53, date: '2026-12-30' });
});

test('rejects rates outside the permitted range', async () => {
  await assert.rejects(fetchLatestRate(fakeFetch(reply({ ...good, rates: { JPY: 49.99 } }))));
  await assert.rejects(fetchLatestRate(fakeFetch(reply({ ...good, rates: { JPY: 500.01 } }))));
});

test('rejects a different base currency', async () => {
  await assert.rejects(fetchLatestRate(fakeFetch(reply({ ...good, base: 'EUR' }))));
});

test('rejects malformed JSON', async () => {
  await assert.rejects(fetchLatestRate(fakeFetch(new Response('{broken', { status: 200 }))));
});

test('aborts after eight seconds', async () => {
  const originalSetTimeout = globalThis.setTimeout;
  const originalClearTimeout = globalThis.clearTimeout;
  globalThis.setTimeout = ((callback: TimerHandler, delay?: number) => {
    assert.equal(typeof callback, 'function');
    assert.equal(delay, 8_000);
    (callback as () => void)();
    return 1 as unknown as ReturnType<typeof setTimeout>;
  }) as unknown as typeof setTimeout;
  globalThis.clearTimeout = (() => {}) as typeof clearTimeout;
  try {
    await assert.rejects(fetchLatestRate(async (_input, init) => {
      assert.equal(init?.signal?.aborted, true);
      throw init?.signal?.reason;
    }));
  } finally {
    globalThis.setTimeout = originalSetTimeout;
    globalThis.clearTimeout = originalClearTimeout;
  }
});

test('does not check again when already checked today or in manual mode', () => {
  assert.equal(shouldCheckRate('auto', '2026-12-31', '2026-12-31'), false);
  assert.equal(shouldCheckRate('manual', null, '2026-12-31'), false);
  assert.equal(shouldCheckRate('auto', null, '2026-12-31'), true);
});
