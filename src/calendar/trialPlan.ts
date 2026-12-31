// お試し版の計算部分（iPhone の機能を使わないので PC でテストできる）

export const NOTIFY_DAYS = 3;
export const MARKER_PREFIX = 'subsc-manager:';
export const RECURRENCE_LAST_DAY = [-1];

export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

export function lastDayOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0);
}

/** 終日予定の開始（0時）から数えた通知時刻（分）。days 日前の午前9時。 */
export function alarmOffsetMinutes(days: number): number {
  return -days * 24 * 60 + 9 * 60;
}

export function makeMarker(kind: string, now: Date): string {
  return `${MARKER_PREFIX}trial-${kind}-${now.getTime()}`;
}

type EventLike = { id: string; notes?: string | null };

/**
 * アプリが作った予定だけを返す。印が一致しないものは、IDが同じでも返さない。
 * 保存したIDで見つからなければ、印だけで探す。
 */
export function findOwnEvents<T extends EventLike>(
  events: T[],
  savedId: string,
  marker: string
): { found: T[]; by: 'id' | 'marker' | 'none' } {
  if (!marker.startsWith(MARKER_PREFIX)) return { found: [], by: 'none' };
  const marked = events.filter((e) => (e.notes ?? '').trim() === marker);
  const byId = marked.filter((e) => e.id === savedId);
  if (byId.length > 0) return { found: byId, by: 'id' };
  return marked.length > 0 ? { found: marked, by: 'marker' } : { found: [], by: 'none' };
}
