const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../app/js/booking-controller.js'), 'utf8');
function fn(name) {
  const start = source.search(new RegExp('^(?:async )?function ' + name + '\\(', 'm'));
  assert.ok(start >= 0, name);
  const rest = source.slice(start), end = /\r?\n}/.exec(rest);
  return rest.slice(0, end.index + end[0].length);
}
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const metadata = (id = '10') => ({ id, communication_id: id, content_loaded: false, from: 'agent@example.com', subject: 'Subject', communication_status: 'Draft' });
const detail = (id = '10') => ({ ...metadata(id), content_loaded: true, draft_id: '900' + id, content: '<p>Full HTML</p>', services: [], service_ids: [], service_links_valid: true, send_blocked: false });
const userRow = (id = '10', extra = {}) => ({ id, Booking: { id: '123' }, Execution_Mode: null, ...extra });
function fixture() {
  const calls = [], renders = [];
  const state = { selectedBookingId: '123', bookingWorkspaceRequestId: 1, bookingEmailsRequestId: 1, emailDrafts: [metadata()], selectedDraftRecordId: '10', mailContentByKey: {} };
  const c = vm.createContext({
    state, elements: {},
    crmExecuteFunction: async (name, args) => { calls.push(['execute', name, args]); return { communications: args.loadMode === 'list' ? [metadata()] : [detail()] }; },
    crmGetRecord: async (module, id) => { calls.push(['get', module, id]); return userRow(id); },
    loadBookingCommunications: async id => { calls.push(['search', id]); return [userRow()]; },
    extractFunctionPayload: value => value,
    getFunctionPayloadErrorDetails: value => value?.success === false ? value : null,
    buildFunctionPayloadError: value => new Error(value.message),
    extractMailRecordsFromPayload: value => value.communications,
    buildEmailLoadErrorMessage: error => error.message,
    getMailCacheKey: (tab, id) => tab + '::' + id,
    findMailRecordById: (rows, _, id) => rows.find(row => row.id === id),
    renderEmailsPanel: () => renders.push({ loading: state.mailViewerLoadingKey, ids: state.emailDrafts.map(row => row.id) }),
    refreshCommunicationServices: async () => {},
    verifyMailCommunications: async records => records
  });
  const notifications = fs.readFileSync(require.resolve('../app/js/automatic-notifications.js'), 'utf8').replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, '');
  vm.runInContext(notifications, c);
  // Keep the real security checks; only stub the paginated SDK transport here.
  c.loadBookingCommunications = async id => { calls.push(['search', id]); return [userRow()]; };
  vm.runInContext(['ensureBookingEmailsLoaded', 'loadBookingMailRecordsFromFunction', 'ensureSelectedMailContentLoaded', 'getSelectedCommunicationRecord', 'sendCommunicationOnce'].map(fn).join('\n'), c);
  return { c, state, calls, renders };
}

test('light list starts CRM metadata and user verification together without reading native drafts', async () => {
  const { c, calls } = fixture(), remote = deferred(), access = deferred();
  c.crmExecuteFunction = async (_, args) => { calls.push(['metadata', args]); return remote.promise; };
  c.loadBookingCommunications = async () => { calls.push(['access']); return access.promise; };
  const reading = c.loadBookingMailRecordsFromFunction('123', 'drafts', { loadMode: 'list' });
  assert.equal(calls.length, 2);
  assert.equal(calls[0][1].loadMode, 'list');
  remote.resolve({ communications: [metadata()] }); access.resolve([userRow()]);
  const rows = await reading;
  assert.equal(rows[0].content, undefined);
  assert.equal(rows[0].content_loaded, false);
  assert.equal(calls.some(call => call[0] === 'get'), false);
});

test('concurrent list entry points share one request and return the cached list on reopening', async () => {
  const { c, state } = fixture(), pending = deferred(); let count = 0;
  state.selectedDraftRecordId = '';
  c.loadBookingMailRecordsFromFunction = async (_, __, options) => { count++; assert.equal(options.loadMode, 'list'); return pending.promise; };
  const first = c.ensureBookingEmailsLoaded(), second = c.ensureBookingEmailsLoaded();
  assert.equal(count, 1);
  pending.resolve([metadata()]); await Promise.all([first, second]);
  await c.ensureBookingEmailsLoaded();
  assert.equal(count, 1); assert.equal(state.emailsLoading, false);
});

