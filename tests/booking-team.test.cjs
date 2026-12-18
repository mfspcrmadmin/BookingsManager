const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../app/js/booking-team.js'), 'utf8');
function setup(extra = {}) {
  const context = vm.createContext({ ...extra });
  vm.runInContext(source.replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, ''), context);
  return context;
}
const booking = { id: '100', Owner: { id: '1' }, Sales_Rep: { id: '2' }, Reservation_Rep: { id: '3' }, Accounting_Rep: { id: '4' } };
const rows = [
  { User_ID: '5', User_Alias: 'Sales', Role: 'Sales Rep', Status: 'Active', Accounting_Rep: { id: '6' }, Guest_Relations_Rep: null, Hour_Rep: { id: '7' } },
  { User_ID: '8', User_Alias: 'Reservations', Role: 'Sales-Reservations Rep', Status: 'Active', Guest_Relations_Rep: { id: '10' } },
  { User_ID: '9', User_Alias: 'Inactive', Role: 'Sales Rep', Status: 'Inactive' }
];
const values = { Owner: '1', Sales_Rep: '5', Reservation_Rep: '8' };
const plain = value => JSON.parse(JSON.stringify(value));
test('Sales determines Accounting and 24h; Reservations determines Guest relations', () => {
  const payload = plain(setup().buildBookingTeamPayload(booking, values, rows));
  assert.deepEqual(payload, { id: '100', Sales_Rep: { id: '5' }, Reservation_Rep: { id: '8' }, Accounting_Rep: { id: '6' }, Guest_Relations_Rep: { id: '10' }, Hour_Rep: { id: '7' } });
});
test('Owner changes do not use the owner relationships to calculate the team', () => {
  const payload = plain(setup().buildBookingTeamPayload(booking, { ...values, Owner: '8' }, rows));
  assert.deepEqual(payload.Owner, { id: '8' });
  assert.deepEqual(payload.Accounting_Rep, { id: '6' });
});
test('unchanged Sales refreshes its current relationships', () => {
  const payload = setup().buildBookingTeamPayload({ ...booking, Sales_Rep: { id: '5' } }, values, rows);
  assert.equal(payload.Sales_Rep, undefined);
  assert.equal(payload.Hour_Rep.id, '7');
});
test('inactive existing representatives can be retained; reservations can be cleared', () => {
  const payload = plain(setup().buildBookingTeamPayload(booking, { Owner: '1', Sales_Rep: '2', Reservation_Rep: '' }, rows));
  assert.deepEqual(payload, { id: '100', Reservation_Rep: null, Guest_Relations_Rep: null });
});
test('rejects inactive, mismatched, missing and ambiguous role selections', () => {
  const c = setup();
  for (const invalid of [{ Sales_Rep: '9' }, { Sales_Rep: '8', Reservation_Rep: '5' }, { Owner: '' }, { Sales_Rep: '' }]) {
    assert.throws(() => c.buildBookingTeamPayload(booking, { ...values, ...invalid }, rows), /Select a valid/);
  }
  assert.throws(() => c.buildBookingTeamPayload(booking, values, [...rows, rows[0]]), /Select a valid sales/);
});
test('rejects malformed associated user lookup', () => {
  assert.throws(() => setup().buildBookingTeamPayload(booking, values, [{ ...rows[0], Hour_Rep: { name: 'No ID' } }, rows[1]]), /assigned team is invalid/);
});
test('directory pagination never silently returns a truncated team directory', async () => {
  const calls = [];
  const c = setup({ crmGetAllRecords: async (...args) => { calls.push(args); return args[1] === 1 ? Array.from({ length: 200 }, () => rows[0]) : rows; } });
  assert.equal((await c.loadTeamRelationships()).length, 203);
  assert.equal(calls[1][1], 2);
  const truncated = setup({ crmGetAllRecords: async () => Array(200).fill(rows[0]) });
  await assert.rejects(truncated.loadTeamRelationships(), /full team directory/);
});

test('changing Sales preserves Guest relations when Reservations is unchanged', () => {
  const result = setup().buildBookingTeamPayload(booking, { ...values, Reservation_Rep: '3' }, rows);
  assert.equal(Object.hasOwn(result, 'Guest_Relations_Rep'), false);
});
test('Reservations without a Guest relations mapping clears the old assignment', () => {
  const result = setup().buildBookingTeamPayload({ ...booking, Guest_Relations_Rep: { id: '99' } }, values,
    rows.map(row => ({ ...row, Guest_Relations_Rep: null })));
  assert.equal(result.Guest_Relations_Rep, null);
});
test('invalid or ambiguous Reservations relationships stop saving', () => {
  const c = setup();
  assert.throws(() => c.resolveReservationGuestRelations('8', [...rows, rows[1]]), /valid reservations/);
  assert.throws(() => c.resolveReservationGuestRelations('8', [{ ...rows[1], Guest_Relations_Rep: { name: 'No ID' } }]), /assignment is invalid/);
});
