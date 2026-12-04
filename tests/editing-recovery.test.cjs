const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const read = name => fs.readFileSync(require('node:path').join(__dirname, '../app/js', name + '.js'), 'utf8')
  .replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, '');
const copy = value => JSON.parse(JSON.stringify(value));

// Protocol model only. It is NOT a fixture of published Deluge source and does
// not establish deployed behavior. Both simulated windows share server state.
function server() {
  const records = new Map([
    ['Deals:10', { id: '10', Modified_Time: 'v1', Name: 'Booking A', Note: 'original' }],
    ['Deals:20', { id: '20', Modified_Time: 'v1', Name: 'Booking B', Note: '' }],
    ['Booking_Services:11', { id: '11', Booking: { id: '10' }, Modified_Time: 'v1', Service_Notes: '', Status_EZUS: 'Old' }],
    ['Booking_Services:21', { id: '21', Booking: { id: '20' }, Modified_Time: 'v1', Service_Notes: '', Status_EZUS: 'Old' }]
  ]);
  const leases = new Map(), operations = new Map(), calls = [], writes = [];
  let now = 0, sequence = 0;
  let writeHook;
  return { records, leases, operations, calls, writes, expire() { now += 91000; },
    setWriteHook(hook) { writeHook = hook; },
    async update(request) {
      writes.push(copy(request));
      if (writeHook) return writeHook(request);
      const row = records.get(request.Entity + ':' + request.APIData.id);
      Object.assign(row, request.APIData, { Modified_Time: 'v' + (++sequence + 1) });
      return { data: [{ code: 'SUCCESS', details: { id: row.id, Modified_Time: row.Modified_Time } }] };
    },
    async execute(name, config) {
      const args = JSON.parse(config.arguments); calls.push([name, copy(args)]);
      if (args.action === 'widget_operation') {
        const operation = JSON.parse(args.requestBody);
        if (operation.operation === 'widget_workflowrecovery') {
          const request = JSON.parse(operation.requestBody);
          if (request.action === 'status') return { success: true, error: false, operations: operations.get(request.bookingId) || [] };
          return { error: false, completed: true, operation_id: request.operationId };
        }
      }
      if (name !== 'widget_recordlease') return { success: true };
      const key = args.moduleApiName + ':' + args.recordId;
      let lease = leases.get(key);
      if (args.action === 'acquire_active') {
        if (lease && lease.until <= now) { leases.delete(key); lease = null; }
        if (lease && lease.token !== args.leaseToken) return { success: false, locked: true, holder: 'Another user', message: 'Another session is editing this record' };
        if (!lease) { lease = { id: String(++sequence), token: args.leaseToken, until: now + 90000 }; leases.set(key, lease); }
      } else {
        if (!lease || lease.token !== args.leaseToken || lease.id !== args.leaseId) return { success: false, message: 'This lock belongs to another session' };
        if (args.action === 'release') { leases.delete(key); return { success: true }; }
        if (lease.until <= now) return { success: false, message: 'Lease expired' };
        lease.until = now + 90000;
      }
      return { success: true, lease_id: lease.id, lease_until: lease.until };
    }
  };
}
let uuid = 0;
function client(s) {
  const events = {};
  const CRM = { FUNCTIONS: { execute: s.execute.bind(s) }, API: {
    getRecord: async ({ Entity, RecordID }) => ({ data: [copy(s.records.get(Entity + ':' + RecordID))] }),
    updateRecord: s.update.bind(s)
  } };
  const context = vm.createContext({ window: { ZOHO: { CRM } }, ZOHO: { CRM },
    setTimeout, clearTimeout, crypto: { randomUUID: () => '00000000-0000-4000-8000-' + String(++uuid).padStart(12, '0') },
    addEventListener: (name, callback) => { events[name] = callback; },
    extractRecords: response => response.data || []
  });
  for (const file of ['record-edit-locks', 'workflow-operation-api', 'api', 'communication-edit-merge']) vm.runInContext(read(file), context);
  vm.runInContext('this.locks = recordEditLocks;', context);
  return { context, locks: context.locks, events };
}
const tick = () => new Promise(resolve => setImmediate(resolve));

