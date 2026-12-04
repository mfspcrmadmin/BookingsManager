const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { parseHTML } = require(process.env.BOOKING_TEST_DOM || 'linkedom');
const source = fs.readFileSync(require('node:path').join(__dirname, '../app/js/booking-special-handling.js'), 'utf8');
function setup(overrides = {}) {
  const { document } = parseHTML('<html><body><div id="booking-special-status"></div><div id="content"></div></body></html>');
  const booking = { id: '1', Cost_Breakdown: 'Original', Modified_Time: 'v1' };
  const state = { selectedBooking: booking, selectedBookingId: '1', bookingWorkspaceRequestId: 1, bookings: [booking] };
  let writes = 0, releases = 0;
  const ctx = vm.createContext({ document, console,
    escapeHtml: value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;'),
    crmGetFields: async () => [{ api_name: 'Cost_Breakdown', operation_type: { api_update: true } }],
    crmGetRecord: async () => ({ ...booking }),
    crmGetRelatedRecords: async () => [],
    crmUpdateRecord: async () => { writes++; },
    recordEditLocks: { begin: async () => {}, release: async () => { releases++; } },
    ...overrides });
  vm.runInContext(fs.readFileSync(require.resolve('../app/js/field-conflict-review.js'), 'utf8').replace(/^export /gm, ''), ctx);
  vm.runInContext(source.replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, ''), ctx);
  return { ctx, document, state, booking, writes: () => writes, releases: () => releases };
}
const tick = () => new Promise(resolve => setImmediate(resolve));
test('WOW summary leads with safe description and keeps a short readable excerpt', () => {
  const { ctx, document, state, booking } = setup();
  booking.Has_WOW_Moment = 'Yes'; booking.Virginia_Notice = true;
  booking.WOW_Moment_Details = '<p>Llamada de <b>Virginia</b></p><script>bad()</script>';
  ctx.renderSpecialStatus({}, state, () => {});
  const host = document.getElementById('booking-special-status');
  assert.equal(host.querySelector('.special-status-description').textContent, 'Llamada de Virginia');
  assert.equal(host.querySelector('.special-status-wow .special-state'), null);
  assert.equal(host.querySelector('[data-wow-open]').textContent, 'View special handling →');
  assert.ok(ctx.wowSummary('Long text '.repeat(40)).length <= 140);
  const html = ctx.renderSpecialHandling(booking);
  assert.doesNotMatch(html, /Has WOW Moment:/);
  assert.match(html, /special-card--info is-active/);
  assert.doesNotMatch(ctx.specialState(true, 'info'), /gold|✦/);
  assert.match(ctx.specialState(null), /special-state--pending/);
  assert.doesNotMatch(ctx.specialState(false), /special-state--pending/);
});
test('states distinguish No, Yes, blank and boolean false; cost text is complete and escaped', () => {
  const { ctx } = setup();
  assert.doesNotMatch(ctx.costValue(' No '), /--blue/);
  assert.match(ctx.costValue('  '), /Not provided/);
  assert.match(ctx.costValue('A\n' + '<x>'.repeat(600)), /--blue/);
  assert.equal(ctx.specialValue(false), 'No');
  assert.equal(ctx.specialValue(null), 'Not provided');
  assert.equal(ctx.specialValue('-None-'), 'Not provided');
  assert.match(ctx.specialState('Yes'), /--gold/);
  assert.doesNotMatch(ctx.specialState('No'), /--gold/);
});
test('rich text retains formatting and strips executable tags, handlers and unsafe links', () => {
  const { ctx } = setup();
  const html = ctx.safeSpecialHtml('<p>Hello <strong>world</strong></p><script>alert(1)</script><img src=x onerror=x><a href="javascript:x" onclick="x">link</a><ul><li>One</li></ul>');
  assert.match(html, /<strong>world<\/strong>/);
  assert.match(html, /<ul><li>One<\/li><\/ul>/);
  assert.doesNotMatch(html, /script|alert|onerror|onclick|javascript|<img/);
});
test('cancel restores original value without acquiring or releasing an operation', async () => {
  const x = setup(); x.ctx.renderSpecialStatus({}, x.state, () => {});
  await x.document.querySelector('.cost-edit').onclick();
  x.document.querySelector('textarea').value = 'Unsaved';
  x.document.querySelector('.cost-editor [type="button"]').onclick(); await tick();
  assert.equal(x.writes(), 0); assert.equal(x.releases(), 0);
  assert.match(x.document.querySelector('.cost-value').textContent, /Original/);
  assert.equal(x.state.costBreakdownEditing, false);
});
test('save blocks duplicate submits and publishes confirmed text', async () => {
  let finish, writes = 0;
  const x = setup({ crmUpdateRecord: () => { writes++; return new Promise(resolve => { finish = resolve; }); } });
  x.ctx.renderSpecialStatus({}, x.state, () => {}); await x.document.querySelector('.cost-edit').onclick();
  const form = x.document.querySelector('form'); form.querySelector('textarea').value = 'Line one\nLine two';
  const first = form.onsubmit({ preventDefault() {} }); await tick();
  await form.onsubmit({ preventDefault() {} }); assert.equal(writes, 1);
  assert.equal(form.querySelector('[type="button"]').disabled, true);
  finish(); await first;
  assert.equal(x.booking.Cost_Breakdown, 'Line one\nLine two');
  assert.equal(x.state.costBreakdownEditing, false);
});
test('failed and uncertain saves retain input and explain failure; uncertain writes cannot be retried', async () => {
  const x = setup({ crmUpdateRecord: async () => { const error = new Error('Check CRM before retrying'); error.resultUncertain = true; throw error; } });
  x.ctx.renderSpecialStatus({}, x.state, () => {}); await x.document.querySelector('.cost-edit').onclick();
  const form = x.document.querySelector('form'); form.querySelector('textarea').value = 'Keep me';
  await form.onsubmit({ preventDefault() {} });
  assert.equal(form.querySelector('textarea').value, 'Keep me');
  assert.match(form.textContent, /Check CRM/);
  assert.equal(form.querySelector('[type="submit"]').disabled, true);
  assert.equal(x.booking.Cost_Breakdown, 'Original');
});
test('a changed field cannot be overwritten', async () => {
  let reads = 0;
  const x = setup({ crmGetRecord: async () => ({ id: '1', Modified_Time: 'v1', Cost_Breakdown: ++reads === 1 ? 'Original' : 'Changed remotely' }) });
  x.ctx.renderSpecialStatus({}, x.state, () => {}); await x.document.querySelector('.cost-edit').onclick();
  await x.document.querySelector('form').onsubmit({ preventDefault() {} });
  assert.equal(x.writes(), 0); assert.match(x.document.querySelector('form').textContent, /another session/);
});

