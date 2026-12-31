import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

import { sample } from '../domain/sample.ts';
import { createRepo, type SqlDb } from './repo.ts';
import { migrate } from './schema.ts';
import { memoryDb } from './testDb.ts';

test('登録・編集・削除・設定が、開き直しても残る', () => {
  const dir = mkdtempSync(join(tmpdir(), 'subsc-'));
  const path = join(dir, 'test.db');
  const open = () => {
    const raw = new DatabaseSync(path);
    const db: SqlDb = {
      execSync: (sql) => raw.exec(sql),
      runSync: (sql, p) => raw.prepare(sql).run(...p),
      getAllSync: <T>(sql: string, p: (string | number | null)[]) =>
        raw.prepare(sql).all(...p).map((r) => ({ ...r })) as T[],
    };
    migrate(db);
    return { raw, repo: createRepo(db) };
  };
  let { raw, repo } = open();
  repo.save(sample());
  repo.save(sample({ id: 'b' }));
  repo.save(sample({ name: '変更後' }));
  repo.remove('b');
  repo.saveSettings({ usd_rate_x100: 15025, notify_days: 7 });
  raw.close();
  ({ raw, repo } = open());
  assert.deepEqual(repo.list(), [sample({ name: '変更後' })]);
  assert.deepEqual(repo.settings(), { usd_rate_x100: 15025, calendar_id: null, notify_days: 7 });
  raw.close();
  rmSync(dir, { recursive: true });
});

test('読み込みの置き換えが途中で失敗したら、何も変わらない', () => {
  const repo = createRepo(memoryDb());
  repo.save(sample());
  const bad = { ...sample({ id: 'b' }), name: null as unknown as string };
  assert.throws(() => repo.replaceAll({ settings: { usd_rate_x100: 1, notify_days: 1 }, subscriptions: [bad] }));
  assert.deepEqual(repo.list(), [sample()]);
  assert.equal(repo.settings().usd_rate_x100, null);
});