test('different bookings save while another booking is reserved; service and sync share their exact parent', async () => {
  const s = server(), a = client(s), b = client(s);
  await a.locks.begin('Deals', '10');
  await b.context.crmUpdateRecord('Booking_Services', { id: '21', Status_EZUS: 'Confirmed' }, { expectedRecord: copy(s.records.get('Booking_Services:21')) });
  await assert.rejects(b.context.crmUpdateRecord('Booking_Services', { id: '11', Status_EZUS: 'Confirmed' }), /Another session/);
  assert.equal(s.writes.length, 1); assert.equal(s.writes[0].APIData.id, '21');
  await a.locks.release('Deals', '10');
});

test('two windows merge independent fields; only changed fields are submitted and same-field conflict preserves input', async () => {
  const s = server(), a = client(s), b = client(s);
  const initial = copy(s.records.get('Deals:10'));
  await a.context.crmUpdateRecord('Deals', { id: '10', Name: 'New name', Note: 'original' }, { expectedRecord: copy(initial) });
  await b.context.crmUpdateRecord('Deals', { id: '10', Note: 'My note' }, { expectedRecord: copy(initial) });
  assert.deepEqual(Object.keys(s.writes[0].APIData), ['id', 'Name']);
  assert.equal(s.records.get('Deals:10').Name, 'New name');
  const draft = { id: '10', Note: 'Keep this text' };
  await assert.rejects(a.context.crmUpdateRecord('Deals', draft, { expectedRecord: initial }), error => error.code === 'CRM_VERSION_CONFLICT');
  assert.equal(draft.Note, 'Keep this text'); assert.equal(s.writes.length, 2); assert.equal(s.leases.size, 0);
});

test('server journal blocks service changes for pending full/service syncs, but not unrelated traveler sync', async () => {
  for (const kind of ['sync_full', 'sync_services', 'sync_project_services']) {
    const s = server(), c = client(s);
    s.operations.set('10', [{ operation_id: '99', kind, may_be_running: false, can_resume: true }]);
    await assert.rejects(c.context.crmUpdateRecord('Booking_Services', { id: '11', Status_EZUS: 'Confirmed' }), error => error.code === 'BOOKING_OPERATION_PENDING');
    assert.equal(s.writes.length, 0); assert.equal(s.leases.size, 0);
  }
  const s = server(), c = client(s);
  s.operations.set('10', [{ operation_id: '99', kind: 'sync_travelers', may_be_running: false }]);
  await c.context.crmUpdateRecord('Booking_Services', { id: '11', Status_EZUS: 'Confirmed' });
  assert.equal(s.writes.length, 1);
});

test('a deliberate Sync delegates concurrency to the direct import without reading legacy recovery status', async () => {
  const s = server(), c = client(s);
  s.operations.set('10', [{ operation_id: '99', kind: 'sync_full', needs_review: true }]);
  await c.context.executeSimpleSync(c.context.ZOHO.CRM, 'syncprojectfromezus', { bookingId: '10' });
  assert.equal(s.calls.length, 1);
  assert.equal(s.calls[0][0], 'syncprojectfromezus');
});

test('server-scoped recovery permits service editing after its service work is confirmed', async () => {
  for (const operation of [
    { kind: 'sync_full', blocking_resources: ['project_link'] },
    { kind: 'booking_won_followup', obsolete: true, blocking_resources: [] },
    { kind: 'auto_assignment', needs_review: true, blocking_resources: [] },
    { kind: 'project_preparation', blocking_resources: ['project', 'project_link'] }
  ]) {
    const s = server(), c = client(s);
    s.operations.set('10', [{ operation_id: '99', resource_policy_version: 1, ...operation }]);
    await c.context.crmUpdateRecord('Booking_Services', { id: '11', Service_Notes: 'Keep working' });
    assert.equal(s.writes.length, 1);
    assert.equal(s.leases.size, 0);
  }
});

test('uncertain services and invalid scope metadata cannot release a service reservation', async () => {
  for (const operation of [
    { resource_policy_version: 1, blocking_resources: ['services'], needs_review: true },
    { resource_policy_version: 2, blocking_resources: [] },
    { resource_policy_version: 1, blocking_resources: ['unrecognized'] },
    { resource_policy_version: 1, blocking_resources: null }
  ]) {
    const s = server(), c = client(s);
    s.operations.set('10', [{ operation_id: '99', kind: 'sync_full', ...operation }]);
    await assert.rejects(c.context.crmUpdateRecord('Booking_Services', { id: '11', Service_Notes: 'Draft' }),
      error => error.code === 'BOOKING_OPERATION_PENDING');
    assert.equal(s.writes.length, 0);
  }
});

