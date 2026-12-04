const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const read = name => fs.readFileSync(require.resolve('../app/js/' + name), 'utf8').replace(/\r\n/g, '\n');
const apiSource = read('api.js').replace(/^import .*;\n/gm, '').replace(/^export /gm, '');
function extract(file, name) {
  const source = read(file), start = source.search(new RegExp('^(?:export )?(?:async )?function ' + name + '\\(', 'm'));
  return source.slice(start, source.indexOf('\n}', start) + 2).replace(/^export /, '');
}
const tick = () => new Promise(resolve => setImmediate(resolve));
function apiSetup({ storage = new Map(), update, get } = {}) {
  let writes = 0;
  const record = { id: '1', Booking: { id: 'booking' }, Status_EZUS: 'Old', Service_Notes: '', Modified_Time: 'v1' };
  const context = vm.createContext({ setTimeout, clearTimeout,
    window: { sessionStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) } },
    executeWorkflowOperation: async () => ({ success: true, error: false, operations: [] }),
    recordEditLocks: require('./helpers/record-edit-locks.cjs'), extractRecords: response => response?.data || [],
    ZOHO: { CRM: { API: {
      getRecord: get || (async () => ({ data: [{ ...record }] })),
      updateRecord: async request => { writes++; return update ? update(request, record) : { data: [{ code: 'SUCCESS', details: { id: '1', Modified_Time: 'v2' } }] }; }
    } } }
  });
  vm.runInContext(apiSource, context);
  return { context, record, storage, writes: () => writes };
}
test('a stalled service read times out as a read failure', async () => {
  const f = apiSetup({ get: () => new Promise(() => {}) });
  await assert.rejects(f.context.crmGetRecord('Booking_Services', '1', { timeoutMs: 5 }), e => e.code === 'CRM_REQUEST_TIMEOUT' && e.resultUncertain === false);
});

test('direct status save uses exactly one update, no reads, leases or workflow status checks', async () => {
  const f = apiSetup({
    get: async () => { throw new Error('Unexpected preliminary read'); },
    update: async request => {
      assert.deepEqual(JSON.parse(JSON.stringify(request)), {
        Entity: 'Booking_Services', APIData: { id: '1', Status_EZUS: 'Confirmed' }, Trigger: ['workflow']
      });
      return { data: [{ code: 'SUCCESS', details: { id: '1', Modified_Time: 'v2' } }] };
    }
  });
  f.context.recordEditLocks = { write: async () => { throw new Error('Unexpected lease'); } };
  f.context.executeWorkflowOperation = async () => { throw new Error('Unexpected operation check'); };
  const expected = { ...f.record };
  const result = await f.context.crmUpdateRecord('Booking_Services', { id: '1', Status_EZUS: 'Confirmed' }, { expectedRecord: expected, simpleServiceStatus: true });
  assert.equal(result.code, 'SUCCESS');
  assert.equal(expected.Modified_Time, 'v2');
  assert.equal(f.writes(), 1);
});

test('direct status option cannot bypass guards for notes or other modules', async () => {
  const f = apiSetup();
  for (const [entity, payload] of [
    ['Booking_Services', { id: '1', Status_EZUS: 'Confirmed', Service_Notes: 'Text' }],
    ['Deals', { id: '1', Status_EZUS: 'Confirmed' }]
  ]) {
    await assert.rejects(f.context.crmUpdateRecord(entity, payload, { simpleServiceStatus: true }), error => error.resultUncertain === false);
  }
  assert.equal(f.writes(), 0);
});

