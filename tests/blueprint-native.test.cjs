const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('app/js/blueprint-native.js', 'utf8').replace(/^import .*;\r?\n/gm, '').replace('export async function', 'async function');
const ctx = vm.createContext({});
vm.runInContext(fs.readFileSync('app/js/workflow-operation-api.js', 'utf8').replace(/^export /gm, ''), ctx);
vm.runInContext(fs.readFileSync('app/js/ezus-sync-guard.js', 'utf8').replace(/^export /gm, ''), ctx);
vm.runInContext(fs.readFileSync('app/js/booking-dates.js', 'utf8').replace(/^export /gm, ''), ctx);
vm.runInContext(source, ctx);
const args = { moduleApiName: 'Deals', recordId: '123', transitionId: '456', expectedCurrentState: 'Quotation', actionUserJSON: JSON.stringify({ id: '7', email: 'user@example.com', name: 'User' }), transitionDataJson: JSON.stringify({ Notes: 'Original note' }) };
function setup(name = 'Move to In Progress') {
  const writes = [], functions = [];
  const crm = { API: {
    getBluePrint: async () => ({ blueprint: { process_info: { field_value: 'Quotation' }, transitions: [{ id: '456', name }] } }),
    updateBluePrint: async config => { writes.push(config); return { status: 'success', code: 'SUCCESS' }; }
  }, FUNCTIONS: { execute: async (...call) => { functions.push(call); return { details: { output: '{"error":false}' } }; } } };
  // These scenarios exercise transition/sync ordering with no existing journal.
  // Pending/unknown status is tested with the real client in editing-recovery.
  let writer = crm.FUNCTIONS.execute;
  Object.defineProperty(crm.FUNCTIONS, 'execute', {
    get: () => async (method, config) => {
      const request = JSON.parse(config.arguments);
      if (method === 'widget_recordlease' && request.action === 'widget_operation') {
        const operation = JSON.parse(request.requestBody);
        if (operation.operation === 'widget_workflowrecovery' && JSON.parse(operation.requestBody).action === 'status') {
          return { success: true, error: false, operations: [] };
        }
      }
      return writer(method, config);
    },
    set: value => { writer = value; }
  });
  return { crm, writes, functions };
}
test('native session submits once, preserves Notes, and Move to In Progress has no extra notification', async () => {
  const f = setup();
  assert.equal((await ctx.executeNativeBlueprint(args, f.crm)).success, true);
  assert.equal(f.writes.length, 1);
  assert.match(f.writes[0].BlueprintData.blueprint[0].data.Notes, /^Original note\n\nWidget action requested by: User/);
  assert.equal(f.functions.length, 0);
});
test('changed state or denied transition never writes', async () => {
  for (const bp of [{ process_info: { field_value: 'Other' }, transitions: [{ id: '456' }] }, { process_info: { field_value: 'Quotation' }, transitions: [] }]) {
    const f = setup(); f.crm.API.getBluePrint = async () => ({ blueprint: bp });
    assert.equal((await ctx.executeNativeBlueprint(args, f.crm)).success, false);
    assert.equal(f.writes.length, 0);
  }
});
test('lost native response does not retry through OAuth', async () => {
  const f = setup(); f.crm.API.updateBluePrint = async () => { throw Error('network'); };
  const result = await ctx.executeNativeBlueprint(args, f.crm);
  assert.equal(result.success, false); assert.equal(result.transition_outcome_unknown, true);
  assert.equal(f.functions.length, 0);
});
test('reservation assignment submits owner and representative with the native status change and no follow-up', async () => {
  const f = setup('Assign Reservation');
  const request = { ...args, transitionDataJson: JSON.stringify({ Reservation_Rep: { id: '789' }, Guest_Relations_Rep: { id: '999' } }) };
  const result = await ctx.executeNativeBlueprint(request, f.crm);
  assert.equal(result.success, true);
  assert.equal(result.transition_completed, true);
  assert.equal(f.writes.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(f.writes[0].BlueprintData.blueprint[0].data)), {
    Reservation_Rep: { id: '789' }, Guest_Relations_Rep: { id: '999' }, Owner: { id: '789' }
  });
  assert.equal(f.functions.length, 0);
});
test('reservation assignment requires a representative before writing', async () => {
  const f = setup('Assign Reservation');
  assert.equal((await ctx.executeNativeBlueprint(args, f.crm)).success, false);
  assert.equal(f.writes.length, 0);
  assert.equal(f.functions.length, 0);
});
test('partial transition never executes assignment follow-up', async () => {
  const f = setup('Assign Reservation');
  f.crm.API.updateBluePrint = async () => ({ status: 'success', message: 'transition saved partially' });
  const result = await ctx.executeNativeBlueprint({ ...args, transitionDataJson: '{"Reservation_Rep":{"id":"789"}}' }, f.crm);
  assert.equal(result.success, true);
  assert.equal(result.transition_completed, undefined);
  assert.equal(f.functions.length, 0);
});
// A stateful CRM boundary models persisted receipts across widget retries.
// It does not execute or claim to test deployed Deluge functions.
function quotationSetup(id = '616617000135728037') {
  const order = [], writes = [];
  const state = { stage: 'Request Qualified', phase: '', prepared: false, intent: false };
  const f = { order, writes, state, id, preparationError: null, confirmError: false, native: null,
    booking: { id: '123', Arrival_Date: '2027-04-27', Departure_Date: '2027-05-06' } };
  const crm = { API: {
    getRecord: async () => ({ data: [f.booking] }),
    getBluePrint: async () => ({ blueprint: { process_info: { field_value: state.stage }, transitions: [{ id, name: 'Create Ezus Project' }] } }),
    updateBluePrint: async config => {
      writes.push(config); order.push('transition');
      if (f.native) return f.native();
      state.stage = 'Quotation'; return { status: 'success', code: 'SUCCESS' };
    }
  }, FUNCTIONS: { execute: async (name, config) => {
    assert.equal(name, 'widget_recordlease');
    const request = JSON.parse(JSON.parse(JSON.parse(config.arguments).requestBody).requestBody);
    assert.equal(request.bookingId, '123'); order.push(request.action);
    let result = { success: true, error: false };
    if (request.action === 'quotation_begin') {
      state.intent = true; result = { ...result, operation_id: '901', booking_id: '123', transition_id: id };
    } else if (request.action === 'resume' && request.operationId === '901') {
      if (state.stage === 'Quotation') result.transition_completed = true;
      else if (['Started', 'Uncertain'].includes(state.phase)) result = { error: true, message: 'Check previous Quotation result' };
      else result = { ...result, native_transition_required: true, preparation_id: state.prepared ? '900' : undefined };
    } else if (request.action === 'prepare_start' || request.action === 'resume' && request.operationId === '900') {
      if (f.preparationError) result = f.preparationError;
      else { state.prepared = true; result = { ...result, operation_id: '900', project_confirmed: true, workdrive_completed: true, desk_completed: true }; }
    } else if (request.action === 'quotation_claim') {
      assert.equal(request.preparationId, '900');
      if (['Started', 'Uncertain'].includes(state.phase)) result = { error: true, message: 'Already claimed' };
      else { state.phase = 'Started'; result.step_id = '902'; }
    } else if (request.action === 'quotation_confirm') {
      if (state.stage === 'Quotation' && !f.confirmError) { state.phase = 'Completed'; result.transition_completed = true; }
      else result = { error: true, message: 'Stage not confirmed' };
    } else if (request.action === 'quotation_outcome') {
      if (state.phase === 'Started') state.phase = request.outcome === 'rejected' ? 'Failed' : 'Uncertain';
      state.failure = request;
    } else throw Error('Unexpected action ' + request.action);
    return { details: { output: JSON.stringify(result) } };
  } } };
  f.run = () => ctx.executeNativeBlueprint({ ...args, transitionId: id, expectedCurrentState: 'Request Qualified' }, crm);
  f.crm = crm; return f;
}