test('closed tab relies on expiry; a late release and renewal cannot affect a replacement owner', async () => {
  const s = server(), old = client(s), next = client(s);
  await old.locks.begin('Deals', '10');
  // Browser is gone: no close notification is delivered.
  s.expire(); await next.locks.begin('Deals', '10');
  const replacement = s.leases.get('Deals:10').token;
  await assert.rejects(old.locks.check('Deals', '10'));
  await assert.rejects(old.locks.release('Deals', '10'));
  assert.equal(s.leases.get('Deals:10').token, replacement);
  await next.locks.release('Deals', '10');
});

test('closing the page during a save cannot release its reservation or authorize duplicate writes', async () => {
  const s = server(), c = client(s); let finish;
  const pending = c.locks.write('Deals', '10', () => new Promise(resolve => { finish = resolve; }));
  await tick(); c.events.pagehide({ persisted: false }); await tick();
  assert.equal(s.leases.size, 1);
  await assert.rejects(c.locks.write('Deals', '10', () => assert.fail('duplicate')), /already being saved/);
  finish(); await pending; assert.equal(s.leases.size, 0);
});

test('late send response remains attached to its timeout; no second guarded send is possible meanwhile', async () => {
  const s = server(), c = client(s); let finish;
  const request = new Promise(resolve => { finish = resolve; });
  await assert.rejects(c.locks.write('Communications', '50', () => c.context.boundedCrmRequest(request, 5, true)), error => error.resultUncertain && error.pendingRequest === request);
  await assert.rejects(c.locks.write('Communications', '50', () => assert.fail('duplicate')), /previous save is unconfirmed/);
  finish({ success: true }); await tick(); await tick(); assert.equal(s.leases.size, 0);
});

test('unknown operation status fails closed before service mutation and keeps the draft', async () => {
  const s = server(); s.execute = async () => { throw new Error('Connection interrupted'); };
  const c = client(s), draft = { id: '11', Service_Notes: 'Keep me' };
  await assert.rejects(c.context.crmUpdateRecord('Booking_Services', draft));
  assert.equal(draft.Service_Notes, 'Keep me'); assert.equal(s.writes.length, 0);
});

test('communication merge preserves independently changed subject and rejects a content conflict', () => {
  const c = client(server()).context;
  const initial = { email_from: 'a', email_to: 'b', email_cc: '', email_subject: 'Before', email_content: 'Before' };
  const result = c.mergeCommunicationChanges(initial, { ...initial, email_content: 'Mine' }, { ...initial, email_subject: 'Theirs' });
  assert.equal(result.fields.email_subject, 'Theirs'); assert.equal(result.fields.email_content, 'Mine');
  assert.throws(() => c.mergeCommunicationChanges(initial, { ...initial, email_content: 'Mine' }, { ...initial, email_content: 'Theirs' }), error => error.code === 'CRM_VERSION_CONFLICT');
});

test('invalid record identities fail locally before acquiring or writing any resource', async () => {
  const s = server(), c = client(s);
  for (const id of [null, undefined, '', 'undefined']) await assert.rejects(c.locks.write('Deals', id, () => assert.fail('write')));
  assert.equal(s.calls.length, 0);
});

test('a non-service write with a lost acknowledgement is reconciled without another update or workflow', async () => {
  const s = server(), c = client(s); let finish;
  s.setWriteHook(request => new Promise(resolve => { finish = () => {
    Object.assign(s.records.get('Deals:10'), request.APIData);
    resolve({ data: [{ code: 'SUCCESS', details: { id: '10', Modified_Time: 'v2' } }] });
  }; }));
  const draft = { id: '10', Note: 'Submitted' };
  await assert.rejects(c.context.crmUpdateRecord('Deals', draft, { timeoutMs: 5 }), error => error.resultUncertain);
  await assert.rejects(c.context.crmUpdateRecord('Deals', draft), /unconfirmed/);
  assert.equal(s.writes.length, 1);
  finish(); await tick();
  const result = await c.context.crmUpdateRecord('Deals', draft, { reconcileOnly: true });
  assert.equal(result.reconciled, true); assert.equal(s.writes.length, 1); assert.equal(s.leases.size, 0);
});

