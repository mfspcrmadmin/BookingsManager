// Only an explicit, durably confirmed checkpoint permits another phase request.
// Transport failures and uncertain business results never trigger a replay.
function recoveryError(result, pendingRequest) {
  const error = new Error(result?.message || "CRM did not confirm the operation. Check its status before retrying.");
  error.recovery = result;
  if (pendingRequest) { error.pendingRequest = pendingRequest; error.resultUncertain = true; }
  return error;
}

function unwrapWorkflowResult(value) {
  for (let depth = 0; depth < 8; depth++) {
    if (typeof value === "string") {
      try { value = JSON.parse(value); } catch (_) { throw recoveryError({ message: "CRM returned an unreadable result. Check its status before retrying." }); }
      continue;
    }
    if (!value || typeof value !== "object") break;
    const wrapper = value.details?.output !== undefined;
    const rejected = value.error === true || value.success === false || String(value.status).toLowerCase() === "error" ||
      value.code && String(value.code).toUpperCase() !== "SUCCESS";
    if (wrapper) {
      if (rejected) throw recoveryError(value);
      value = value.details.output;
      continue;
    }
    if (value.operation_pending === true && value.checkpoint_confirmed === true &&
        value.success !== false && String(value.status).toLowerCase() !== "error" &&
        (!value.code || String(value.code).toUpperCase() === "SUCCESS")) return value;
    if (rejected) throw recoveryError(value);
    if (value.error === false || value.success === true) return value;
    break;
  }
  throw recoveryError();
}

async function workflowRequest(crm, request, onProgress) {
  if (!crm?.FUNCTIONS?.execute) throw new Error("The authenticated recovery API is unavailable. Check CRM before repeating an operation.");
  const safeRequest = Object.fromEntries(["action", "bookingId", "operationId", "phase", "decision", "reviewed", "transitionId", "preparationId", "outcome", "message"]
    .filter(key => request?.[key] !== undefined).map(key => [key, request[key]]));
  const send = () => crm.FUNCTIONS.execute("widget_recordlease", {
    arguments: JSON.stringify({ action: "widget_operation", requestBody: JSON.stringify({ operation: "widget_workflowrecovery", requestBody: JSON.stringify(safeRequest) }) })
  });
  if (request.action !== 'resume' || !/^\d+$/.test(String(request.operationId || ''))) {
    return awaitOperationResponse(send(), request.action === 'status');
  }
  for (let attempt = 0; ; attempt++) {
    try { return unwrapWorkflowResult(await awaitOperationResponse(send())); }
    catch (error) {
      const detail = error.recovery;
      // Only the server's persisted GET budget authorizes a bounded retry.
      // Generic runtime/network errors and quota failures never authorize replay.
      const transient = detail?.retry_policy_version === 1 && detail.retry_scope === 'ezus_read' &&
        detail.retryable === true && ['EZUS_READ_RETRY', 'EZUS_READ_COOLDOWN'].includes(detail.code) &&
        Number.isInteger(detail.retry_budget_remaining) && detail.retry_budget_remaining > 0 && detail.retry_budget_remaining <= 2 &&
        Number.isInteger(detail.retry_after_seconds) && detail.retry_after_seconds >= 0 && detail.retry_after_seconds <= 60;
      if (!transient || error.resultUncertain) throw error;
      if (attempt >= 2) throw recoveryError({ ...detail,
        message: 'Ezus is still taking too long to respond. Your saved synchronization progress is preserved. Continue from Pending operations in a few minutes.' });
      const id = String(request.operationId);
      if (String(detail.operation_id) !== id || String(detail.booking_id) !== String(request.bookingId)) throw error;
      try { onProgress?.({ checking_saved_progress: true, message: 'Ezus is taking longer than expected. Checking saved progress before continuing.' }); } catch (_) { /* Display only. */ }
      const status = unwrapWorkflowResult(await workflowRequest(crm, { action: 'status', bookingId: String(request.bookingId) }));
      const matches = status.operations?.filter(op => String(op.operation_id) === id);
      const operation = matches?.length === 1 ? matches[0] : null;
      // Completed operations are omitted from the pending list. Verify their
      // exact CRM record instead of treating absence as proof of completion.
      if (Array.isArray(status.operations) && matches.length === 0 && crm.API?.getRecord) {
        const saved = await awaitOperationResponse(crm.API.getRecord({ Entity: 'Widget_Operation_Steps', RecordID: id }), true);
        const header = saved?.data?.[0];
        if (String(header?.id) === id && header.Booking_ID === String(request.bookingId) &&
            header.Phase === 'operation' && header.State === 'Completed' && String(header.Kind).startsWith('sync_')) {
          return { error: false, success: true, completed: true, operation_id: id, booking_id: String(request.bookingId) };
        }
      }
      if (!operation || !String(operation.kind || '').startsWith('sync_') || operation.can_resume !== true ||
          operation.may_be_running !== false || operation.needs_review !== false || operation.obsolete === true ||
          !Array.isArray(operation.phases) || operation.phases.some(step => step.state !== 'Completed' &&
            !(step.state === 'Failed' && step.retry_safe === true))) throw error;
      // A fresh authenticated resume still rechecks the journal and acquires
      // its execution guard. Never start a replacement synchronization here.
      if (globalThis.setTimeout) await new Promise(resolve => setTimeout(resolve, detail.retry_after_seconds * 1000));
    }
  }
}

