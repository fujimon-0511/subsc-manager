import { DEFAULT_SETTINGS } from './schema.ts';
import type { Backup } from '../domain/backup.ts';
import type { CalendarState, Settings, Subscription } from '../domain/types.ts';

/** expo-sqlite とテスト用の node:sqlite で共通に使う最小限の形 */
export type SqlDb = {
  execSync(sql: string): void;
  runSync(sql: string, params: (string | number | null)[]): unknown;
  getAllSync<T>(sql: string, params: (string | number | null)[]): T[];
};

export type EventRecord = {
  subscription_id: string;
  kind: 'renewal' | 'trial';
  event_id: string;
  start_date: string;
  calendar_id: string;
  calendar_label: string;
  repeat_label: string;
};

export type LastResult = { ok: boolean; at: string; lines: string[] };

const COLUMNS = [
  'id', 'name', 'amount_minor', 'currency', 'cycle_unit', 'cycle_count', 'base_date', 'anchor_day',
  'category', 'payment_method', 'trial_end', 'satisfaction', 'usage', 'cancel_url', 'memo', 'status',
  'calendar_state',
] as const;

export function createRepo(db: SqlDb) {
  const transaction = (action: () => void) => {
    db.execSync('BEGIN');
    try {
      action();
      db.execSync('COMMIT');
    } catch (e) {
      db.execSync('ROLLBACK');
      throw e;
    }
  };

  const insert = (s: Subscription) =>
    db.runSync(
      `INSERT OR REPLACE INTO subscriptions (${COLUMNS.join(',')}) VALUES (${COLUMNS.map(() => '?').join(',')})`,
      COLUMNS.map((c) => s[c])
    );

  const getValue = <T>(key: string): T | null => {
    const [row] = db.getAllSync<{ value: string }>('SELECT value FROM settings WHERE key = ?', [key]);
    return row ? (JSON.parse(row.value) as T) : null;
  };
  const setValue = (key: string, value: unknown) =>
    db.runSync('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [key, JSON.stringify(value)]);

  const list = () => db.getAllSync<Subscription>('SELECT * FROM subscriptions', []);
  const get = (id: string) =>
    db.getAllSync<Subscription>('SELECT * FROM subscriptions WHERE id = ?', [id])[0] ?? null;
  const settings = (): Settings => ({ ...DEFAULT_SETTINGS, ...getValue<Partial<Settings>>('settings') });
  const hasEvents = (id: string) =>
    db.getAllSync('SELECT 1 FROM calendar_events WHERE subscription_id = ? LIMIT 1', [id]).length > 0;
  /** カレンダーに反映し直す必要がある印を付ける */
  const stateAfterChange = (id: string): CalendarState =>
    settings().calendar_id || hasEvents(id) ? 'pending' : 'off';
  const markAll = () => {
    for (const s of list()) {
      db.runSync('UPDATE subscriptions SET calendar_state = ? WHERE id = ?', [stateAfterChange(s.id), s.id]);
    }
  };

  return {
    list,
    get,
    settings,
    save(s: Omit<Subscription, 'calendar_state'>) {
      insert({ ...s, calendar_state: stateAfterChange(s.id) });
    },
    /** 予定の記録は、予定を消し終わるまで残す */
    remove(id: string) {
      transaction(() => {
        db.runSync('UPDATE calendar_events SET pending_delete = 1 WHERE subscription_id = ?', [id]);
        db.runSync('DELETE FROM subscriptions WHERE id = ?', [id]);
      });
    },
    setState(id: string, state: CalendarState) {
      db.runSync('UPDATE subscriptions SET calendar_state = ? WHERE id = ?', [state, id]);
    },
    saveSettings(patch: Partial<Settings>) {
      const before = settings();
      const after = { ...before, ...patch };
      transaction(() => {
        setValue('settings', after);
        if (after.calendar_id !== before.calendar_id || after.notify_days !== before.notify_days) markAll();
      });
    },
    events(id: string) {
      return db.getAllSync<EventRecord>('SELECT * FROM calendar_events WHERE subscription_id = ?', [id]);
    },
    /** 今ある契約の、予定の一覧（画面に表示する） */
    activeEvents() {
      return db.getAllSync<EventRecord & { name: string }>(
        `SELECT e.*, s.name FROM calendar_events e JOIN subscriptions s ON s.id = e.subscription_id
         WHERE e.pending_delete = 0 ORDER BY e.start_date, s.name`,
        []
      );
    },
    orphanEventIds() {
      return db
        .getAllSync<{ id: string }>(
          `SELECT DISTINCT subscription_id AS id FROM calendar_events
           WHERE subscription_id NOT IN (SELECT id FROM subscriptions)`,
          []
        )
        .map((r) => r.id);
    },
    addEvent(r: EventRecord) {
      db.runSync(
        `INSERT INTO calendar_events (subscription_id, kind, event_id, start_date, calendar_id, calendar_label, repeat_label)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [r.subscription_id, r.kind, r.event_id, r.start_date, r.calendar_id, r.calendar_label, r.repeat_label]
      );
    },
    clearEvents(id: string) {
      db.runSync('DELETE FROM calendar_events WHERE subscription_id = ?', [id]);
    },
    lastResult: () => getValue<LastResult>('last_result'),
    setLastResult: (value: LastResult) => void setValue('last_result', value),
    /** バックアップの内容で、契約と設定を一括で置き換える。途中で失敗したら何も変わらない */
    replaceAll(data: Backup) {
      transaction(() => {
        db.runSync('UPDATE calendar_events SET pending_delete = 1', []);
        db.runSync('DELETE FROM subscriptions', []);
        for (const s of data.subscriptions) insert({ ...s, calendar_state: 'off' });
        setValue('settings', { ...data.settings, calendar_id: null });
      });
    },
  };
}

export type Repo = ReturnType<typeof createRepo>;
