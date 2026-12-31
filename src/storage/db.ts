import type { Subscription } from '../domain/types.ts';

const DB = 'subsc-manager';
const VERSION = 1;
export type AppSettings = { usd_rate_x100: number | null; rate_mode: 'auto' | 'manual'; rate_date: string | null; rate_checked_on: string | null; last_backup: string | null; calendar_opened: Record<string, string> };
export const defaultSettings: AppSettings = { usd_rate_x100: null, rate_mode: 'auto', rate_date: null, rate_checked_on: null, last_backup: null, calendar_opened: {} };

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('subscriptions')) db.createObjectStore('subscriptions', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('保存データを開けませんでした'));
  });
}
function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error ?? new Error('保存を完了できませんでした')); });
}
export async function loadAll(): Promise<{ subscriptions: Subscription[]; settings: AppSettings }> {
  const db = await openDb();
  try {
    const tx = db.transaction(['subscriptions', 'settings'], 'readonly');
    const completion = done(tx);
    const a = tx.objectStore('subscriptions').getAll();
    const b = tx.objectStore('settings').get('app');
    const [subscriptions, row] = await Promise.all([new Promise<Subscription[]>((res, rej) => { a.onsuccess = () => res(a.result); a.onerror = () => rej(a.error); }), new Promise<{key:string;value:AppSettings}|undefined>((res, rej) => { b.onsuccess = () => res(b.result); b.onerror = () => rej(b.error); })]);
    await completion;
    const stored: Partial<AppSettings> = row?.value ?? {};
    return { subscriptions: subscriptions.map((item) => ({ ...item, calendar_saved: item.calendar_saved ?? null })), settings: { ...defaultSettings, ...stored, rate_mode: stored.rate_mode === 'manual' ? 'manual' : 'auto', rate_date: stored.rate_date ?? null, rate_checked_on: stored.rate_checked_on ?? null } };
  } finally { db.close(); }
}
export async function replaceAll(subscriptions: Subscription[], settings: AppSettings): Promise<void> {
  const db = await openDb();
  try { const tx = db.transaction(['subscriptions', 'settings'], 'readwrite'); const s = tx.objectStore('subscriptions'); s.clear(); subscriptions.forEach((item) => s.put(item)); tx.objectStore('settings').put({ key: 'app', value: settings }); await done(tx); } finally { db.close(); }
}
