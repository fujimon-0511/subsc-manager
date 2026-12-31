export const RATE_URL = 'https://api.frankfurter.dev/v1/latest?base=USD&symbols=JPY';

export type LatestRate = { rate: number; date: string };
export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export async function fetchLatestRate(fetchImpl: FetchLike = fetch): Promise<LatestRate> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8_000);
  try {
    const response = await fetchImpl(RATE_URL, {
      method: 'GET',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok) throw new Error('Rate request failed');
    const data: unknown = await response.json();
    if (typeof data !== 'object' || data === null) throw new Error('Invalid rate response');
    const value = data as Record<string, unknown>;
    const rates = value.rates;
    const date = value.date;
    const rate = typeof rates === 'object' && rates !== null ? (rates as Record<string, unknown>).JPY : undefined;
    if (value.base !== 'USD' || typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !isCalendarDate(date) || typeof rate !== 'number' || !Number.isFinite(rate) || rate < 50 || rate > 500) {
      throw new Error('Invalid rate response');
    }
    return { rate, date };
  } finally {
    clearTimeout(timeout);
  }
}

function isCalendarDate(value: string): boolean {
  const [year, month, day] = value.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
}

export function shouldCheckRate(rateMode: 'auto' | 'manual', checkedOn: string | null, today: string): boolean {
  return rateMode === 'auto' && checkedOn !== today;
}
