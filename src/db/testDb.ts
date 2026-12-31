// テスト用：PC のメモリ上の SQLite
import { DatabaseSync } from 'node:sqlite';

import type { SqlDb } from './repo.ts';
import { migrate } from './schema.ts';

export function memoryDb(): SqlDb {
  const raw = new DatabaseSync(':memory:');
  const db: SqlDb = {
    execSync: (sql) => raw.exec(sql),
    runSync: (sql, p) => raw.prepare(sql).run(...p),
    getAllSync: <T>(sql: string, p: (string | number | null)[]) =>
      raw.prepare(sql).all(...p).map((r) => ({ ...r })) as T[],
  };
  migrate(db);
  return db;
}
