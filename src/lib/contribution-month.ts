// The contribution month (SITE-IA-2 section 1, owner decision of 2026-12-08): a month starts on the last business day of
// the previous one. Business days are Monday to Friday minus the national bank calendar: the federal holidays, Carnival
// Monday and Tuesday, Good Friday and Corpus Christi. No state or municipal day. Days are `YYYY-MM-DD` as America/Sao_Paulo
// reads them, and the arithmetic runs on UTC dates, so no time zone of the visitor enters it.

const FIXED_HOLIDAYS: ReadonlySet<string> = new Set(['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25']);
/** Carnival Monday and Tuesday, Good Friday and Corpus Christi, in days from Easter Sunday. */
const EASTER_OFFSETS = [-48, -47, -2, 60];
const DAY_MS = 86_400_000;

const iso = (date: Date): string => date.toISOString().slice(0, 10);
const utc = (year: number, month: number, day: number): Date => new Date(Date.UTC(year, month - 1, day));

/** Easter Sunday in the Gregorian calendar (the anonymous computus). */
function easter(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return utc(year, Math.floor(n / 31), (n % 31) + 1);
}

export function isBusinessDay(day: string): boolean {
  const date = new Date(`${day}T00:00:00Z`);
  const weekday = date.getUTCDay();
  if (weekday === 0 || weekday === 6 || FIXED_HOLIDAYS.has(day.slice(5))) return false;
  const sunday = easter(date.getUTCFullYear()).getTime();
  return !EASTER_OFFSETS.some((offset) => date.getTime() === sunday + offset * DAY_MS);
}

/** `month` is 1 to 12; 0 is December of the year before. */
function lastBusinessDay(year: number, month: number): string {
  let date = new Date(Date.UTC(year, month, 0));
  while (!isBusinessDay(iso(date))) date = new Date(date.getTime() - DAY_MS);
  return iso(date);
}

/** The `YYYY-MM` key of the month an approval day counts for. */
export function contributionMonth(day: string): string {
  const [year = 0, month = 0] = day.split('-').map(Number);
  return day >= lastBusinessDay(year, month) ? iso(utc(year, month + 1, 1)).slice(0, 7) : day.slice(0, 7);
}

/** First and last day of a contribution month, both inclusive. */
export function monthBounds(key: string): { startsOn: string; endsOn: string } {
  const [year = 0, month = 0] = key.split('-').map(Number);
  const next = new Date(`${lastBusinessDay(year, month)}T00:00:00Z`);
  return { startsOn: lastBusinessDay(year, month - 1), endsOn: iso(new Date(next.getTime() - DAY_MS)) };
}

export function saoPauloDay(instant: string): string {
  // `en-CA` writes a date as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(instant));
}

export interface MonthFigure {
  key: string;
  startsOn: string;
  endsOn: string;
  raisedCents: number;
  count: number;
}

/**
 * "Raised this month" from the published rows (site-data 10.1), until the service publishes it. The open month is that of
 * the snapshot, never of the visitor's clock. Only a complete list gives a figure: beyond the latest 100 rows, a row of
 * this month could be missing, because the list is ordered by `seq` and a late approval carries an earlier date.
 */
export function monthFigure(snapshot: {
  generatedAt: string;
  received: { count: number };
  donations: readonly { date: string; cents: number }[];
}): MonthFigure | undefined {
  if (snapshot.received.count !== snapshot.donations.length) return undefined;
  const key = contributionMonth(saoPauloDay(snapshot.generatedAt));
  const { startsOn, endsOn } = monthBounds(key);
  const rows = snapshot.donations.filter((row) => row.date >= startsOn && row.date <= endsOn);
  return { key, startsOn, endsOn, raisedCents: rows.reduce((total, row) => total + row.cents, 0), count: rows.length };
}