async function awaitOperationResponse(pending, readOnly = false) {
  if (!globalThis.setTimeout) return pending;
  let timer;
  try {
    return await Promise.race([pending, new Promise((_, reject) => {
      timer = setTimeout(() => reject(recoveryError({ message: "CRM is taking longer than expected. Check Pending operations before continuing." }, readOnly ? undefined : pending)), readOnly ? 30000 : 330000);
    })]);
  } finally { globalThis.clearTimeout?.(timer); }
}

async function continueWorkflow(crm, initial, bookingId, operationId, onResult) {
  let response = initial;
  // Up to 100 durable source pages, 160 service blocks and final phase receipts.
  for (let phase = 0; phase < 400; phase++) {
    const result = unwrapWorkflowResult(response);
    if (result.operation_pending !== true) {
      if (operationId && result.operation_id != null && String(result.operation_id) !== String(operationId)) {
        throw recoveryError({ message: "CRM confirmed a different recovery. Check status before making further changes." });
      }
      onResult?.(result, true);
      return result;
    }
    const id = String(result.operation_id || "");
    if (result.checkpoint_confirmed !== true || !/^\d+$/.test(id) || String(result.booking_id) !== String(bookingId) ||
        operationId && id !== String(operationId)) throw recoveryError({ message: "CRM returned an inconsistent checkpoint. Check its status before continuing." });
    operationId = id;
    onResult?.(result, false);
    if (phase === 399) break;
    response = await workflowRequest(crm, { action: "resume", bookingId: String(bookingId), operationId: id }, onResult);
  }
  throw recoveryError({ message: "Progress is saved. Reopen this operation to continue its remaining blocks." });
}

export async function executeWorkflowOperation(crm, request, { onProgress } = {}) {
  const observe = result => { try { onProgress?.(result); } catch (_) { /* Display feedback cannot interrupt confirmed continuation. */ } };
  return continueWorkflow(crm, await workflowRequest(crm, request, observe), request.bookingId, request.operationId, observe);
}

// Only the authenticated server can narrow a legacy operation's reservation.
// Unknown policy versions and incomplete responses retain the previous guard.
export function workflowBlocksResources(operation, resources) {
  const allowed = ['project', 'travelers', 'services', 'project_link'];
  if (operation.resource_policy_version === 1 && Array.isArray(operation.blocking_resources) &&
      operation.blocking_resources.every(resource => allowed.includes(resource))) {
    return resources.some(resource => operation.blocking_resources.includes(resource));
  }
  const kind = String(operation.kind || '');
  if (kind.startsWith('sync_')) {
    return resources.some(resource => kind === 'sync_full' || kind.includes(resource) ||
      resource === 'project_link' && kind.includes('services'));
  }
  if (kind === 'reservation_notice') return false;
  return true;
}

const syncPhaseLabels = {
  project: ["Booking", "Reading Ezus and updating booking"],
  travelers: ["Travelers", "Importing travelers"], services: ["Services", "Updating services, suppliers and prices"],
  alternative: ["Ezus links", "Checking the Ezus alternative link"], audit: ["Finalize sync", "Confirming the last synchronization details"],
  refresh: ["Refresh booking", "Refreshing booking data"]
};

