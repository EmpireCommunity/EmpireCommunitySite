import assert from 'node:assert/strict';
import { test } from 'node:test';
import { contributionMonth, isBusinessDay, monthBounds, monthFigure, saoPauloDay } from '../src/lib/contribution-month.ts';

// SITE-IA-2 section 1 (Alicerce), option C: weekends and the national bank calendar are not business days.
test('a month starts on the last business day of the previous month', () => {
  const starts: Record<string, string> = {
    '2026-12': '2026-11-30',
    '2027-01': '2026-12-31',
    '2027-02': '2027-01-29',
    '2027-03': '2027-02-26',
    '2027-08': '2027-07-30',
    '2028-03': '2028-02-25', // Carnival on 28 and 29 February
  };
  for (const [key, start] of Object.entries(starts)) assert.equal(monthBounds(key).startsOn, start, key);
  assert.deepEqual(monthBounds('2026-12'), { startsOn: '2026-11-30', endsOn: '2026-12-30' });
});

// The test values of site-data 10.1, shared with the service's future implementation.
test('the values the contract fixes', () => {
  const lastBusinessDays: Record<string, string> = {
    '2026-11': '2026-11-30', '2026-12': '2026-12-31', '2027-01': '2027-01-29', '2028-02': '2028-02-25',
    '2029-03': '2029-03-29', '2029-05': '2029-05-30', '2033-02': '2033-02-25',
  };
  for (const [key, day] of Object.entries(lastBusinessDays)) {
    assert.equal(contributionMonth(day) > key, true, `${day} opens the month after ${key}`);
    assert.equal(contributionMonth(new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)), key, `the day before ${day}`);
  }
  assert.equal(contributionMonth('2028-02-24'), '2028-02');
  assert.equal(contributionMonth('2028-02-25'), '2028-03');
  // Easter 2027-03-28 and 2029-04-01, read through the holidays that hang on them.
  for (const day of ['2027-03-26', '2027-05-27', '2029-03-30', '2029-05-31']) assert.equal(isBusinessDay(day), false, day);
});

test('an approval day belongs to the next month from the last business day on', () => {
  assert.equal(contributionMonth('2026-11-29'), '2026-11');
  assert.equal(contributionMonth('2026-11-30'), '2026-12');
  assert.equal(contributionMonth('2026-12-31'), '2027-01');
  // Friday 26 February 2027 is the last business day, so the weekend after it is already March.
  assert.equal(contributionMonth('2027-02-28'), '2027-03');
});

test('weekends, national holidays and the Easter-based bank holidays are not business days', () => {
  for (const day of ['2026-11-28', '2026-11-29', '2026-11-20', '2026-12-25', '2027-01-01', '2028-02-28', '2028-02-29', '2029-03-30', '2029-05-31']) {
    assert.equal(isBusinessDay(day), false, day);
  }
  assert.equal(isBusinessDay('2026-12-31'), true);
  assert.equal(isBusinessDay('2028-03-01'), true);
});

const ledger = (generatedAt: string, donations: { date: string; cents: number }[], count = donations.length) => ({
  generatedAt,
  received: { count },
  donations,
});

test('the month figure sums the rows of the open month, read from generatedAt in São Paulo', () => {
  const rows = [{ date: '2026-12-31', cents: 700 }, { date: '2026-12-30', cents: 500 }, { date: '2026-11-30', cents: 300 }, { date: '2026-11-29', cents: 100 }];
  assert.deepEqual(monthFigure(ledger('2026-12-08T12:00:00Z', rows)), {
    key: '2026-12', startsOn: '2026-11-30', endsOn: '2026-12-30', raisedCents: 800, count: 2,
  });
  // 02:59Z on a boundary day is still the São Paulo day before it, so the month has not turned.
  assert.equal(monthFigure(ledger('2026-12-31T02:59:00Z', rows))?.key, '2026-12');
  assert.equal(monthFigure(ledger('2026-12-31T03:00:00Z', rows))?.key, '2027-01');
});

test('an empty month is zero, and an incomplete list gives no figure at all', () => {
  assert.equal(monthFigure(ledger('2026-12-08T12:00:00Z', []))?.raisedCents, 0);
  const hundred = Array.from({ length: 100 }, () => ({ date: '2026-12-01', cents: 500 }));
  assert.equal(monthFigure(ledger('2026-12-08T12:00:00Z', hundred, 101)), undefined);
  assert.equal(monthFigure(ledger('2026-12-08T12:00:00Z', hundred, 100))?.count, 100);
});

test('the day of an instant is the São Paulo day', () => {
  assert.equal(saoPauloDay('2026-11-30T02:59:59Z'), '2026-11-29');
  assert.equal(saoPauloDay('2026-11-30T03:00:00Z'), '2026-11-30');
});