test('conflict review retains entered text and requires a fresh deliberate save', async () => {
  let current = 'Original';
  const x = setup({ crmGetRecord: async () => ({ id: '1', Modified_Time: 'v1', Cost_Breakdown: current }) });
  x.ctx.renderSpecialStatus({}, x.state, () => {}); await x.document.querySelector('.cost-edit').onclick();
  const form = x.document.querySelector('form'), input = form.querySelector('textarea');
  input.value = 'My work'; current = 'Changed remotely';
  await form.onsubmit({ preventDefault() {} });
  assert.equal(x.writes(), 0); assert.equal(input.value, 'My work');
  assert.match(form.querySelector('[data-field-conflict]').textContent, /Changed remotely/);
  form.querySelector('[data-field-conflict] button').onclick();
  assert.equal(x.writes(), 0); assert.equal(input.value, 'My work');
  await form.onsubmit({ preventDefault() {} }); assert.equal(x.writes(), 1);
});

test('uncertain text saves offer read-only status checking inside the same editor', async () => {
  const requests = [];
  const x = setup({ crmUpdateRecord: async (_, payload, options) => {
    requests.push(options);
    if (options.reconcileOnly) return { reconciled: true, details: { Modified_Time: 'v2' } };
    const error = new Error('Save not confirmed'); error.resultUncertain = true; throw error;
  } });
  x.ctx.renderSpecialStatus({}, x.state, () => {}); await x.document.querySelector('.cost-edit').onclick();
  const form = x.document.querySelector('form'); form.querySelector('textarea').value = 'My work';
  await form.onsubmit({ preventDefault() {} });
  assert.equal(form.querySelector('[type="submit"]').disabled, true);
  await form.querySelector('[data-pending-write-check]').onclick();
  assert.equal(requests.length, 2); assert.equal(requests[1].reconcileOnly, true);
  assert.equal(x.booking.Cost_Breakdown, 'My work'); assert.equal(x.state.costBreakdownEditing, false);
});
test('late service responses cannot overwrite a new booking view', async () => {
  let finish;
  const x = setup({ crmGetRelatedRecords: () => new Promise(resolve => { finish = resolve; }), crmGetRecord: async () => ({ id: '1', WOW_Moment_Details: '' }) });
  const container = x.document.getElementById('content');
  container.innerHTML = x.ctx.renderSpecialHandling(x.booking);
  const pending = x.ctx.loadSpecialHandling(container, x.booking); await tick();
  container.innerHTML = '<p>New booking</p>';
  finish([{ id: 'service1', Name: '<WOW>' }]); await pending;
  assert.equal(container.textContent, 'New booking');
});
test('services paginate and complete rich text replaces the truncated projection', async () => {
  const pages = [], full = '<p>' + 'Full details '.repeat(200) + '</p>';
  const x = setup({
    crmGetRelatedRecords: async (module, id, relation, options) => {
      assert.equal(relation, 'Booking_Services16'); pages.push(options.page);
      return options.page === 1 ? Array.from({ length: 200 }, (_, i) => ({ id: String(i), Name: 'Service ' + i })) : [{ id: '201', Name: '<Last service>' }];
    },
    crmGetRecord: async () => ({ id: '1', WOW_Moment_Details: 'truncated' }),
    ZOHO: { CRM: { CONNECTION: { invoke: async (connection, request) => {
      assert.equal(connection, 'crm_oauth_connection'); assert.match(request.url, /\/1\/actions\/fetch_full_data$/);
      return { details: { statusMessage: JSON.stringify({ data: [{ id: '1', WOW_Moment_Details: full }] }) } };
    } } } }
  });
  const container = x.document.getElementById('content'); container.innerHTML = x.ctx.renderSpecialHandling(x.booking);
  await x.ctx.loadSpecialHandling(container, x.booking);
  assert.deepEqual(pages, [1, 2]); assert.equal(container.querySelectorAll('[data-wow-service]').length, 201);
  assert.match(container.innerHTML, /&lt;Last service&gt;/);
  assert.equal(container.querySelector('[data-wow-details]').textContent, 'Full details '.repeat(200));
});
test('an outstanding save never publishes its value into a different booking', async () => {
  let finish;
  const x = setup({ crmUpdateRecord: () => new Promise(resolve => { finish = resolve; }) });
  x.ctx.renderSpecialStatus({}, x.state, () => {}); await x.document.querySelector('.cost-edit').onclick();
  const form = x.document.querySelector('form'); form.querySelector('textarea').value = 'Old booking text';
  const pending = form.onsubmit({ preventDefault() {} }); await tick();
  x.state.selectedBooking = { id: '2', Cost_Breakdown: 'New booking text' }; x.state.bookingWorkspaceRequestId++;
  finish(); await pending;
  assert.equal(x.state.selectedBooking.Cost_Breakdown, 'New booking text');
});
test('read-only fields do not acquire a lease or enable editing', async () => {
  let begins = 0;
  const x = setup({ crmGetFields: async () => [{ api_name: 'Cost_Breakdown', read_only: true }], recordEditLocks: { begin: async () => { begins++; } } });
  x.ctx.renderSpecialStatus({}, x.state, () => {}); await x.document.querySelector('.cost-edit').onclick();
  assert.equal(begins, 0); assert.equal(x.document.querySelector('[type="submit"]').disabled, true);
  assert.match(x.document.querySelector('form').textContent, /permission/);
});
test('service and full-detail errors remain visible with retry controls', async () => {
  const x = setup({ crmGetRelatedRecords: async () => { throw new Error('Denied'); }, crmGetRecord: async () => ({ id: '1' }) });
  const container = x.document.getElementById('content'); container.innerHTML = x.ctx.renderSpecialHandling(x.booking);
  await x.ctx.loadSpecialHandling(container, x.booking);
  assert.match(container.textContent, /Could not load WOW Moment Services/);
  assert.match(container.textContent, /Could not load complete WOW Moment Details/);
  assert.equal(container.querySelectorAll('button').length, 2);
});
