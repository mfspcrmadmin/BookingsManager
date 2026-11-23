const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const context = vm.createContext({});
vm.runInContext(fs.readFileSync(require.resolve('../app/js/payment-table-sorting.js'), 'utf8').replace(/^export /gm, ''), context);
const { tableSortValue: value, compareTableValues: compare } = context;

test('sorts formatted EUR amounts, raw amounts and percentages numerically', () => {
  assert.equal(value('15.930,60 €', 'Amount (EUR)'), 15930.6);
  assert.equal(value('18134.16', 'Payment amount'), 18134.16);
  assert.equal(value('20 %', '%'), 20);
  assert.ok(compare(value('94,40 €', 'Amount'), value('1.000,00 €', 'Amount'), false) < 0);
  assert.ok(compare(94.4, 1000, true) > 0);
});
test('sorts Creator dates and CRM dates chronologically', () => {
  assert.ok(compare(value('19-Oct-2026 08:36:20 PM', 'Payment date'), value('18-Nov-2026', 'Payment date'), false) < 0);
  assert.ok(compare(value('2 Nov 2026 · 09:00', 'Transaction date'), value('12 Nov 2026 · 09:00', 'Transaction date'), false) < 0);
  assert.ok(compare(value('2026-01-02', 'Due date'), value('2026-02-01', 'Due date'), false) < 0);
});
test('keeps missing values last in either direction and compares text naturally', () => {
  assert.equal(value('—', 'Amount'), null);
  assert.equal(value('', 'Name'), null);
  for (const descending of [false, true]) {
    assert.equal(compare(null, 1, descending), 1);
    assert.equal(compare(1, null, descending), -1);
    assert.equal(compare(null, null, descending), 0);
  }
  assert.ok(compare('Payment 2', 'Payment 10', false) < 0);
  assert.equal(compare('PAID', 'paid', false), 0);
});
