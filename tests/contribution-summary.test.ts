import assert from 'node:assert/strict';
import { test } from 'node:test';
import { summaryText } from '../src/lib/contribution-summary.ts';
import type { SummaryInput } from '../src/lib/contribution-summary.ts';

const TEMPLATE = 'Você vai contribuir com R$ {amount} uma vez, {method}.';

const full: SummaryInput = { template: TEMPLATE, amount: ' 25,50 ', methodPhrase: 'pelo Pix', emailTyped: true, consentTicked: true };

test('the path A summary repeats the amount as typed and the chosen method, never a figure of its own (Design P3 1.4)', () => {
  assert.equal(summaryText(full), 'Você vai contribuir com R$ 25,50 uma vez, pelo Pix.');
  assert.equal(summaryText({ ...full, amount: '{method}' }), 'Você vai contribuir com R$ {method} uma vez, pelo Pix.', 'typed text is never read as a placeholder');
});

test('the path A summary stays empty until every required field has a value', () => {
  const missing: [string, SummaryInput][] = [
    ['no amount', { ...full, amount: '   ' }],
    ['no method', { ...full, methodPhrase: undefined }],
    ['no e-mail', { ...full, emailTyped: false }],
    ['consent not ticked', { ...full, consentTicked: false }],
    ['a template without its placeholders', { ...full, template: 'x' }],
  ];
  for (const [label, input] of missing) assert.equal(summaryText(input), '', label);
});

test('the Project Fund line names the months only when the field holds one of 2 to 12 (site-data 10.2)', () => {
  const input = { template: 'R$ {amount} por mês, {cycles} meses, {method}.', amount: '25,00', methodPhrase: 'pelo Pix', emailTyped: true, consentTicked: true };
  assert.equal(summaryText({ ...input, cycles: '12' }), 'R$ 25,00 por mês, 12 meses, pelo Pix.');
  for (const cycles of [undefined, '', '1', '13', '2,5']) assert.equal(summaryText({ ...input, cycles }), '', String(cycles));
});