test('opening a draft checks current-user access before reading only that communication', async () => {
  const { c, state, calls } = fixture();
  assert.equal(c.getSelectedCommunicationRecord(), null);
  await c.ensureSelectedMailContentLoaded('drafts', '10');
  assert.deepEqual(calls.map(call => call[0]), ['get', 'execute']);
  assert.equal(calls[1][2].loadMode, 'detail');
  assert.equal(calls[1][2].communicationId, '10');
  assert.equal(state.selectedDraftRecordId, '10');
  assert.equal(state.emailDrafts[0].id, '10');
  assert.equal(c.getSelectedCommunicationRecord().draft_id, '90010');
  assert.equal(state.mailContentByKey['drafts::10'].content, '<p>Full HTML</p>');
});

test('concurrent opens share the detail read and revisiting uses the full cached record', async () => {
  const { c, state } = fixture(), pending = deferred(); let count = 0;
  c.loadBookingMailRecordsFromFunction = async () => { count++; return pending.promise; };
  const first = c.ensureSelectedMailContentLoaded('drafts', '10'), second = c.ensureSelectedMailContentLoaded('drafts', '10');
  assert.equal(count, 1); assert.equal(state.mailViewerLoadingKey, 'drafts::10');
  pending.resolve([detail()]); await Promise.all([first, second]);
  await c.ensureSelectedMailContentLoaded('drafts', '10');
  assert.equal(count, 1); assert.equal(state.mailViewerLoadingKey, '');
});

for (const [label, value] of [
  ['foreign booking', userRow('10', { Booking: { id: '456' } })],
  ['wrong identity', userRow('20')],
  ['automatic communication', userRow('10', { Execution_Mode: 'Automatic' })],
  ['missing field permission', { id: '10', Booking: { id: '123' } }]
]) test('detail refuses ' + label + ' before any integration read', async () => {
  const { c, calls } = fixture(); c.crmGetRecord = async () => value;
  await assert.rejects(c.loadBookingMailRecordsFromFunction('123', 'drafts', { loadMode: 'detail', communicationId: '10' }), /access/);
  assert.equal(calls.length, 0);
});

test('unindexed list records still use direct SDK verification and cannot bypass access', async () => {
  const { c, calls } = fixture(); c.loadBookingCommunications = async () => [];
  assert.equal((await c.loadBookingMailRecordsFromFunction('123', 'drafts', { loadMode: 'list' })).length, 1);
  assert.equal(calls.filter(call => call[0] === 'get').length, 1);
  c.crmGetRecord = async () => { throw new Error('denied'); };
  await assert.rejects(c.loadBookingMailRecordsFromFunction('123', 'drafts', { loadMode: 'list' }), /denied/);
});

test('mismatched detail response fails closed and an unsuccessful preview can be retried', async () => {
  const { c, state } = fixture();
  c.crmExecuteFunction = async () => ({ communications: [detail('20')] });
  await c.ensureSelectedMailContentLoaded('drafts', '10');
  assert.equal(state.mailContentByKey['drafts::10'], undefined);
  assert.equal(state.mailViewerErrorKey, 'drafts::10');
  assert.equal(state.mailViewerLoadingKey, '');
  c.crmExecuteFunction = async () => ({ communications: [detail()] });
  await c.ensureSelectedMailContentLoaded('drafts', '10');
  assert.equal(state.mailViewerError, '');
  assert.equal(state.mailContentByKey['drafts::10'].draft_id, '90010');
});

test('late detail cannot populate another workspace or overwrite a forced refresh', async () => {
  for (const changed of ['booking', 'workspace', 'refresh']) {
    const { c, state } = fixture(), old = deferred();
    c.loadBookingMailRecordsFromFunction = async () => old.promise;
    const reading = c.ensureSelectedMailContentLoaded('drafts', '10');
    if (changed === 'booking') state.selectedBookingId = '456';
    else if (changed === 'workspace') state.bookingWorkspaceRequestId++;
    else {
      state.selectedDraftRecordId = '';
      c.loadBookingMailRecordsFromFunction = async () => [metadata('20')];
      await c.ensureBookingEmailsLoaded(true);
    }
    old.resolve([detail()]); await reading;
    assert.equal(state.mailContentByKey['drafts::10'], undefined, changed);
    if (changed === 'refresh') assert.equal(state.emailDrafts[0].id, '20');
  }
});

test('forced refresh invalidates body cache, retains selection and reloads only the selected body', async () => {
  const { c, state } = fixture(); const modes = [];
  await c.ensureSelectedMailContentLoaded('drafts', '10');
  state.draftEmailsLoaded = true;
  c.loadBookingMailRecordsFromFunction = async (_, __, options) => { modes.push(options.loadMode); return options.loadMode === 'list' ? [metadata(), metadata('20')] : [{ ...detail(), content: '<p>New HTML</p>' }]; };
  await c.ensureBookingEmailsLoaded(true);
  assert.deepEqual(modes, ['list', 'detail']);
  assert.equal(state.selectedDraftRecordId, '10');
  assert.equal(state.mailContentByKey['drafts::10'].content, '<p>New HTML</p>');
  assert.equal(state.emailDrafts[1].content, undefined);
});