test('Quotation confirms intent, preparation and claim before one native request, then verifies CRM', async () => {
  const f = quotationSetup();
  assert.equal((await f.run()).success, true);
  assert.deepEqual(f.order, ['quotation_begin', 'resume', 'prepare_start', 'quotation_claim', 'transition', 'quotation_confirm']);
  assert.equal(f.writes.length, 1); assert.equal(f.state.phase, 'Completed');
});

for (const missing of ['Arrival_Date', 'Departure_Date']) test('Quotation validates ' + missing + ' before creating any pending intent', async () => {
  const f = quotationSetup(); f.booking[missing] = null;
  const result = await f.run();
  assert.equal(result.success, false);
  assert.equal(result.requires_input, true);
  assert.equal(result.field, missing);
  assert.equal(f.state.intent, false);
  assert.equal(f.order.length, 0);
  assert.equal(f.writes.length, 0);
  assert.doesNotMatch(result.message, /Pending operations|YYYY-MM-DD/);
});

test('invalid saved calendar/order, unreadable dates and wrong booking never start Quotation intent', async () => {
  for (const booking of [
    { id: '123', Arrival_Date: '2027-02-30', Departure_Date: '2027-05-06' },
    { id: '123', Arrival_Date: '2027-05-07', Departure_Date: '2027-05-06' },
    { id: '123', Arrival_Date: '27/04/2027', Departure_Date: '2027-05-06' },
    { id: '456', Arrival_Date: '2027-04-27', Departure_Date: '2027-05-06' }, null
  ]) {
    const f = quotationSetup(); f.booking = booking;
    assert.equal((await f.run()).success, false);
    assert.equal(f.state.intent, false);
    assert.equal(f.order.length, 0);
    assert.equal(f.writes.length, 0);
  }
});

