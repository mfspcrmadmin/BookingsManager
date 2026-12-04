const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const source = fs.readFileSync('app/js/booking-controller.js', 'utf8');
const handler = source.slice(source.indexOf('async function onRecalculateSupplierSettlement()'), source.indexOf('async function onSyncContactToEzus()'));
function setup(options = {}) {
  const calls = [], errors = [], notices = [];
  const context = vm.createContext({
    state: { selectedBooking: { id: '123' }, selectedBookingId: '123' }, elements: {},
    getWidgetPermissions: () => ({ adminActions: options.admin !== false }),
    assertEzusSyncEditsSaved: () => { if (options.edits) throw Error('Save pending edits'); },
    setError: (_, message) => errors.push(message), setNotice: (_, message) => notices.push(message),
    setButtonsDisabled: (_, state, disabled) => calls.push(['disabled', disabled]),
    clearLoading: () => calls.push(['clear']),
    crmExecuteFunction: async (name, args) => { calls.push([name, args.bookingId]); return options.response ? await options.response() : { error: false }; },
    extractFunctionPayload: response => response,
    refreshSelectedBookingAfterSync: async (...args) => { calls.push(['refresh', ...args]); if (options.refreshFails) throw Error('Read failed'); }
  });
  vm.runInContext(handler, context);
  return { context, calls, errors, notices, run: () => context.onRecalculateSupplierSettlement() };
}
test('admin action uses current booking, refreshes after confirmed success and releases UI', async () => {
  const t = setup(); await t.run();
  assert.deepEqual(t.calls, [['disabled', true], ['recalculatesuppliersettlementsforbooking', '123'], ['refresh', '123', true, 'services'], ['clear']]);
  assert.match(t.notices.at(-1), /successfully/); assert.equal(t.context.state.recalculatingSupplierSettlement, false);
});
test('permission and pending edits prevent execution', async () => {
  for (const options of [{ admin: false }, { edits: true }]) { const t = setup(options); await t.run(); assert.equal(t.calls.length, 0); assert.ok(t.errors.at(-1)); }
});
test('double click does not execute twice', async () => {
  let finish; const t = setup({ response: () => new Promise(resolve => { finish = resolve; }) });
  const first = t.run(); await t.run(); assert.equal(t.calls.filter(c => c[0] === 'recalculatesuppliersettlementsforbooking').length, 1);
  finish({ error: false }); await first;
});
test('unconfirmed and rejected results never refresh or report success', async () => {
  for (const result of [{}, { error: true, message: 'Already running' }]) {
    const t = setup({ response: async () => result }); await t.run();
    assert.ok(t.errors.at(-1)); assert.equal(t.calls.some(c => c[0] === 'refresh'), false); assert.equal(t.notices.some(n => /successfully/.test(n)), false);
  }
});
test('refresh failure preserves confirmed calculation without repeating it', async () => {
  const t = setup({ refreshFails: true }); await t.run(); assert.match(t.errors.at(-1), /were recalculated/);
  assert.equal(t.calls.filter(c => c[0] === 'recalculatesuppliersettlementsforbooking').length, 1);
});
