import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isReaisInput, maskTyped, readReais } from '../src/lib/amount-mask.ts';

// The donations service's one reader of the field (src/domain/money.ts, centsFromDecimal; site-data 1.5 section 10), pinned
// here: 1 to 10 digits, then optionally a comma or a dot and 1 or 2 digits, with U+0020 trimmed. null is a refusal.
function serviceCents(text: string): number | null {
  const match = /^ *([0-9]{1,10})(?:[.,]([0-9]{1,2}))? *$/.exec(text);
  return match === null ? null : Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}

test('critical: typed digits are cents, shown with the locale decimal sign and nothing else (Design Site IA 17.1)', () => {
  const rows: [string, string][] = [
    ['5', '0,05'], ['53', '0,53'], ['537', '5,37'], ['2500', '25,00'], ['123456', '1234,56'],
    ['25,00', '25,00'], ['5,37', '5,37'], ['5,3', '0,53'], ['0,05', '0,05'], ['0,0', ''], ['0', ''], ['007', '0,07'],
    ['', ''], [',', ''], ['abc', ''], ['R$ 2a5', '0,25'], ['１２', ''],
    ['1234567890123', '12345678901,23'], ['12345678901234', '12345678901,23'],
  ];
  for (const [typed, shown] of rows) {
    assert.equal(maskTyped(typed, ','), shown, JSON.stringify(typed));
    assert.equal(maskTyped(typed, '.'), shown.replace(',', '.'), JSON.stringify(typed));
  }
});

test('critical: a pasted or restored text is read as reais, and an ambiguous one leaves the field empty', () => {
  // [pasted, pt-BR, en-US]
  const rows: [string, string, string][] = [
    ['R$ 25,50', '25,50', '25.50'], ['R$\xa01.234,56', '1234,56', '1234.56'], ['1,234.56', '1234,56', '1234.56'],
    ['25', '25,00', '25.00'], ['25,5', '25,50', '25.50'], ['25.50', '25,50', '25.50'], ['10,00', '10,00', '10.00'],
    ['5,375', '', '5375.00'], ['5.375', '5375,00', ''], ['1.234', '1234,00', ''], ['1.234.567', '1234567,00', ''],
    ['1,234,567', '', '1234567.00'], ['1.23,45', '', ''], ['1.2345', '', ''], ['1,2345', '', ''],
    // Never larger than written: a leading zero is no thousands group, and one sign cannot both group and mark the cents.
    ['0.125', '', ''], ['0,125', '', ''], ['1,234,56', '', ''], ['1.234.56', '', ''], ['1234.567', '', ''], ['1,234.567', '', ''],
    ['25,', '25,00', '25.00'], ['R$ 25,50.', '25,50', '25.50'], [',50', '0,50', '0.50'], ['-25', '25,00', '25.00'],
    ['', '', ''], ['R$', '', ''], ['0', '', ''], ['0,00', '', ''],
    ['12345678901', '12345678901,00', '12345678901.00'], ['123456789012', '', ''],
    // Numbers kept apart are never joined (PR 86, m1): a letter, a sign or a space between two digits leaves the field empty.
    ['R$ 25 ou 50', '', ''], ['25 reais em 3x', '', ''], ['1e3', '', ''], ['25-50', '', ''], ['2x25', '', ''], ['25 50', '', ''],
    ['25 ou 50', '', ''], ['1 23', '', ''], ['25 ,50', '', ''], ['25\n500', '', ''],
    // The one exception is a single space as the thousands sign, with the same groups as any thousands sign.
    ['1 234,56', '1234,56', '1234.56'], ['R$\xa01\xa0234,56', '1234,56', '1234.56'], ['1\u{202f}234', '1234,00', '1234.00'],
    ['12 345 678', '12345678,00', '12345678.00'], ['1 234.5', '1234,50', '1234.50'], ['1234 567', '', ''], ['0 125', '', ''],
    ['1  234', '', ''], ['1 234.567', '', ''], ['1.234 567', '', ''], ['1 2345', '', ''], ['1 234,567', '', ''],
  ];
  for (const [pasted, ptBr, enUs] of rows) {
    assert.equal(readReais(pasted, ','), ptBr, `pt-BR ${JSON.stringify(pasted)}`);
    assert.equal(readReais(pasted, '.'), enUs, `en-US ${JSON.stringify(pasted)}`);
  }
});

test('regression: a text the browser inserts from elsewhere is reais, and what the person types is cents (PR 86, s1)', () => {
  const rows: [string, boolean][] = [
    ['insertFromPaste', true], ['insertFromPasteAsQuotation', true], ['insertFromDrop', true], ['insertFromYank', true],
    ['insertReplacementText', true],
    // The end of a composed input is typing, in spite of its name.
    ['insertFromComposition', false], ['insertText', false], ['insertCompositionText', false], ['deleteContentBackward', false],
  ];
  for (const [inputType, reais] of rows) assert.equal(isReaisInput(inputType), reais, inputType);
});

test('critical: what the mask writes is read by the service as the same cents, up to its 10 digits of reais', () => {
  for (const decimal of [',', '.'] as const) {
    for (const cents of [1, 5, 99, 100, 499, 500, 537, 2550, 100005, 500000, 123456789, 999999999999]) {
      const shown = maskTyped(String(cents), decimal);
      assert.equal(serviceCents(shown), cents, shown);
      assert.equal(readReais(shown, decimal), shown, `reading ${shown} again changes nothing`);
      assert.equal(maskTyped(shown, decimal), shown, `masking ${shown} again changes nothing`);
    }
    // 13 digits fit the field and the service refuses them: never read as another amount.
    assert.equal(serviceCents(maskTyped('1234567890123', decimal)), null);
  }
});