test('partial preparation is recorded and retry continues without any project creation call', async () => {
  const f = quotationSetup(); f.preparationError = { error: true, message: 'Desk rejected' };
  assert.equal((await f.run()).success, false);
  assert.equal(f.writes.length, 0); assert.equal(f.state.failure.phase, 'preparation');
  assert.match(f.state.failure.message, /Desk rejected/);
  f.preparationError = null;
  assert.equal((await f.run()).success, true); assert.equal(f.writes.length, 1);
});

test('lost native response is successful only when Quotation is verified, without replay', async () => {
  const f = quotationSetup(); f.native = () => { f.state.stage = 'Quotation'; throw Error('lost response'); };
  assert.equal((await f.run()).success, true); assert.equal(f.writes.length, 1);
});

test('unknown native write is persisted and another attempt cannot repeat it', async () => {
  const f = quotationSetup(); f.native = () => { throw Error('lost response'); };
  const result = await f.run(); assert.equal(result.success, false); assert.equal(result.transition_outcome_unknown, true);
  assert.equal(f.state.phase, 'Uncertain'); assert.equal((await f.run()).success, false);
  assert.equal(f.writes.length, 1);
});

test('explicit rejection permits a deliberate retry reusing the completed preparation', async () => {
  const f = quotationSetup(); f.native = () => ({ status: 'error', code: 'MANDATORY_NOT_FOUND', message: 'Missing required field' });
  assert.equal((await f.run()).success, false); assert.equal(f.state.phase, 'Failed');
  f.native = null; assert.equal((await f.run()).success, true);
  assert.equal(f.order.filter(action => action === 'prepare_start').length, 1);
  assert.equal(f.writes.length, 2);
});

test('positive or partial native acknowledgements cannot substitute for confirmed CRM stage', async () => {
  for (const message of ['saved', 'transition saved partially']) {
    const f = quotationSetup(); f.native = () => ({ status: 'success', message });
    assert.equal((await f.run()).success, false); assert.equal(f.state.phase, 'Uncertain');
  }
});

test('permissions changing during preparation prevent the native mutation', async () => {
  const f = quotationSetup(); let reads = 0;
  f.crm.API.getBluePrint = async () => ({ blueprint: { process_info: { field_value: 'Request Qualified' }, transitions: reads++ ? [] : [{ id: f.id }] } });
  assert.equal((await f.run()).success, false); assert.equal(f.writes.length, 0); assert.equal(f.state.failure.phase, 'permissions');
});

const synced = { error: false, success: true, completed: true, operation_id: '900', sync_progress: {
  phases: ['project', 'travelers', 'services', 'alternative', 'audit'],
  completed_phases: ['project', 'travelers', 'services', 'alternative', 'audit'] } };
for (const name of ['New Booking Won', 'Auto Assign Booking Won', 'Auto-Assign']) {
  test(name + ' waits for confirmed direct sync before executing the native transition once', async () => {
    const f = setup(name), order = [];
    f.crm.FUNCTIONS.execute = async (method, config) => {
      order.push(method);
      assert.equal(method, 'syncprojectfromezus');
      const request = JSON.parse(config.arguments);
      assert.equal(request.bookingId, '123');
      assert.equal(JSON.parse(request.args).execution_mode, undefined);
      return { details: { output: JSON.stringify(synced) } };
    };
    f.crm.API.updateBluePrint = async () => { order.push('transition'); return { status: 'success' }; };
    assert.equal((await ctx.executeNativeBlueprint(args, f.crm)).success, true);
    assert.deepEqual(order, ['syncprojectfromezus', 'transition']);
  });
}

