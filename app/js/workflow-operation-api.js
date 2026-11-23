// Only an explicit, durably confirmed checkpoint permits another phase request.
// Transport failures and uncertain business results never trigger a replay.
function recoveryError(result) {
  const error = new Error(result?.message || "CRM did not confirm the operation. Check its status before retrying.");
  error.recovery = result;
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

async function workflowRequest(crm, request) {
  if (!crm?.FUNCTIONS?.execute) throw new Error("The authenticated recovery API is unavailable. Check CRM before repeating an operation.");
  const safeRequest = Object.fromEntries(["action", "bookingId", "operationId", "phase", "decision", "reviewed"]
    .filter(key => request?.[key] !== undefined).map(key => [key, request[key]]));
  return crm.FUNCTIONS.execute("widget_recordlease", {
    arguments: JSON.stringify({ action: "widget_operation", requestBody: JSON.stringify({ operation: "widget_workflowrecovery", requestBody: JSON.stringify(safeRequest) }) })
  });
}

async function continueWorkflow(crm, initial, bookingId, operationId, onResult) {
  let response = initial;
  // CRM bounds the service manifest to 160 blocks, plus its phase receipts.
  for (let phase = 0; phase < 200; phase++) {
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
    if (phase === 199) break;
    response = await workflowRequest(crm, { action: "resume", bookingId: String(bookingId), operationId: id });
  }
  throw recoveryError({ message: "Progress is saved. Reopen this operation to continue its remaining blocks." });
}

export async function executeWorkflowOperation(crm, request, { onProgress } = {}) {
  const observe = result => { try { onProgress?.(result); } catch (_) { /* Display feedback cannot interrupt confirmed continuation. */ } };
  return continueWorkflow(crm, await workflowRequest(crm, request), request.bookingId, request.operationId, observe);
}

const syncPhaseLabels = {
  project: ["Booking", "Reading Ezus and updating booking"],
  travelers: ["Travelers", "Importing travelers"], services: ["Services", "Updating services, suppliers and prices"],
  alternative: ["Ezus links", "Checking the Ezus alternative link"], audit: ["Activity log", "Saving synchronization history"],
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

export async function executeRecoverableFunction(crm, functionName, args, { onProgress } = {}) {
  const options = typeof args?.args === "string" ? JSON.parse(args.args || "{}") : args?.args || {};
  const report = syncProgressReporter(functionName, args, onProgress);
  const response = await crm.FUNCTIONS.execute(functionName, {
    arguments: JSON.stringify({ ...args, args: functionName === "sync_runprojectfromezus"
      ? { ...options, execution_mode: "step" } : JSON.stringify({ ...options, execution_mode: "step" }) })
  });
  return continueWorkflow(crm, response, args.bookingId, undefined, report);
}
