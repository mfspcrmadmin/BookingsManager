const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('app/js/booking-controller.js', 'utf8').replace(/\r\n/g, '\n');
const start = source.indexOf('async function loadBookingWorkspace(');
const workspace = source.slice(start, source.indexOf('\nasync function onWorkspaceActionClick', start));
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function fixture() {
  const services = deferred(), steps = deferred(), calls = [], errors = [];
  const oldBooking = { id: 'one', Deal_Name: 'Before' };
  const state = { selectedBookingId: 'one', selectedBooking: oldBooking, services: [{ id: 'old-service' }], steps: [{ id: 'old-step' }], activeTab: 'services' };
  const noop = () => {};
  const context = vm.createContext({ state, elements: { bookingSearch: {} }, MODULES: { bookings: 'Deals' },
    updateBookingQueueRecord: require('./helpers/booking-queue-record.cjs'),
    automaticNotifications: { reset: noop }, bookingTasks: { reset: noop, ensure: noop }, bookingDocuments: { reset: noop, sync: noop },
    canLeaveBookingWorkspace: () => true,
    crmGetRecord: async () => ({ id: 'one', Deal_Name: 'After' }), loadBookingBlueprintForBooking: async () => ({}),
    loadBookingServicesForBooking: () => { calls.push('services'); return services.promise; },
    loadBookingStepsForBooking: () => { calls.push('steps'); return steps.promise; },
    buildBookingLabel: booking => booking.Deal_Name,
    setError: (_, message) => errors.push(message),
    assertEzusSyncEditsSaved() { if (state.unsaved) throw new Error('Unsaved edits'); },
    ...Object.fromEntries(['showLoading', 'clearLoading', 'renderBookingWorkspace', 'indexSteps', 'resetServiceFilters', 'resetTravelersState',
      'renderBookingSummary', 'ensureDeskTicketLoaded', 'applyServiceFilter', 'renderSelectionPanel', 'renderEmailsPanel',
      'renderTravelersWorkspace', 'renderBookingBrowserPanel', 'renderPaymentsWorkspace', 'ensureActiveCreatorReports', 'setNotice'].map(name => [name, noop]))
  });
  vm.runInContext(workspace, context);
  state.bookings = [oldBooking];
  return { context, state, oldBooking, calls, errors, services, steps,
    run: options => context.loadBookingWorkspace('one', { parallelRelatedReads: true, protectPendingEdits: true, throwOnError: true, ...options }) };
}

test('post-sync refresh starts both reads and waits for both before replacing data', async () => {
  const f = fixture(), pending = f.run();
  await new Promise(setImmediate);
  assert.deepEqual(f.calls, ['services', 'steps']);
  f.steps.resolve([{ id: 'new-step' }]); await new Promise(setImmediate);
  assert.equal(f.state.selectedBooking, f.oldBooking);
  assert.equal(f.state.bookings[0], f.oldBooking);
  assert.equal(f.state.services[0].id, 'old-service');
  f.services.resolve([{ id: 'new-service' }]); await pending;
  assert.equal(f.state.selectedBooking.Deal_Name, 'After');
  assert.equal(f.state.bookings[0].Deal_Name, 'After');
  assert.equal(f.state.steps[0].id, 'new-step');
  assert.equal(f.state.services[0].id, 'new-service');
  assert.deepEqual(f.errors, []);
});

test('ordinary booking loads retain their existing sequential reads', async () => {
  const f = fixture(), pending = f.run({ parallelRelatedReads: false });
  await new Promise(setImmediate);
  assert.deepEqual(f.calls, ['services']);
  f.services.resolve([]); await new Promise(setImmediate);
  assert.deepEqual(f.calls, ['services', 'steps']);
  f.steps.resolve([]); await pending;
  assert.deepEqual(f.errors, []);
});

test('a failed parallel read leaves the previous workspace intact', async () => {
  const f = fixture(), pending = f.run();
  const rejected = assert.rejects(pending, /Read failed/);
  await new Promise(setImmediate);
  f.steps.reject(new Error('Read failed')); await rejected;
  f.services.resolve([{ id: 'partial-result' }]); await new Promise(setImmediate);
  assert.equal(f.state.selectedBooking, f.oldBooking);
  assert.equal(f.state.services[0].id, 'old-service');
  assert.equal(f.state.steps[0].id, 'old-step');
  assert.equal(f.errors.length, 1);
});

test('late parallel responses cannot overwrite another booking or newly unsaved edits', async () => {
  for (const changedBooking of [true, false]) {
    const f = fixture(), pending = f.run();
    const rejected = changedBooking ? pending : assert.rejects(pending, /Unsaved edits/);
    await new Promise(setImmediate);
    if (changedBooking) {
      f.state.bookingWorkspaceRequestId++;
      f.state.selectedBookingId = 'two'; f.state.selectedBooking = { id: 'two' };
    } else f.state.unsaved = true;
    f.services.resolve([{ id: 'late-service' }]); f.steps.resolve([{ id: 'late-step' }]);
    await rejected;
    assert.equal(f.state.selectedBooking.id, changedBooking ? 'two' : 'one');
    assert.equal(f.state.services[0].id, 'old-service');
    assert.equal(f.state.steps[0].id, 'old-step');
  }
});
