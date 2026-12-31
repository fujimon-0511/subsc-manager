import type { Settings } from '../domain/types.ts';
import type { SqlDb } from './repo.ts';

export const DEFAULT_SETTINGS: Settings = { usd_rate_x100: null, calendar_id: null, notify_days: 3 };

// データベースの形を変えるときは、末尾に追加する（すでにある項目は書き換えない）
const MIGRATIONS = [
  `CREATE TABLE subscriptions (
     id TEXT PRIMARY KEY, name TEXT NOT NULL, amount_minor INTEGER NOT NULL, currency TEXT NOT NULL,
     cycle_unit TEXT NOT NULL, cycle_count INTEGER NOT NULL, base_date TEXT NOT NULL, anchor_day INTEGER NOT NULL,
     category TEXT NOT NULL, payment_method TEXT, trial_end TEXT, satisfaction INTEGER, usage TEXT,
     cancel_url TEXT, memo TEXT, status TEXT NOT NULL, calendar_state TEXT NOT NULL
   );
   CREATE TABLE calendar_events (
     subscription_id TEXT NOT NULL, kind TEXT NOT NULL, event_id TEXT NOT NULL, start_date TEXT NOT NULL,
     calendar_id TEXT NOT NULL, calendar_label TEXT NOT NULL, repeat_label TEXT NOT NULL,
     pending_delete INTEGER NOT NULL DEFAULT 0
   );
   CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);`,
];

export function migrate(db: SqlDb) {
  const [{ user_version }] = db.getAllSync<{ user_version: number }>('PRAGMA user_version', []);
  if (user_version > MIGRATIONS.length) {
    throw new Error('このデータは新しい版のアプリで作られています。新しい版を入れてください');
  }
  for (let v = user_version; v < MIGRATIONS.length; v++) {
    db.execSync(`BEGIN; ${MIGRATIONS[v]} PRAGMA user_version = ${v + 1}; COMMIT;`);
  }
}
