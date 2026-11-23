const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
function harness() {
  const c = vm.createContext({ escapeHtml: value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;'), formatCurrency: value => 'EUR ' + value });
  vm.runInContext(fs.readFileSync(require.resolve('../app/js/creator-booking-reports.js'), 'utf8').replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, ''), c);
  return c;
}
test('each report uses its verified booking relation; missing references never fetch unfiltered records', () => {
  const c = harness(), state = { selectedBookingId: '123', selectedBooking: { MFSP_Reference: 'MFSP"\\special' } };
  assert.equal(c.reportFilter('travelers', state).criteria, 'Travellers_Payment_Request.Booking_Id == "123"');
  assert.equal(c.reportFilter('refunds', state).field, 'Booking_Id');
  assert.equal(c.reportFilter('changes', state).field, 'Booking_ID');
  assert.equal(c.reportFilter('cancellations', state).field, 'Booking_ID');
  assert.equal(c.reportFilter('renfe', state).criteria, 'MFSP_Reference == ' + JSON.stringify(state.selectedBooking.MFSP_Reference));
  assert.equal(c.reportFilter('renfe', { selectedBookingId: '123' }), null);
  assert.equal(c.reportFilter('travelers', { selectedBookingId: '' }), null);
});
test('Creator connection reads only the filtered report and follows cursors', async () => {
  const c = harness(), calls = [];
  const rows = await c.readCreatorReport('changes', c.reportFilter('changes', { selectedBookingId: '123' }), async (name, req) => {
    calls.push({ name, req });
    return { code: 'SUCCESS', details: { statusCode: 200, statusMessage: JSON.stringify({ code: 3000, data: [{ ID: String(calls.length) }] }), responseHeaders: calls.length === 1 ? { record_cursor: 'next' } : {} } };
  });
  assert.equal(rows.length, 2);
  assert.equal(calls[0].name, 'administrationmanager');
  assert.equal(calls[0].req.method, 'GET');
  assert.equal(calls[0].req.parameters.criteria, 'Booking_ID == "123"');
  assert.equal(calls[1].req.headers.record_cursor, 'next');
});
test('no-records codes are empty; permissions and malformed responses remain errors', async () => {
  const c = harness(), f = c.reportFilter('refunds', { selectedBookingId: '123' });
  for (const code of [3100, 9280]) assert.equal((await c.readCreatorReport('refunds', f, async () => ({ code }))).length, 0);
  for (const response of [{ code: 'NO_PERMISSION' }, { code: 3000 }, { code: 'SUCCESS', details: { statusCode: 403, statusMessage: { code: 3000, data: [] } } }]) {
    await assert.rejects(c.readCreatorReport('refunds', f, async () => response));
  }
});
test('repeated records and a full page without cursor never become a complete list', async () => {
  const c = harness(), f = c.reportFilter('changes', { selectedBookingId: '123' });
  await assert.rejects(c.readCreatorReport('changes', f, async () => ({ code: 3000, data: [{ ID: '1' }, { ID: '1' }] })), /repeated/);
  await assert.rejects(c.readCreatorReport('changes', f, async () => ({ code: 3000, data: Array.from({ length: 200 }, (_, i) => ({ ID: String(i + 1) })) })), /continuation/);
});

test('changing bookings discards a late Creator response and updates both report links', async () => {
  const c = harness();
  const refresh = {};
  const host = { dataset: { creatorReport: 'changes' }, innerHTML: '', setAttribute() {}, querySelector: () => refresh };
  const panel = { querySelectorAll: () => [host], querySelector: () => host };
  const elements = { manageReportsPanel: panel };
  const state = { selectedBookingId: '123', bookingWorkspaceRequestId: 1 };
  let finish, calls = 0;
  c.ZOHO = { CRM: { CONNECTION: { invoke: async () => {
    calls++;
    if (calls === 1) return new Promise(resolve => { finish = resolve; });
    return { code: 3000, data: [{ ID: '202', Change_Description: '<script>new</script>' }] };
  } } } };
  const pending = c.ensureCreatorReport(elements, state, 'changes');
  assert.match(host.innerHTML, /Loading records/);
  await c.ensureCreatorReport(elements, state, 'changes');
  assert.equal(calls, 1, 'duplicate reads are suppressed');
  state.selectedBookingId = '456'; state.bookingWorkspaceRequestId++;
  await c.ensureCreatorReport(elements, state, 'changes');
  finish({ code: 3000, data: [{ ID: '101', Change_Description: 'old booking' }] });
  await pending;
  assert.match(host.innerHTML, /Booking_ID=456/);
  assert.match(host.innerHTML, /Open report/);
  assert.match(host.innerHTML, /Report for this booking/);
  assert.match(host.innerHTML, /&lt;script>new&lt;\/script>/);
  assert.doesNotMatch(host.innerHTML, /old booking|<script>/);
});