test('lost direct status acknowledgement survives reload and reconciles without another write', async () => {
  const f = apiSetup({ update: async (_, record) => { record.Status_EZUS = 'Confirmed'; throw new Error('Connection lost'); } });
  const payload = { id: '1', Status_EZUS: 'Confirmed' };
  await assert.rejects(f.context.crmUpdateRecord('Booking_Services', payload, { simpleServiceStatus: true }), error => error.resultUncertain === true);
  assert.equal(f.writes(), 1);
  const reload = apiSetup({ storage: f.storage, get: async () => ({ data: [{ ...f.record }] }) });
  const result = await reload.context.crmUpdateRecord('Booking_Services', payload, { simpleServiceStatus: true, reconcileOnly: true });
  assert.equal(result.reconciled, true);
  assert.equal(reload.writes(), 0);
  assert.equal(f.storage.size, 0);
});
test('a stalled write is journaled, survives reload and reconciles without another write', async () => {
  let finish;
  const f = apiSetup({ update: () => new Promise(resolve => { finish = resolve; }) });
  const payload = { id: '1', Status_EZUS: 'Confirmed' };
  await assert.rejects(f.context.crmUpdateRecord('Booking_Services', payload, { timeoutMs: 5 }), e => e.resultUncertain === true);
  assert.equal(f.writes(), 1); assert.equal(f.storage.size, 1);
  const reloaded = apiSetup({ storage: f.storage });
  await assert.rejects(reloaded.context.crmUpdateRecord('Booking_Services', payload), /previous record save is still unconfirmed/);
  assert.equal(reloaded.writes(), 0);
  reloaded.record.Status_EZUS = 'Confirmed'; reloaded.record.Modified_Time = 'v2';
  const expected = { Modified_Time: 'v1' };
  const result = await reloaded.context.crmUpdateRecord('Booking_Services', payload, { expectedRecord: expected });
  assert.equal(result.reconciled, true); assert.equal(expected.Modified_Time, 'v2'); assert.equal(reloaded.writes(), 0);
  finish({ data: [{ code: 'SUCCESS', details: { id: '1', Modified_Time: 'v2' } }] }); await tick();
});
test('late explicit rejection unlocks a timed-out checkpoint; unknown rejection never does', async () => {
  let finish;
  const f = apiSetup({ update: () => new Promise(resolve => { finish = resolve; }) });
  await assert.rejects(f.context.crmUpdateRecord('Booking_Services', { id: '1', Status_EZUS: 'Confirmed' }, { timeoutMs: 5 }));
  finish({ data: [{ code: 'NO_PERMISSION', status: 'error', message: 'Denied' }] }); await tick();
  assert.equal(f.context.crmGetPendingServiceWrite('1'), null);
  const uncertain = apiSetup({ update: async () => { throw new Error('Lost'); } });
  await assert.rejects(uncertain.context.crmUpdateRecord('Booking_Services', { id: '1', Status_EZUS: 'Confirmed' }));
  assert.ok(uncertain.context.crmGetPendingServiceWrite('1'));
});
test('confirmed checkpoint cannot silently authorize a different status', async () => {
  const f = apiSetup();
  f.storage.set('bookingsManager.serviceWrite:1', JSON.stringify({ id: '1', Status_EZUS: 'Confirmed' }));
  f.record.Status_EZUS = 'Confirmed';
  await assert.rejects(f.context.crmUpdateRecord('Booking_Services', { id: '1', Status_EZUS: 'Cancelled' }), e => e.code === 'CRM_VERSION_CONFLICT');
  assert.equal(f.writes(), 0);
});
test('checking a rejected save is read-only even after its checkpoint was removed', async () => {
  const f = apiSetup();
  await assert.rejects(f.context.crmUpdateRecord('Booking_Services', { id: '1', Status_EZUS: 'Confirmed' }, { reconcileOnly: true }), e => e.code === 'CRM_RECOVERY_NOT_SAVED');
  assert.equal(f.writes(), 0);
});
test('technical release timeout cannot hide a confirmed business save; acquire timeout never writes', async () => {
  const context = vm.createContext({ setTimeout, clearTimeout });
  vm.runInContext(extract('record-edit-locks.js', 'createRecordEditLocks'), context);
  let writes = 0;
  const options = { requestTimeoutMs: 5, token: () => 'token', schedule() {}, unschedule() {}, execute: args => args.action === 'release' ? new Promise(() => {}) : Promise.resolve({ success: true, lease_id: 'lease' }) };
  const locks = context.createRecordEditLocks(options);
  assert.equal(await locks.write('Booking_Services', '1', async () => { writes++; return 'saved'; }), 'saved');
  assert.equal(writes, 1);
  const stalled = context.createRecordEditLocks({ ...options, execute: () => new Promise(() => {}) });
  await assert.rejects(stalled.write('Booking_Services', '2', async () => { writes++; }), /did not respond in time/);
  assert.equal(writes, 1);
});
test('an in-flight timed-out write retains its lease until CRM readback confirms it', async () => {
  const f = apiSetup({ update: () => new Promise(() => {}) });
  const context = vm.createContext({ setTimeout, clearTimeout });
  vm.runInContext(extract('record-edit-locks.js', 'createRecordEditLocks'), context);
  const releases = [];
  const locks = context.createRecordEditLocks({ requestTimeoutMs: 5, token: () => 'token', schedule() {}, unschedule() {},
    execute: async args => { if (args.action === 'release') releases.push(args.recordId); return { success: true, lease_id: 'lease' }; } });
  f.context.recordEditLocks = locks;
  await assert.rejects(f.context.crmUpdateRecord('Booking_Services', { id: '1', Status_EZUS: 'Confirmed' }, { timeoutMs: 5 }));
  assert.deepEqual(releases, []);
  await assert.rejects(locks.write('Booking_Services', '1', async () => assert.fail('Must not repeat a pending write')), /previous save is unconfirmed/);
  f.record.Status_EZUS = 'Confirmed'; f.record.Modified_Time = 'v2';
  const confirmed = await f.context.crmUpdateRecord('Booking_Services', { id: '1', Status_EZUS: 'Confirmed' }, { reconcileOnly: true });
  assert.equal(confirmed.reconciled, true); assert.deepEqual(releases.sort(), ['1', 'booking']); assert.equal(f.writes(), 1);
});
function selectionSetup() {
  const releases = [], service = { id: '1', Booking: { id: 'booking' }, Modified_Time: 'v1' };
  const state = { selectedBookingId: 'booking', bookingWorkspaceRequestId: 1, services: [service], stepIndex: {}, serviceEditLeaseId: '1', selectedService: service };
  const context = vm.createContext({ state, elements: {}, MODULES: { bookingServices: 'Booking_Services' },
    recordEditLocks: { release: async (_, id) => { releases.push(id); }, begin: async () => {} },
    crmGetRecord: async () => ({ ...service, Modified_Time: 'v2', Status_EZUS: 'Confirmed' }), crmGetPendingServiceWrite: () => null,
    renderServicesWorkspace() {}, loadServicePaymentStatusOptions() {}, setError() {} });
  vm.runInContext(['selectService', 'selectStep', 'closeServiceDetails'].map(name => extract('services-controller.js', name)).join('\n'), context);
  return { context, state, releases };
}
test('step selection and closing cannot release a saving operation; opening reloads the CRM version', async () => {
  const f = selectionSetup(); f.context.selectStep('step');
  assert.deepEqual(f.releases, []); assert.equal(f.state.serviceEditLeaseId, '');
  await f.context.selectService('1'); assert.equal(f.state.selectedService.Modified_Time, 'v2');
  f.context.closeServiceDetails(); assert.deepEqual(f.releases, []);
});
test('opening a service never acquires an editing reservation and a late read cannot reopen closed details', async () => {
  const f = selectionSetup(); let finish;
  f.state.serviceEditLeaseId = '';
  f.context.recordEditLocks.begin = () => assert.fail('Viewing a service must not acquire a lease');
  f.context.crmGetRecord = () => new Promise(resolve => { finish = () => resolve({ id: '1', Booking: { id: 'booking' } }); });
  const pending = f.context.selectService('1');
  f.context.closeServiceDetails(); finish(); await pending;
  assert.equal(f.state.selectedService, null); assert.equal(f.state.serviceLockLoading, false);
});
test('bulk result carries its confirmed version and supplies the read record to guarded writes', async () => {
  const context = vm.createContext({}); vm.runInContext(read('bulk-service-status.js').replace(/^export /gm, ''), context);
  const storage = new Map(); let seen;
  const record = { id: '1', Booking: { id: 'booking' }, Status_EZUS: 'Old', Modified_Time: 'v1' };
  const progress = [];
  const result = await context.runBulkServiceStatus({ bookingId: 'booking', serviceIds: ['1'], target: 'Confirmed', isCurrent: () => true,
    storage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) },
    read: async () => record, update: async (_, __, baseline) => { seen = baseline; return { code: 'SUCCESS', details: { id: '1', Modified_Time: 'v2' } }; },
    onProgress: operation => progress.push(JSON.stringify(operation)) });
  assert.equal(seen, record); assert.equal(result.rows[0].modifiedTime, 'v2'); assert.ok(progress.length >= 3);
});
test('bulk then individual editing uses the confirmed version instead of repeating a version conflict', async () => {
  const f = apiSetup({ update: async (request, record) => {
    Object.assign(record, request.APIData); record.Modified_Time = record.Modified_Time === 'v1' ? 'v2' : 'v3';
    return { data: [{ code: 'SUCCESS', details: { id: '1', Modified_Time: record.Modified_Time } }] };
  } });
  const service = { ...f.record };
  const state = { selectedBookingId: 'booking', bookingWorkspaceRequestId: 1, currentUserId: 'u', selectedServiceIds: { '1': true }, selectedService: service, services: [service] };
  const elements = { bulkStatusEzus: { value: 'Confirmed' }, fieldStatusEzus: { value: 'Cancelled', dataset: {} }, fieldServiceNotes: { value: '' } };
  const errors = [];
  Object.assign(f.context, { state, elements, MODULES: { bookingServices: 'Booking_Services' },
    showServiceStatusProgress() {}, applyStatusSelectAppearance() {}, showLoading() {}, clearLoading() {}, renderServicePaymentStatus() {}, renderServicesWorkspace() {}, syncBulkStatusActionState() {}, closeBulkActionMenus() {}, playServiceStatusSavedFeedback() {}, setNotice() {}, setError: (_, message) => errors.push(message) });
  vm.runInContext(read('bulk-service-status.js').replace(/^export /gm, '') + '\n' + extract('services-controller.js', 'onApplyBulkStatus') + '\n' + extract('services-controller.js', 'onSaveService'), f.context);
  await f.context.onApplyBulkStatus(); assert.equal(service.Modified_Time, 'v2');
  await f.context.onSaveService({ preventDefault() {} });
  assert.equal(service.Modified_Time, 'v3'); assert.equal(service.Status_EZUS, 'Cancelled'); assert.deepEqual(errors, []);
});
test('an uncertain controller save offers read-only checking and returns controls to idle', async () => {
  const f = apiSetup(); const service = { ...f.record };
  const state = { selectedBookingId: 'booking', selectedService: service };
  const elements = { fieldStatusEzus: { value: 'Confirmed', dataset: {} }, fieldServiceNotes: { value: 'Keep notes' }, saveService: {} };
  const calls = [];
  Object.assign(f.context, { state, elements, MODULES: { bookingServices: 'Booking_Services' },
    crmUpdateRecord: async (_, payload, options) => { calls.push(options); const error = new Error('Unconfirmed'); error.resultUncertain = true; throw error; },
    applyStatusSelectAppearance() {}, showLoading() {}, clearLoading() {}, renderServicePaymentStatus() {}, setError() {} });
  vm.runInContext(extract('services-controller.js', 'onSaveService'), f.context);
  await f.context.onSaveService({ preventDefault() {} });
  assert.equal(state.serviceStatusSaving, false); assert.equal(elements.saveService.textContent, 'Check save');
  assert.equal(elements.fieldServiceNotes.value, 'Keep notes');
  await f.context.onSaveService({ preventDefault() {} }); assert.equal(calls[1].reconcileOnly, true);
});
test('version conflict reloads the baseline, exposes current CRM values and preserves notes for explicit review', async () => {
  const f = apiSetup();
  f.record.Modified_Time = 'v2'; f.record.Status_EZUS = 'Confirmed'; f.record.Service_Notes = 'Remote notes';
  const service = { ...f.record, Modified_Time: 'v1', Status_EZUS: 'Old', Service_Notes: '' };
  const state = { selectedService: service };
  const elements = { fieldStatusEzus: { value: 'Cancelled', dataset: {} }, fieldServiceNotes: { value: 'My notes' }, saveService: {}, serviceSaveReview: {} };
  Object.assign(f.context, { state, elements, MODULES: { bookingServices: 'Booking_Services' },
    applyStatusSelectAppearance() {}, showLoading() {}, clearLoading() {}, renderServicePaymentStatus() {}, setError() {} });
  vm.runInContext(extract('services-controller.js', 'onSaveService'), f.context);
  await f.context.onSaveService({ preventDefault() {} });
  assert.equal(f.writes(), 0); assert.equal(service.Modified_Time, 'v2');
  assert.equal(elements.fieldServiceNotes.value, 'My notes'); assert.equal(state.serviceNoteDrafts['1'], 'My notes');
  assert.equal(elements.fieldStatusEzus.value, 'Cancelled'); assert.match(elements.serviceSaveReview.textContent, /Remote notes/);
  assert.equal(elements.saveService.textContent, 'Save reviewed changes'); assert.equal(state.serviceStatusSaving, false);
});
test('bulk timeouts stop the batch without silently retrying or losing unattempted rows', async () => {
  const context = vm.createContext({}); vm.runInContext(read('bulk-service-status.js').replace(/^export /gm, ''), context);
  let writes = 0;
  const result = await context.runBulkServiceStatus({ bookingId: 'booking', serviceIds: ['1', '2'], target: 'Confirmed', isCurrent: () => true,
    storage: { getItem: () => null, setItem() {} }, read: async id => ({ id, Booking: { id: 'booking' }, Status_EZUS: 'Old' }),
    update: async () => { writes++; const error = new Error('Timeout'); error.code = 'CRM_REQUEST_TIMEOUT'; error.resultUncertain = true; throw error; } });
  assert.equal(writes, 1); assert.equal(result.rows[0].status, 'uncertain'); assert.equal(result.rows[1].status, 'pending');
});
test('service save tolerates changes in other CRM fields while checking every submitted field', async () => {
  const f = apiSetup();
  const expected = { ...f.record }; f.record.Modified_Time = 'v2'; f.record.Service_Notes = 'Another user changed notes';
  await f.context.crmUpdateRecord('Booking_Services', { id: '1', Status_EZUS: 'Confirmed' }, { expectedRecord: expected });
  assert.equal(f.writes(), 1);
  const second = apiSetup(); const old = { ...second.record }; second.record.Status_EZUS = 'Changed by someone else';
  await assert.rejects(second.context.crmUpdateRecord('Booking_Services', { id: '1', Status_EZUS: 'Confirmed' }, { expectedRecord: old }), error => error.code === 'CRM_VERSION_CONFLICT');
  assert.equal(second.writes(), 0);
});
test('service navigation preserves draft notes without reserving either record', async () => {
  const f = selectionSetup(); let acquired = 0;
  f.state.services.push({ id: '2', Booking: { id: 'booking' }, Service_Notes: '', Modified_Time: 'v1' });
  f.context.elements.fieldServiceNotes = { value: 'Unfinished notes' };
  f.context.recordEditLocks.begin = async () => { acquired++; };
  f.context.crmGetRecord = async (_, id) => ({ id, Booking: { id: 'booking' }, Service_Notes: '', Modified_Time: 'v1' });
  await f.context.selectService('2');
  assert.equal(f.state.selectedService.id, '2'); assert.equal(f.state.serviceNoteDrafts['1'], 'Unfinished notes');
  assert.equal(acquired, 0);
});