test('failed, partial, uncertain or unverified sync never changes the Booking Won stage', async () => {
  for (const response of [Error('lost sync response'), { error: true, message: 'Source unavailable' },
    { ...synced, partial: true }, { ...synced, dry_run: true }, { ...synced, completed: false },
    { ...synced, success: false },
    { error: false, operation_pending: true, checkpoint_confirmed: false, operation_id: '900', booking_id: '123' }]) {
    const f = setup('New Booking Won');
    f.crm.FUNCTIONS.execute = async () => {
      if (response instanceof Error) throw response;
      return { details: { output: JSON.stringify(response) } };
    };
    const result = await ctx.executeNativeBlueprint(args, f.crm);
    assert.equal(result.success, false); assert.equal(result.transition_completed, false);
    assert.equal(result.synchronization_failed, true); assert.equal(f.writes.length, 0);
    assert.match(result.message, /Booking Won was not executed/);
  }
});

test('permissions and stage are checked again after the pre-transition sync', async () => {
  const f = setup('New Booking Won'); let reads = 0;
  f.crm.FUNCTIONS.execute = async () => ({ details: { output: JSON.stringify(synced) } });
  f.crm.API.getBluePrint = async () => ({ blueprint: { process_info: { field_value: reads++ ? 'Other' : 'Quotation' },
    transitions: [{ id: '456', name: 'New Booking Won' }] } });
  assert.equal((await ctx.executeNativeBlueprint(args, f.crm)).success, false);
  assert.equal(f.writes.length, 0);
});

test('lost Booking Won transition response is never repeated after a confirmed sync', async () => {
  const f = setup('New Booking Won'); let transitions = 0;
  f.crm.FUNCTIONS.execute = async () => ({ details: { output: JSON.stringify(synced) } });
  f.crm.API.updateBluePrint = async () => { transitions++; throw Error('lost transition response'); };
  const result = await ctx.executeNativeBlueprint(args, f.crm);
  assert.equal(result.transition_outcome_unknown, true); assert.equal(transitions, 1);
});

test('Booking Won IDs require preflight even when their labels change', async () => {
  for (const transitionId of ['616617000135728045', '616617000160099115']) {
    const f = setup('Localized label');
    f.crm.API.getBluePrint = async () => ({ blueprint: { process_info: { field_value: 'Quotation' }, transitions: [{ id: transitionId, name: 'Localized label' }] } });
    f.crm.FUNCTIONS.execute = async () => ({ details: { output: '{"error":true,"message":"Sync failed"}' } });
    const result = await ctx.executeNativeBlueprint({ ...args, transitionId }, f.crm);
    assert.equal(result.synchronization_failed, true); assert.equal(f.writes.length, 0);
  }
});

test('preflight progress stays separate from API arguments and cannot interrupt the transition', async () => {
  const f = setup('New Booking Won'), frames = [];
  f.crm.FUNCTIONS.execute = async (method, config) => {
    assert.doesNotMatch(config.arguments, /onProgress/);
    return { details: { output: JSON.stringify(synced) } };
  };
  const result = await ctx.executeNativeBlueprint(args, f.crm, { onProgress: p => { frames.push(p); throw Error('display'); } });
  assert.equal(result.success, true); assert.equal(f.writes.length, 1);
  assert.equal(frames.at(-1).phase, 'transition');
});


test('a hung native transition releases the UI wait and journals uncertainty without replay', async () => {
  const f = quotationSetup(); f.native = () => new Promise(() => {});
  ctx.setTimeout = callback => setTimeout(callback, 1); ctx.clearTimeout = clearTimeout;
  try {
    const result = await f.run();
    assert.equal(result.success, false); assert.equal(result.transition_outcome_unknown, true);
    assert.equal(f.state.phase, 'Uncertain'); assert.equal(f.writes.length, 1);
  } finally { delete ctx.setTimeout; delete ctx.clearTimeout; }
});

test('another booking identity in the durable intent prevents preparation and transition', async () => {
  const f = quotationSetup(); f.crm.FUNCTIONS.execute = async () => ({ details: { output: JSON.stringify({ success: true, operation_id: '901', booking_id: '999', transition_id: f.id }) } });
  assert.equal((await f.run()).success, false); assert.equal(f.writes.length, 0);
});


test('Move to Quotation uses the same preparation and durable transition checks', async () => {
  const f = quotationSetup('616617000162599024');
  assert.equal((await f.run()).success, true);
  assert.deepEqual(f.order, ['quotation_begin', 'resume', 'prepare_start', 'quotation_claim', 'transition', 'quotation_confirm']);
  assert.equal(f.writes[0].BlueprintData.blueprint[0].transition_id, '616617000162599024');
});
