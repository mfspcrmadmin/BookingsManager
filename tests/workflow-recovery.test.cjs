const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
function setup() {
  const ctx = vm.createContext({ escapeHtml: value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;') });
  for (const file of ['workflow-operation-api', 'workflow-recovery']) vm.runInContext(fs.readFileSync('app/js/' + file + '.js', 'utf8').replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, ''), ctx);
  return ctx;
}
function mock(responses) {
  const calls = [];
  const crm = { FUNCTIONS: { execute: async (name, config) => {
    calls.push([name, JSON.parse(config.arguments)]);
    const next = responses.shift();
    if (next instanceof Error) throw next;
    return { code: 'SUCCESS', details: { output: JSON.stringify(next) } };
  } } };
  return { calls, crm };
}
const pending = { error: true, partial: true, operation_pending: true, checkpoint_confirmed: true, operation_id: '99', booking_id: '123' };
function request(call) { return JSON.parse(JSON.parse(call[1].requestBody).requestBody); }
test('confirmed phases resume the same journal without replaying the start request', async () => {
  const f = mock([pending, pending, { error: false }]);
  await setup().executeWorkflowOperation(f.crm, { action: 'prepare_start', bookingId: '123', is_administrator: true, actor: 'forged', url: 'evil' });
  assert.deepEqual(f.calls.map(call => request(call).action), ['prepare_start', 'resume', 'resume']);
  assert.deepEqual(request(f.calls[0]), { action: 'prepare_start', bookingId: '123' });
  assert.equal(request(f.calls[1]).operationId, '99');
});

test('recovery card advances during continuation and reserves completion for workspace refresh', async () => {
  const ctx = setup(), phases = ['project', 'travelers', 'services', 'alternative', 'audit'];
  const f = mock([
    { ...pending, sync_progress: { phases, completed_phases: ['project'] } },
    { ...pending, sync_progress: { phases, completed_phases: ['project', 'travelers', 'services'] } },
    { error: false, operation_id: '99', sync_progress: { phases, completed_phases: phases } }
  ]);
  const frames = [], host = { innerHTML: '', addEventListener() {} };
  const operation = { operation_id: '99', kind: 'sync_full', can_resume: true, phases: [] };
  let statusCalls = 0;
  const api = ctx.createWorkflowRecovery({ host, getContext: () => ({ bookingId: '123', workspaceId: 1 }),
    execute: async (args, options) => {
      const request = JSON.parse(args.requestBody);
      if (request.action === 'status') return { error: false, operations: statusCalls++ ? [] : [operation] };
      return ctx.executeWorkflowOperation(f.crm, request, { onProgress: result => {
        options.onProgress(result); frames.push(host.innerHTML);
      } });
    }, refresh: async () => { assert.match(host.innerHTML, /5 of 6 complete/); assert.match(host.innerHTML, /Current step: Refreshing booking/); }
  });
  await api.load(); assert.doesNotMatch(host.innerHTML, /<progress/);
  await api.perform('resume', '99');
  assert.match(frames[0], /1 of 6 complete/); assert.match(frames[0], /Current step: Travelers/);
  assert.match(frames[1], /3 of 6 complete/); assert.match(frames[1], /Current step: Alternative link/);
  assert.doesNotMatch(frames[0], /Ready to continue|workflow-recovery-activity/);
  assert.equal(f.calls.length, 3); assert.match(host.innerHTML, /No pending operations/);
});

test('recovery progress observers cannot authorize mismatched checkpoints or stop safe continuation', async () => {
  const ctx = setup(); let updates = 0;
  const bad = mock([{ ...pending, booking_id: '456' }]);
  await assert.rejects(ctx.executeWorkflowOperation(bad.crm, { action: 'resume', bookingId: '123', operationId: '99' }, { onProgress: () => updates++ }));
  assert.equal(updates, 0);
  const safe = mock([pending, { error: false }]);
  await ctx.executeWorkflowOperation(safe.crm, { action: 'resume', bookingId: '123', operationId: '99' }, { onProgress: () => { throw Error('display'); } });
  assert.equal(safe.calls.length, 2);
});

test('continue opens details, shows the active step and retains a source-change error on its exact card', async () => {
  const ctx = setup(), reports = [];
  const host = { innerHTML: '', addEventListener() {} };
  const rows = [{ operation_id: '99', kind: 'sync_full', can_resume: true, phases: [
    { phase: 'project', state: 'Completed' }, { phase: 'travelers', state: 'Completed' }, { phase: 'services', state: 'Completed' }] },
    { operation_id: '100', kind: 'project_preparation', can_resume: true, phases: [] }];
  let reject;
  const api = ctx.createWorkflowRecovery({ host, getContext: () => ({ bookingId: '123', workspaceId: 1 }),
    execute: async args => JSON.parse(args.requestBody).action === 'status' ? { error: false, operations: rows }
      : new Promise((_, fail) => { reject = fail; }), report: (...args) => reports.push(args) });
  await api.load(); const task = api.perform('resume', '99');
  assert.match(host.innerHTML, /data-operation-id="99" open><summary>Steps and details/);
  assert.match(host.innerHTML, /Alternative link<\/span><span class="workflow-recovery-state is-running"[^>]*><span class="workflow-recovery-spinner"/);
  await new Promise(resolve => setImmediate(resolve));
  const cause = Error('The booking or Ezus source changed'); cause.recovery = { context_changed: true };
  reject(cause); await assert.rejects(task, /source changed/);
  assert.match(host.innerHTML, /Could not continue/); assert.match(host.innerHTML, /previous snapshot/);
  assert.match(host.innerHTML, /Completed steps are kept/); assert.match(host.innerHTML, />Blocked</);
  assert.doesNotMatch(host.innerHTML, /workflow-recovery-spinner/);
  assert.match(host.innerHTML, /data-operation-id="99" open/);
  assert.equal(reports.length, 1); assert.match(reports[0][0], /Full Ezus sync:.*Recovery #99/);
  assert.equal(reports[0][1], true);
  const otherCard = host.innerHTML.split('<article').find(card => card.startsWith(' class="workflow-recovery-card" data-operation-id="100"'));
  assert.ok(otherCard); assert.doesNotMatch(otherCard, /Could not continue/);
});

test('phase state badges distinguish confirmed, running, attention and pending', () => {
  const html = setup().workflowRecoveryMarkup({ operations: [{ operation_id: '99', kind: 'sync_full', phases: [
    { phase: 'project', state: 'Completed' }, { phase: 'travelers', state: 'Started' }, { phase: 'services', state: 'Failed' }] }] });
  for (const state of ['confirmed', 'running', 'attention', 'pending']) assert.match(html, new RegExp('workflow-recovery-state is-' + state));
});

test('scoped source failures retain the specific phase reason instead of a generic snapshot error', async () => {
  const ctx = setup(), reports = [], host = { innerHTML: '', addEventListener() {} };
  const message = 'The step references assigned to this pending block changed. Confirmed blocks were kept.';
  const api = ctx.createWorkflowRecovery({ host, getContext: () => ({ bookingId: '123', workspaceId: 1 }),
    execute: async args => {
      if (JSON.parse(args.requestBody).action === 'status') return { error: false, operations: [
        { operation_id: '99', kind: 'sync_full', can_resume: true, phases: [{ phase: 'project', state: 'Completed' }] }] };
      const error = new Error(message);
      error.recovery = { context_changed: true, context_reason: 'phase_source_changed', phase: 'services_b2', message };
      throw error;
    }, report: (...args) => reports.push(args) });
  await api.load();
  await assert.rejects(api.perform('resume', '99'), /step references/);
  assert.match(host.innerHTML, /step references assigned to this pending block/);
  assert.doesNotMatch(host.innerHTML, /previous snapshot|Ask Administration/);
  assert.match(reports[0][0], /Recovery #99/);
});

test('preparation always shows its three-step progress and suggested order does not invent a dependency', () => {
  const ctx = setup();
  const preparation = { operation_id: '99', kind: 'project_preparation', can_resume: true, phases: [] };
  const sync = { operation_id: '100', kind: 'sync_full', can_resume: true, phases: [{ phase: 'project', state: 'Completed' }] };
  const empty = ctx.workflowRecoveryMarkup({ operations: [preparation] });
  assert.match(empty, /<progress max="3" value="0"/); assert.match(empty, /0 of 3 complete/);
  assert.doesNotMatch(empty, /Suggested order/);
  const html = ctx.workflowRecoveryMarkup({ operations: [sync, preparation] });
  assert.match(html, /Suggested order/);
  assert.ok(html.indexOf('<h3>Project preparation') < html.indexOf('<h3>Full Ezus sync'));
  assert.equal([...html.matchAll(/data-recovery-action="resume"/g)].length, 2);
  assert.doesNotMatch(html, /data-recovery-action="resume"[^>]* disabled/);
});

test('preparation progress moves from verified project to the existing folder and Desk steps', async () => {
  const ctx = setup(), host = { innerHTML: '', addEventListener() {} };
  let finish, calls = 0;
  const api = ctx.createWorkflowRecovery({ host, getContext: () => ({ bookingId: '123', workspaceId: 1 }),
    execute: async (args, options) => {
      if (JSON.parse(args.requestBody).action === 'status') return { error: false, operations: calls++ ? [] : [
        { operation_id: '99', kind: 'project_preparation', can_resume: true, phases: [{ phase: 'project', state: 'Failed' }] }] };
      options.onProgress({ kind: 'project_preparation', project_confirmed: true });
      assert.match(host.innerHTML, /Current step: WorkDrive folder/);
      assert.match(host.innerHTML, /WorkDrive folder<\/span><span class="workflow-recovery-state is-running"[^>]*><span class="workflow-recovery-spinner"/);
      options.onProgress({ kind: 'project_preparation', project_confirmed: true, workdrive_completed: true });
      assert.match(host.innerHTML, /Current step: Desk ticket/);
      return new Promise(resolve => { finish = resolve; });
    } });
  await api.load(); const task = api.perform('resume', '99');
  await new Promise(resolve => setImmediate(resolve));
  finish({ error: false }); await task;
  assert.doesNotMatch(host.innerHTML, /workflow-recovery-spinner/);
});
test('unknown, lost, malformed, or mismatched results never trigger another request', async () => {
  for (const result of [new Error('network'), { error: true, message: 'Unknown' }, { ...pending, checkpoint_confirmed: false },
    { ...pending, booking_id: '999' }, { ...pending, operation_id: 'bad' }, { ...pending, code: 'DENIED' }, {}, 'invalid json']) {
    const f = mock([result, { error: false }]);
    await assert.rejects(setup().executeWorkflowOperation(f.crm, { action: 'resume', bookingId: '123', operationId: '99' }));
    assert.equal(f.calls.length, 1);
  }
});
test('outer rejection cannot authorize a nested continuation', async () => {
  let calls = 0;
  const crm = { FUNCTIONS: { execute: async () => { calls++; return { code: 'DENIED', details: { output: JSON.stringify(pending) } }; } } };
  await assert.rejects(setup().executeWorkflowOperation(crm, { action: 'resume', bookingId: '123' }));
  assert.equal(calls, 1);
});
test('journal identity remains fixed and a lost continuation stops immediately', async () => {
  for (const second of [{ ...pending, operation_id: '100' }, new Error('lost')]) {
    const f = mock([pending, second, { error: false }]);
    await assert.rejects(setup().executeWorkflowOperation(f.crm, { action: 'resume', bookingId: '123', operationId: '99' }));
    assert.equal(f.calls.length, 2);
  }
});
test('sync entry preserves Map versus String contracts and continues through recovery', async () => {
  for (const name of ['syncprojectfromezus', 'sync_runprojectfromezus']) {
    const f = mock([pending, { error: false }]);
    await setup().executeRecoverableFunction(f.crm, name, { bookingId: '123', syncType: 'services', args: { options: { skipDeletes: true } } });
    const args = f.calls[0][1].args;
    assert.equal(typeof args, name === 'sync_runprojectfromezus' ? 'object' : 'string');
    const options = typeof args === 'string' ? JSON.parse(args) : args;
    assert.equal(options.execution_mode, 'step'); assert.equal(options.options.skipDeletes, true);
    assert.equal(f.calls[1][0], 'widget_recordlease'); assert.equal(request(f.calls[1]).action, 'resume');
  }
});

test('service synchronization continues beyond 24 calls on the same durable operation', async () => {
  const f = mock([...Array.from({ length: 40 }, (_, i) => ({ ...pending, error: false,
    service_blocks: { completed: i, total: 40 } })), { error: false, completed: true, operation_id: '99' }]);
  await setup().executeRecoverableFunction(f.crm, 'syncprojectfromezus', { bookingId: '123' });
  assert.equal(f.calls.length, 41);
  assert.ok(f.calls.slice(1).every(call => request(call).action === 'resume' && request(call).operationId === '99'));
});

test('a lost block response stops continuation without replaying the start or block', async () => {
  const f = mock([...Array.from({ length: 26 }, () => ({ ...pending, error: false })), Error('lost block response')]);
  await assert.rejects(setup().executeRecoverableFunction(f.crm, 'syncprojectfromezus', { bookingId: '123' }), /lost block response/);
  assert.equal(f.calls.length, 27);
  assert.equal(f.calls.filter(call => call[0] === 'syncprojectfromezus').length, 1);
});

test('continuation ceiling saves the last observed checkpoint without sending an unobserved extra request', async () => {
  const f = mock(Array.from({ length: 201 }, () => ({ ...pending, error: false })));
  await assert.rejects(setup().executeRecoverableFunction(f.crm, 'syncprojectfromezus', { bookingId: '123' }), /Progress is saved/);
  assert.equal(f.calls.length, 200);
});

test('block counters do not mark the service phase completed prematurely', () => {
  const updates = [], ctx = setup();
  const report = ctx.syncProgressReporter('syncprojectfromezus', {}, p => updates.push(p));
  report({ sync_progress: { phases: ['project', 'travelers', 'services', 'alternative', 'audit'],
    completed_phases: ['project', 'travelers'], service_blocks: { completed: 8, total: 25 } } }, false);
  assert.equal(updates.at(-1).completed, 2);
  assert.equal(updates.at(-1).phase, 'services');
  assert.match(updates.at(-1).message, /8 of 25 blocks confirmed/);
  assert.equal(updates.at(-1).steps.find(step => step.id === 'services').state, 'current');
});

test('sync progress advances on confirmed phases and reserves the final step for refreshing', async () => {
  const ctx = setup(), updates = [];
  vm.runInContext(fs.readFileSync('app/js/ezus-sync-guard.js', 'utf8').replace(/^export /gm, ''), ctx);
  const plan = ['project', 'travelers', 'services', 'alternative', 'audit'];
  const responses = plan.slice(0, -1).map((_, index) => ({ ...pending,
    sync_progress: { phases: plan, completed_phases: plan.slice(0, index + 1) } }));
  responses.push({ error: false, sync_progress: { phases: plan, completed_phases: plan } });
  const f = mock(responses);
  const report = ctx.createEzusSyncProgress(progress => updates.push(progress));
  await ctx.executeRecoverableFunction(f.crm, 'syncprojectfromezus', { bookingId: '123' }, { onProgress: report });
  assert.deepEqual(updates.map(p => p.completed), [null, 0, 1, 2, 3, 4, 5]);
  assert.deepEqual(updates.slice(1).map(p => p.phase), ['project', 'travelers', 'services', 'alternative', 'audit', 'refresh']);
  assert.ok(updates.slice(1).every(p => p.total === 6 && p.completed < p.total));
  assert.equal(f.calls.length, 5);
  assert.doesNotMatch(JSON.stringify(f.calls), /onProgress/);
  report.complete();
  assert.equal(updates.at(-1).completed, 6);
  assert.equal(updates.at(-1).phase, 'done');
});

test('lost responses, bad checkpoint identities and unavailable metadata never fabricate progress', async () => {
  const plan = ['project', 'travelers', 'services', 'alternative', 'audit'];
  for (const responses of [
    [{ ...pending, operation_id: 'wrong', sync_progress: { phases: plan, completed_phases: ['project'] } }],
    [{ ...pending, sync_progress: { phases: plan, completed_phases: ['project'] } }, Error('lost response')],
    [{ ...pending }, Error('lost response')]
  ]) {
    const f = mock(responses), updates = [];
    await assert.rejects(setup().executeRecoverableFunction(f.crm, 'syncprojectfromezus', { bookingId: '123' }, { onProgress: p => updates.push(p) }));
    assert.ok(updates.every(p => p.completed === null || p.completed < p.total));
    assert.equal(f.calls.length, updates.length);
    if (updates.length === 2 && updates[1].completed === null) assert.match(updates[1].message, /Waiting for CRM/);
  }
});

test('selective sync progress uses its real plan and display errors cannot replay the operation', async () => {
  const ctx = setup(), updates = [], plan = ['services', 'alternative', 'audit'];
  const f = mock([{ ...pending, sync_progress: { phases: plan, completed_phases: ['services'] } },
    { error: false, sync_progress: { phases: plan, completed_phases: plan } }]);
  await ctx.executeRecoverableFunction(f.crm, 'sync_runprojectfromezus', { bookingId: '123', syncType: 'services', args: {} },
    { onProgress: p => { updates.push(p); throw Error('display failed'); } });
  assert.deepEqual(updates.map(p => p.completed), [0, 1, 3]);
  assert.deepEqual(Array.from(updates[0].steps, p => p.id), ['services', 'alternative', 'audit', 'refresh']);
  assert.equal(updates[0].total, 4);
  assert.equal(f.calls.length, 2);
});
test('late status cannot replace another workspace and errors stay distinct from an empty list', async () => {
  const ctx = setup(); let resolve, state = { bookingId: '123', workspaceId: 1 };
  const host = { innerHTML: '', addEventListener() {} };
  const api = ctx.createWorkflowRecovery({ host, getContext: () => state, execute: () => new Promise(r => resolve = r) });
  const task = api.load(); state = { bookingId: '456', workspaceId: 2 };
  resolve({ error: false, operations: [{ operation_id: '99', kind: 'evil' }] }); await task;
  assert.doesNotMatch(host.innerHTML, /evil/);
  const failed = ctx.createWorkflowRecovery({ host, getContext: () => state, execute: async () => { throw Error('Status unavailable'); } });
  await failed.load(); assert.match(host.innerHTML, /Status unavailable/); assert.doesNotMatch(host.innerHTML, /No pending/);
});
test('resume preflight is serialized, protects edits, and review never resumes automatically', async () => {
  const ctx = setup(); const calls = []; let release;
  const options = { host: { addEventListener() {} }, getContext: () => ({ bookingId: '123', workspaceId: 1 }),
    execute: async args => { const r = JSON.parse(args.requestBody); calls.push(r.action); return { error: false, operations: [] }; },
    beforeResume: () => new Promise(r => release = r) };
  const api = ctx.createWorkflowRecovery(options);
  const first = api.perform('resume', '99'); await api.perform('resume', '99'); assert.equal(calls.length, 0);
  release(); await first; assert.deepEqual(calls, ['resume', 'status']);
  calls.length = 0; await api.perform('review', '99', { reviewed: true, decision: 'retry' });
  assert.deepEqual(calls, ['review', 'status']);
  const blocked = ctx.createWorkflowRecovery({ ...options, beforeResume: async () => { throw Error('Unsaved edits'); } });
  calls.length = 0; await assert.rejects(blocked.perform('resume', '99'), /Unsaved/); assert.deepEqual(calls, ['status']);
});
test('refresh failure preserves confirmed completion in the message', async () => {
  const api = setup().createWorkflowRecovery({ host: { addEventListener() {} }, getContext: () => ({ bookingId: '123' }),
    execute: async () => ({ error: false, operations: [] }), refresh: async () => { throw Error('offline'); } });
  await assert.rejects(api.perform('resume', '99'), /operation completed.*could not be refreshed/);
});

test('workspace refresh clears recovery activity after an empty status response', async () => {
  const ctx = setup();
  const state = { bookingId: '123', workspaceId: 1 };
  const attributes = {}, host = { innerHTML: '', addEventListener() {}, setAttribute: (name, value) => { attributes[name] = value; } };
  let statusCalls = 0, api;
  api = ctx.createWorkflowRecovery({ host, getContext: () => state,
    execute: async args => {
      const request = JSON.parse(args.requestBody);
      return request.action === 'status' ? { error: false, operations: statusCalls++ ? [] : [{ operation_id: '99', kind: 'sync_full', can_resume: true, phases: [] }] }
        : { error: false, operation_id: '99' };
    }, refresh: async () => {
      state.workspaceId++;
      await api.load();
      assert.match(host.innerHTML, /No pending operations/);
    }
  });
  await api.load();
  await api.perform('resume', '99');
  assert.match(host.innerHTML, /No pending operations/);
  assert.doesNotMatch(host.innerHTML, /workflow-recovery-spinner|workflow-recovery-activity|Continuing operation/);
  assert.equal(attributes['aria-busy'], 'false');
});
test('markup escapes server text, orders phases, and respects server review permissions', () => {
  const html = setup().workflowRecoveryMarkup({ operations: [{ operation_id: '99', kind: 'project_preparation', initiator: '<script>',
    can_close: false, can_resume: false, phases: [{ phase: 'desk', state: 'Started', can_review: false }, { phase: 'project', state: 'Completed' }] }] });
  assert.match(html, /&lt;script>/); assert.doesNotMatch(html, /Review result|data-recovery-action="resume"|data-recovery-action="stop"/);
  assert.match(html, /Project sync/);
  assert.ok(html.indexOf('Project sync') < html.indexOf('WorkDrive folder')); assert.ok(html.indexOf('WorkDrive folder') < html.indexOf('Desk ticket'));
  assert.match(html, /Not started/);
});
test('native assignment transition executes once while confirmed follow-up phases continue', async () => {
  const ctx = setup();
  vm.runInContext(fs.readFileSync('app/js/blueprint-native.js', 'utf8').replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, ''), ctx);
  const f = mock([pending, { error: false }]); let puts = 0;
  f.crm.API = { getBluePrint: async () => ({ blueprint: { process_info: { field_value: 'Quotation' }, transitions: [{ id: '456', name: 'Assign Reservation' }] } }),
    updateBluePrint: async () => { puts++; return { code: 'SUCCESS', status: 'success' }; } };
  const result = await ctx.executeNativeBlueprint({ moduleApiName: 'Deals', recordId: '123', transitionId: '456', expectedCurrentState: 'Quotation', actionUserJSON: JSON.stringify({ id: '7', email: 'user@example.com', name: 'User' }) }, f.crm);
  assert.equal(result.success, true); assert.equal(puts, 1); assert.deepEqual(f.calls.map(call => request(call).action), ['assignment_start', 'resume']);
});
test('spinner remains visible while closing, checking status, reviewing or resuming', () => {
  const ctx = setup();
  for (const pendingAction of ['stop', 'review', 'resume']) {
    const html = ctx.workflowRecoveryMarkup({ busy: true, pendingAction });
    assert.match(html, /workflow-recovery-spinner/); assert.match(html, /role="status"/);
    assert.match(html, /disabled/);
  }
  const html = ctx.workflowRecoveryMarkup({ loading: true, operations: [{ operation_id: '99', kind: 'sync_full', phases: [] }] });
  assert.match(html, /Checking status/); assert.match(html, /#99/);
});
test('final confirmation for another journal is rejected', async () => {
  const f = mock([{ success: true, operation_id: '100', stopped: true }]);
  await assert.rejects(setup().executeWorkflowOperation(f.crm, { action: 'stop', bookingId: '123', operationId: '99' }), /different recovery/);
  assert.equal(f.calls.length, 1);
});
test('close dialog keeps its exact target across reordered status, shows spinner and leaves the other recovery visible', async () => {
  const ctx = setup(), handlers = {}, calls = [], controls = [{ disabled: false }];
  let resolveStop, resolveRefresh, stopComplete = false;
  const submit = { disabled: false, innerHTML: '', textContent: '' }, feedback = {}, cancel = {};
  const form = { elements: { reviewed: { checked: true } }, setAttribute() {}, reportValidity: () => true,
    querySelector: () => submit, querySelectorAll: () => controls };
  const dialog = { innerHTML: '', className: '', setAttribute() {}, addEventListener(name, fn) { handlers['dialog-' + name] = fn; },
    querySelector(selector) {
      if (selector === 'form') return form;
      if (selector === '[data-feedback]') return feedback;
      if (selector === '[data-cancel]') return cancel;
      if (selector === 'select') return null;
      return { focus() {} };
    }, showModal() {}, close() { handlers['dialog-close'](); }, remove() {} };
  ctx.document = { activeElement: null, createElement: () => dialog, body: { appendChild() {} } };
  const host = { innerHTML: '', addEventListener(name, fn) { handlers[name] = fn; }, querySelectorAll: () => [], querySelector: () => null };
  const rows = ['99', '100'].map(operation_id => ({ operation_id, kind: 'sync_full', can_close: true, phases: [] }));
  const api = ctx.createWorkflowRecovery({ host, getContext: () => ({ bookingId: '123', workspaceId: 1 }),
    execute: async args => {
      const request = JSON.parse(args.requestBody); calls.push(request);
      if (request.action === 'stop') return new Promise(resolve => { resolveStop = resolve; });
      if (stopComplete) return new Promise(resolve => { resolveRefresh = resolve; });
      return { success: true, operations: [...rows].reverse() };
    } });
  await api.load();
  handlers.click({ target: { closest: () => ({ disabled: false, dataset: { recoveryAction: 'stop', operationId: '99' } }) } });
  assert.match(dialog.innerHTML, /Recovery #99/); assert.match(dialog.innerHTML, /Booking #123/);
  await api.load();
  const task = form.onsubmit({ preventDefault() {} });
  assert.match(submit.innerHTML, /workflow-recovery-spinner.*Closing recovery/);
  assert.doesNotMatch(host.innerHTML, /workflow-recovery-spinner|workflow-recovery-activity|Checking status/);
  assert.match(host.innerHTML, /data-recovery-action="refresh" disabled/);
  assert.equal(submit.disabled, true); assert.equal(controls[0].disabled, true);
  assert.equal(calls.find(call => call.action === 'stop').operationId, '99');
  stopComplete = true; resolveStop({ success: true, operation_id: '99', stopped: true });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(typeof resolveRefresh, 'function');
  assert.match(submit.innerHTML, /workflow-recovery-spinner/);
  assert.doesNotMatch(host.innerHTML, /workflow-recovery-spinner|workflow-recovery-activity|Checking status/);
  assert.match(host.innerHTML, /data-recovery-action="refresh" disabled/);
  resolveRefresh({ success: true, operations: [rows[1]] }); await task;
  assert.match(host.innerHTML, /#100/); assert.doesNotMatch(host.innerHTML, /#99/);
  assert.equal(calls.filter(call => call.action === 'stop').length, 1);
});
test('compact recovery highlights the uncertain step, folds the complete plan and separates close', () => {
  const html = setup().workflowRecoveryMarkup({ operations: [{ operation_id: '99', kind: 'sync_full', can_review: true, can_close: true, needs_review: true,
    phases: [{ phase: 'project', state: 'Completed' }, { phase: 'travelers', state: 'Uncertain', can_review: true }] }] });
  assert.match(html, /Needs review/);
  assert.match(html, /<strong>Travelers<\/strong>/);
  assert.match(html, /aria-label="Review travelers result"/);
  assert.match(html, /Check the result in CRM and Ezus/);
  assert.doesNotMatch(html, /mailboxes|in CRM, Ezus, Desk/);
  assert.match(html, /<details class="workflow-recovery-steps"[^>]*><summary>Steps and details/);
  assert.match(html, /1 of 5 complete/);
  assert.ok(html.indexOf('Review result') < html.indexOf('Steps and details'));
  assert.ok(html.indexOf('workflow-recovery-footer') > html.indexOf('</details>'));
  assert.match(html, /Closing keeps saved changes/);
  assert.match(html, /workflow-recovery-buttons/);
});
test('notification review directs the check to mailboxes and running work does not suggest retry', () => {
  const ctx = setup();
  const email = ctx.workflowRecoveryMarkup({ operations: [{ operation_id: '99', kind: 'reservation_notice', needs_review: true,
    phases: [{ phase: 'reservation', state: 'Uncertain', can_review: true }] }] });
  assert.match(email, /recipients' mailboxes/);
  const running = ctx.workflowRecoveryMarkup({ operations: [{ operation_id: '100', kind: 'sync_full', may_be_running: true, needs_review: true,
    phases: [{ phase: 'travelers', state: 'Started', can_review: false }] }] });
  assert.match(running, /Result pending/); assert.match(running, /may still be running/);
  assert.doesNotMatch(running, /data-recovery-action="review"|allowing a retry/);
});
test('resume remains the primary permitted action when remaining steps are safe', () => {
  const html = setup().workflowRecoveryMarkup({ operations: [{ operation_id: '99', kind: 'sync_full', can_resume: true, can_close: false,
    phases: [{ phase: 'project', state: 'Completed' }] }] });
  assert.match(html, /Ready to continue/); assert.match(html, /Completed steps will be skipped/);
  assert.match(html, /data-recovery-action="resume"/); assert.doesNotMatch(html, /data-recovery-action="stop"/);
  assert.ok(html.indexOf('data-recovery-action="resume"') > html.indexOf('workflow-recovery-footer'));
});

test('paused sync gives users one instruction and folds administrative decisions', () => {
  const ctx = setup();
  const operation = { operation_id: '99', kind: 'sync_full', requires_admin_review: true, needs_review: true,
    phases: [{ phase: 'project', state: 'Uncertain', can_review: false }] };
  const user = ctx.workflowRecoveryMarkup({ operations: [operation] });
  assert.match(user, /Synchronization paused/);
  assert.match(user, /Contact Administration to finish this sync/);
  assert.doesNotMatch(user, /data-recovery-action="review"|data-recovery-action="stop"|data-recovery-action="resume"|<progress|Check the result in/);
  const admin = ctx.workflowRecoveryMarkup({ operations: [{ ...operation, can_review: true, can_close: true,
    phases: [{ phase: 'project', state: 'Uncertain', can_review: true }] }] });
  assert.match(admin, /<summary>Administrator tools<\/summary>/);
  assert.ok(admin.indexOf('data-recovery-action="review"') > admin.indexOf('<details'));
  assert.ok(admin.indexOf('data-recovery-action="stop"') < admin.indexOf('</details>'));
  assert.doesNotMatch(admin, /data-recovery-action="resume"/);
});

test('recovery buttons have no ellipses in idle, loading and busy states', () => {
  const ctx = setup();
  const operation = { operation_id: '99', kind: 'sync_full', needs_review: true, can_review: true, can_close: true,
    phases: [{ phase: 'project', state: 'Uncertain', can_review: true }] };
  for (const state of [{}, { loading: true }, ...['stop', 'review', 'resume'].map(pendingAction => ({ busy: true, pendingAction }))]) {
    const html = ctx.workflowRecoveryMarkup({ operations: [operation], ...state });
    const buttons = [...html.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g)].map(match => match[1].replace(/<[^>]*>/g, ''));
    assert.ok(buttons.length >= 3);
    for (const label of buttons) assert.doesNotMatch(label, /\.{3}|…/);
  }
  const running = ctx.workflowRecoveryMarkup({ operations: [{ ...operation, may_be_running: true }] });
  assert.doesNotMatch(running, /data-recovery-action="review"/);
});

test('an open popup owns all recovery activity while background controls remain disabled', () => {
  const ctx = setup();
  const operation = { operation_id: '99', kind: 'sync_project', can_close: true, can_review: true,
    phases: [{ phase: 'project', state: 'Uncertain', can_review: true }] };
  for (const state of [{ busy: true, pendingAction: 'review' }, { busy: true, pendingAction: 'stop' }, { loading: true }]) {
    const behind = ctx.workflowRecoveryMarkup({ operations: [operation], ...state, modalOpen: true });
    assert.doesNotMatch(behind, /workflow-recovery-spinner|workflow-recovery-activity|Saving review|Closing recovery|Checking status/);
    const buttons = [...behind.matchAll(/<button\b([^>]*)>/g)];
    assert.ok(buttons.length >= 2);
    assert.ok(buttons.every(button => /disabled/.test(button[1])));
    const standalone = ctx.workflowRecoveryMarkup({ operations: [operation], ...state });
    assert.match(standalone, /workflow-recovery-spinner/);
  }
});

test('close and review dialogs preserve explicit checks and recover their correct button after failure', async () => {
  for (const stopping of [true, false]) {
    const ctx = setup(), handlers = {}, calls = [];
    const fields = { reviewed: { checked: false, disabled: false }, decision: { value: '', disabled: false } };
    const submit = { disabled: false, innerHTML: '', textContent: '' }, cancel = { disabled: false }, feedback = { setAttribute(name, value) { this[name] = value; } };
    const form = { elements: fields, setAttribute() {}, reportValidity: () => fields.reviewed.checked && (stopping || !!fields.decision.value),
      querySelector: () => submit, querySelectorAll: () => [fields.reviewed, fields.decision, cancel] };
    const dialog = { innerHTML: '', setAttribute() {}, addEventListener(name, fn) { handlers['dialog-' + name] = fn; },
      querySelector(selector) {
        if (selector === 'form') return form;
        if (selector === '[data-feedback]') return feedback;
        if (selector === '[data-cancel]') return cancel;
        if (selector === 'select') return stopping ? null : { focus() {} };
        return { focus() {} };
      }, showModal() {}, close() { handlers['dialog-close'](); }, remove() {} };
    ctx.document = { activeElement: null, createElement: () => dialog, body: { appendChild() {} } };
    const host = { innerHTML: '', addEventListener(name, fn) { handlers[name] = fn; }, querySelectorAll: () => [], querySelector: () => null };
    const operation = { operation_id: '99', kind: 'sync_project', can_close: true, can_review: true, needs_review: true,
      phases: [{ phase: 'project', state: 'Uncertain', can_review: true }] };
    const api = ctx.createWorkflowRecovery({ host, getContext: () => ({ bookingId: '123', workspaceId: 1, bookingReference: '<MFSP>' }),
      execute: async args => {
        const request = JSON.parse(args.requestBody);
        if (request.action === 'status') return { success: true, operations: [operation] };
        calls.push(request); throw Error('CRM unavailable');
      } });
    await api.load();
    handlers.click({ target: { closest: () => ({ disabled: false, dataset: { recoveryAction: stopping ? 'stop' : 'review', operationId: '99', phase: 'project' } }) } });
    assert.match(dialog.innerHTML, /&lt;MFSP>/);
    assert.match(dialog.innerHTML, /<details class="workflow-recovery-dialog-details">/);
    assert.match(dialog.innerHTML, /type="checkbox" required/);
    assert.match(dialog.innerHTML, /Recovery #99/);
    const buttons = [...dialog.innerHTML.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g)];
    for (const button of buttons) assert.doesNotMatch(button[1], /\.{3}|…/);
    if (stopping) {
      assert.match(dialog.innerHTML, /does not complete unfinished steps/);
      assert.doesNotMatch(dialog.innerHTML, /A retry will not duplicate/);
      assert.match(dialog.innerHTML, />Keep open<|>Close recovery</);
    } else assert.match(dialog.innerHTML, /Allowing a retry does not start it now/);
    await form.onsubmit({ preventDefault() {} });
    assert.equal(calls.length, 0);
    fields.reviewed.checked = true;
    if (!stopping) {
      await form.onsubmit({ preventDefault() {} });
      assert.equal(calls.length, 0);
      fields.decision.value = 'retry';
    }
    await form.onsubmit({ preventDefault() {} });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].action, stopping ? 'stop' : 'review');
    assert.equal(calls[0].operationId, '99');
    assert.equal(submit.textContent, stopping ? 'Close recovery' : 'Save review');
    assert.equal(submit.disabled, false);
    assert.equal(cancel.disabled, false);
    assert.equal(feedback.role, 'alert');
    assert.equal(feedback.textContent, 'CRM unavailable');
  }
});