test('real communication helper checks inside the short reservation and preserves the other users field', async () => {
  const s = server(), c = client(s), initial = {
    email_from: 'a', email_to: 'b', email_cc: '', email_subject: 'Before', email_content: 'Before'
  };
  const controller = read('booking-controller');
  for (const name of ['captureCommunicationBaseline', 'saveCommunicationDraftChanges']) {
    const start = controller.search(new RegExp('^(?:async )?function ' + name + '\\(', 'm'));
    vm.runInContext(controller.slice(start, controller.indexOf('\n}', start) + 2), c.context);
  }
  c.context.state = { selectedBookingId: '10' };
  c.context.getCommunicationEditorFields = record => record.fields;
  const record = { communication_id: '50', draft_id: '51', fields: copy(initial) };
  c.context.captureCommunicationBaseline(record, 'content');
  c.context.loadBookingMailRecordsFromFunction = async () => {
    assert.ok(s.leases.has('Communications:50'));
    return [{ ...record, fields: { ...initial, email_subject: 'Other user' } }];
  };
  await c.context.saveCommunicationDraftChanges(record, { communicationId: '50', draftId: '51', ...initial, email_content: 'Mine' }, 'content');
  const args = s.calls.find(([name]) => name === 'comm_updatecommunicationdraft')[1];
  assert.equal(args.email_subject, 'Other user'); assert.equal(args.email_content, 'Mine');
  assert.equal(s.leases.size, 0);
});

test('recovery availability does not leave a fresh idle reservation renewing indefinitely', async () => {
  const s = server(), c = client(s); let target;
  const context = vm.createContext({});
  vm.runInContext(read('record-edit-locks'), context);
  const locks = context.createRecordEditLocks({ execute: args => s.execute('widget_recordlease', { arguments: JSON.stringify(args) }),
    token: () => 'own-token', onLost: (_, detail) => { target = detail; } });
  await locks.begin('Deals', '10'); s.expire();
  await assert.rejects(locks.check('Deals', '10'));
  assert.equal((await target.resumeEditing()).available, true);
  assert.equal(s.leases.size, 0);
});

test('a stale recovery cannot resolve an uncertain reservation owned by another write group', async () => {
  const s = server(), c = client(s), oldOwner = {}, currentOwner = {};
  const unknown = new Error('Outcome unknown'); unknown.resultUncertain = true;
  await assert.rejects(c.locks.write('Deals', '10', async () => { throw unknown; }, { owner: currentOwner }));
  await c.locks.resolvePendingWrite('Deals', '10', oldOwner);
  await assert.rejects(c.locks.begin('Deals', '10'), /previous save is unconfirmed/);
  assert.ok(s.leases.has('Deals:10'));
  await c.locks.resolvePendingWrite('Deals', '10', currentOwner);
  assert.equal(s.leases.size, 0);
});

test('an old late rejection cannot clear a newer attempt with an identical payload', async () => {
  const s = server(), c = client(s), replies = [];
  s.setWriteHook(() => new Promise(resolve => replies.push(resolve)));
  const payload = { id: '10', Note: 'Submitted' };
  await assert.rejects(c.context.crmUpdateRecord('Deals', payload, { timeoutMs: 5 }));
  s.records.get('Deals:10').Note = 'Submitted';
  await c.context.crmUpdateRecord('Deals', payload, { reconcileOnly: true });
  s.records.get('Deals:10').Note = 'Changed later';
  await assert.rejects(c.context.crmUpdateRecord('Deals', payload, { timeoutMs: 5 }));
  replies[0]({ data: [{ status: 'error', code: 'INVALID_DATA', message: 'Old attempt rejected' }] });
  await tick(); await tick();
  await assert.rejects(c.context.crmUpdateRecord('Deals', payload), /still unconfirmed/);
  assert.equal(s.writes.length, 2);
  replies[1]({ data: [{ status: 'error', code: 'INVALID_DATA', message: 'New attempt rejected' }] });
  await tick(); await tick(); assert.equal(s.leases.size, 0);
});
