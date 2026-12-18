const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { test } = require('node:test');
const c = vm.createContext({});
vm.runInContext(fs.readFileSync('app/js/trip-breakdown-model.js', 'utf8').replace(/^export /gm, ''), c);
const booking = { id: 'B', Currency: 'EUR', Deal_Name: 'Family journey', Sales_Price_inc_Taxes: 120 };
const service = (id, price, extra = {}) => ({ id, Booking: { id: 'B' }, Total_Sales_Price: price, Status_EZUS: 'Confirmed', Product_Description: 'Service ' + id, ...extra });
const build = (rows, extra = {}) => c.buildTripBreakdown({ ...booking, ...extra }, rows, [], new Date('2026-12-18T12:00:00Z'));

test('excludes free cancellations even with stale prices; retains actual sales totals, discounts, zeros and separate options', () => {
  const rows = [service('1', 100, { Quantity: 3 }), service('2', 30), service('3', -10), service('4', 0), service('5', 999, { Status_EZUS: 'Cancelled' }), service('6', 500, { Status_EZUS: 'Optional' })];
  const before = JSON.stringify(rows), m = build(rows);
  assert.equal(m.total, 12000); assert.equal(m.difference, 0); assert.equal(m.rows.length, 5); assert.equal(m.excluded.cancelled, 1);
  assert.equal(m.blocked, false); assert.equal(JSON.stringify(rows), before);
  assert.equal(c.breakdownGroups(m).at(-1).total, 50000);
  assert.equal(m.rows.find(r => r.id === '1').cents, 10000);
});
test('money is summed in cents and never falls back to unit or purchase prices', () => {
  assert.equal(build([service('1', .1), service('2', .2)], { Sales_Price_inc_Taxes: .3 }).total, 30);
  for (const price of [null, '', ' ', 'bad', true, Infinity]) {
    const m = build([service('1', price, { Sales_Price: 20, Purchase_Price: 10 })]);
    assert.equal(m.blocked, true); assert.equal(m.rows[0].cents, null);
  }
  assert.equal(c.breakdownCents('-1.005'), -101);
});
test('modern/legacy cancellations, charged cancellations, descriptive, deleted and conflicting records', () => {
  for (const status of ['Cancelled w/charges', 'CG - Cancelled W/Charges']) {
    const m = build([service('1', 120, { Status_EZUS: null, Status: status })]);
    assert.equal(m.rows[0].cancellation, true); assert.equal(m.rows[0].group, 'Cancellation fees'); assert.equal(m.total, 12000);
  }
  const m = build([service('a', 100, { Status_EZUS: null, Status: 'Cancelled' }), service('b', 500, { Delete: true }), service('c', 0, { Service_Category: 'DD - Daily Description' }), service('d', 120)]);
  assert.equal(m.rows.length, 1); assert.equal(m.blocked, false);
  assert.equal(build([service('a', 1, { Status_EZUS: 'Confirmed', Status: 'Cancelled' })]).blocked, true);
  assert.equal(build([service('a', 1, { Service_Category: 'DT - Description Test' })]).blocked, true);
  const zeroCharge = build([service('a', 0, { Status_EZUS: 'Cancelled with Charges' }), service('b', 120)]);
  assert.equal(zeroCharge.excluded.cancelled, 1); assert.equal(zeroCharge.rows.length, 1);
});
test('missing and mixed currencies block output; optional unknown prices do not become zero', () => {
  assert.throws(() => build([], { Currency: null }), /currency/);
  assert.equal(build([service('1', 120), service('2', 50, { Status_EZUS: 'Optional', Currency: 'USD' })]).blocked, true);
  const m = build([service('1', 120), service('2', null, { Status_EZUS: 'Optional' })]);
  assert.equal(m.blocked, false); assert.equal(c.breakdownGroups(m).at(-1).total, null);
  assert.equal(c.breakdownMoney(null, 'EUR'), 'TBC');
});
test('records must be complete, unique and belong to the booking; empty bookings cannot download', () => {
  assert.throws(() => build([service('1', 20, { Booking: { id: 'other' } })]), /association/);
  assert.throws(() => build([service('1', 20), service('1', 20)]), /duplicate/);
  assert.equal(build([]).blocked, true);
});
test('category subtotals cover every row and internal information is absent from projection', () => {
  const m = build([service('1', 120, { Category: 'Accomodation', Purchase_Price: 99, Service_Notes: 'SECRET', Item_Notes: 'SECRET', Distribution: 'Suite', Bedding: 'Twin' }), service('2', 0, { Service_Category: 'TB - Buses' })]);
  assert.equal(m.rows.find(r => r.id === '1').group, 'Accommodations');
  assert.equal(m.rows.find(r => r.id === '2').group, 'Transport');
  assert.doesNotMatch(JSON.stringify(m), /SECRET|Purchase_Price/);
  assert.equal(c.breakdownGroups(m).reduce((sum, group) => sum + group.rows.length, 0), m.rows.length);
});