test('metadata-only batch sending resolves the native draft ID and verifies service links first', async () => {
  const { c, calls, state } = fixture();
  c.loadBookingMailRecordsFromFunction = async () => [detail()];
  c.crmExecuteFunction = async (_, args) => { calls.push(args); return { success: true, delivery_status: 'sent' }; };
  await c.sendCommunicationOnce({ communicationId: '10', draftId: '10', fromEmail: 'agent@example.com' });
  assert.equal(calls.length, 1); assert.equal(calls[0].draftId, '90010');
  assert.equal(state.communicationSendAttempts['10'], 'sent');
});

for (const [label, patch] of [
  ['damaged links', { service_links_valid: false, send_blocked: true }],
  ['unconfirmed links', { service_links_valid: undefined }],
  ['missing draft', { draft_id: '' }],
  ['already sent', { communication_status: 'Sent' }],
  ['changed sender', { from: 'someone@example.com' }]
]) test('metadata-only send stops on ' + label + ' without invoking send', async () => {
  const { c, calls } = fixture(); c.loadBookingMailRecordsFromFunction = async () => [{ ...detail(), ...patch }];
  await assert.rejects(c.sendCommunicationOnce({ communicationId: '10', draftId: '10', fromEmail: 'agent@example.com' }));
  assert.equal(calls.length, 0);
});

test('simultaneous metadata-only sends cannot both cross the send boundary', async () => {
  const { c, calls } = fixture(), pending = deferred();
  c.loadBookingMailRecordsFromFunction = async () => pending.promise;
  c.crmExecuteFunction = async (_, args) => { calls.push(args); return { success: true, delivery_status: 'sent' }; };
  const args = { communicationId: '10', draftId: '10', fromEmail: 'agent@example.com' };
  const first = c.sendCommunicationOnce(args), second = c.sendCommunicationOnce(args);
  pending.resolve([detail()]);
  const result = await Promise.allSettled([first, second]);
  assert.equal(result.filter(row => row.status === 'fulfilled').length, 1);
  assert.equal(calls.length, 1);
});

test('metadata preview hides editing and send actions until detail is available, including read errors', () => {
  const renderSource = fs.readFileSync(require.resolve('../app/js/render.js'), 'utf8');
  const start = renderSource.indexOf('export function renderEmailsPanel(');
  const rest = renderSource.slice(start).replace(/^export /, '');
  const end = /\r?\n}/.exec(rest);
  for (const failed of [false, true]) {
    const nodes = {};
    const elements = new Proxy(nodes, { get: (target, key) => target[key] ||= { classList: { toggle() {} } } });
    const state = { selectedBooking: { id: '123' }, selectedBookingId: '123', selectedDraftRecordId: '10', emailDrafts: [metadata()], mailContentByKey: {}, mailViewerErrorKey: failed ? 'drafts::10' : '', mailViewerError: failed ? 'Could not verify the draft' : '' };
    const c = vm.createContext({
      compareMailRecordsByMostRecent: () => 0, getMailRecordId: row => row.id,
      getValidatedSelectedMailRecordId: s => s.selectedDraftRecordId,
      getMailRecordById: rows => rows[0], buildMailCacheKey: (tab, id) => tab + '::' + id,
      renderMailList: () => 'Metadata list', buildMailViewerMarkup: () => '', escapeHtml: text => text
    });
    vm.runInContext(rest.slice(0, end.index + end[0].length), c);
    c.renderEmailsPanel(elements, state);
    assert.equal(nodes.mailViewerActions.hidden, true);
    assert.equal(nodes.mailViewerContent.hidden, true);
    if (failed) assert.equal(nodes.mailViewerEmpty.textContent, 'Could not verify the draft');
    else assert.match(nodes.mailViewerEmpty.innerHTML, /table-loading-indicator/);
  }
});

test('editing recovery follows the stable list ID after native draft content loads', () => {
  const main = fs.readFileSync(require.resolve('../app/js/main.js'), 'utf8');
  const start = main.indexOf('configureEditingRecovery(()');
  const code = main.slice(start, main.indexOf('\n});', start) + 4);
  const state = { selectedDraftRecordId: '10', emailDrafts: [detail()] };
  let applies;
  vm.runInNewContext(code, { state, configureEditingRecovery: (_, predicate) => { applies = predicate; } });
  assert.equal(applies({ module: 'Communications', id: '10' }), true);
  state.selectedDraftRecordId = '20';
  assert.equal(applies({ module: 'Communications', id: '10' }), false);
  state.emailDrafts[0].id = '90010'; state.selectedDraftRecordId = '90010';
  assert.equal(applies({ module: 'Communications', id: '10' }), true);
});