export function syncProgressReporter(functionName, args, onProgress) {
  const config = typeof args?.args === "string" ? JSON.parse(args.args || "{}") : args?.args || {};
  const type = functionName === "sync_runprojectfromezus" ? String(args.syncType || "full").replace("travellers", "travelers") : "full";
  const options = config.options || {};
  let plan = ["project", "travelers", "services"].filter(phase => functionName === "sync_runprojectfromezus"
    ? type === "full" || type.includes(phase)
    : options[{ project: "syncProject", travelers: "syncTravelers", services: "syncServices" }[phase]] !== false);
  if (plan.includes("services")) plan.push("alternative");
  plan.push("audit");
  let confirmed = [];
  let serviceBlocks = null;
  const emit = (known, finished = false) => {
    const all = [...plan, "refresh"];
    const current = finished ? "refresh" : plan.find(phase => !confirmed.includes(phase));
    const progress = { completed: known ? confirmed.length : null, total: all.length, phase: current,
      message: known ? current === "services" && serviceBlocks
        ? "Services: " + serviceBlocks.completed + " of " + serviceBlocks.total + " blocks confirmed"
        : syncPhaseLabels[current]?.[1] || "Finalizing synchronization" : "Waiting for CRM to confirm progress",
      steps: all.map(phase => ({ id: phase, label: syncPhaseLabels[phase][0],
        state: confirmed.includes(phase) ? "done" : known && phase === current ? "current" : "pending" })) };
    try { onProgress?.(progress); } catch (_) { /* Display errors must never replay or interrupt a business writer. */ }
  };
  emit(true);
  return (result, finished) => {
    if (result.checking_saved_progress === true) {
      try { onProgress?.({ completed: confirmed.length, total: plan.length + 1, phase: 'services',
        message: result.message, steps: [...plan, 'refresh'].map(phase => ({ id: phase,
          label: syncPhaseLabels[phase][0], state: confirmed.includes(phase) ? 'done' : 'pending' })) }); } catch (_) { /* Display only. */ }
      return;
    }
    const data = result.sync_progress;
    const blocks = data?.service_blocks;
    serviceBlocks = blocks && Number.isInteger(blocks.completed) && Number.isInteger(blocks.total) && blocks.total > 0 &&
      blocks.completed >= 0 && blocks.completed <= blocks.total ? blocks : null;
    const valid = data && Array.isArray(data.phases) && data.phases.length > 0 &&
      data.phases.every(phase => phase !== "refresh" && Object.prototype.hasOwnProperty.call(syncPhaseLabels, phase)) && new Set(data.phases).size === data.phases.length &&
      Array.isArray(data.completed_phases) && new Set(data.completed_phases).size === data.completed_phases.length &&
      data.completed_phases.every(phase => data.phases.includes(phase));
    if (valid) { plan = [...data.phases]; confirmed = [...data.completed_phases]; }
    const complete = finished && result.partial !== true && result.dry_run !== true && result.completed !== false &&
      !["stepSyncErrors", "serviceSyncErrors", "inactiveStepDeleteJobErrors"].some(key => result[key]?.length);
    if (complete) confirmed = [...plan];
    emit(!!valid || complete, complete);
  };
}

export async function executeSimpleSync(crm, functionName, args, { onProgress } = {}) {
  const options = typeof args?.args === "string" ? JSON.parse(args.args || "{}") : { ...(args?.args || {}) };
  if ([true, 'true'].includes(options.options?.dryRun ?? options.dryRun)) {
    throw new Error('Dry run is not supported. No synchronization was started.');
  }
  if (!['syncprojectfromezus', 'sync_runprojectfromezus'].includes(functionName)) throw new Error('Unsupported synchronization.');
  const report = finished => {
    try { onProgress?.({completed: finished ? 1 : 0, total: 2, phase: finished ? 'refresh' : 'sync',
      message: finished ? 'Refreshing booking' : 'Synchronizing with Ezus',
      steps: [{id:'sync',label:'Synchronize with Ezus',state:finished ? 'done' : 'current'},
        {id:'refresh',label:'Refresh booking',state:finished ? 'current' : 'pending'}]}); } catch (_) { /* Display only. */ }
  };
  report(false);
  delete options.execution_mode;
  delete options.operation_id;
  delete options.operationId;
  // One deliberate click, one execution. Never resume or retry an import here.
  const pending = crm.FUNCTIONS.execute(functionName, {
    arguments: JSON.stringify({ ...args, args: functionName === 'sync_runprojectfromezus' ? options : JSON.stringify(options) })
  });
  let timer;
  try {
    const response = await (globalThis.setTimeout ? Promise.race([pending, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Synchronization has not returned a confirmed result. Check CRM before synchronizing again.')), 330000);
    })]) : pending);
    const result = unwrapWorkflowResult(response);
    if (result.operation_pending === true || result.partial === true || result.completed === false) {
      throw new Error(result.message || 'Synchronization was not fully confirmed. Check CRM before synchronizing again.');
    }
    report(true);
    return result;
  } finally { globalThis.clearTimeout?.(timer); }
}
