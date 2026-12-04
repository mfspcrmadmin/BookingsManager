import { executeWorkflowOperation, executeSimpleSync } from "./workflow-operation-api.js";
import { assertEzusSyncConfirmed } from "./ezus-sync-guard.js";
import { validateBookingDates } from "./booking-dates.js";
// Execute with the embedded CRM session: the OAuth connection owner must not
// become the author of another user's Blueprint transition.
export async function executeNativeBlueprint(args, crm = globalThis.ZOHO?.CRM, options = {}) {
  const fail = message => ({ success: false, message });
  if (typeof crm?.API?.updateBluePrint !== "function" || typeof crm?.API?.getBluePrint !== "function") {
    return fail("CRM cannot execute this action with your session. Reload the widget; no shared-user fallback was used.");
  }
  const user = JSON.parse(args.actionUserJSON || "{}");
  if (!user.id || !user.email || !user.name) return fail("Could not identify the current user. Reload the widget.");
  const config = { Entity: args.moduleApiName, RecordID: String(args.recordId) };
  const bounded = async (pending, milliseconds = 90000) => {
    if (!globalThis.setTimeout) return pending;
    let timer;
    try { return await Promise.race([pending, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("CRM did not respond in time. Check Pending operations before continuing.")), milliseconds);
    })]); } finally { clearTimeout(timer); }
  };
  const read = async () => {
    const response = await bounded(crm.API.getBluePrint(config));
    if (!response?.blueprint?.process_info || !Array.isArray(response.blueprint.transitions)) throw new Error("Could not verify your current Blueprint permissions.");
    return response.blueprint;
  };
  const bp = await read();
  const transition = bp.transitions.find(item => String(item.id) === String(args.transitionId));
  if (!transition || transition.criteria_matched === false || String(transition.type || transition.trigger_type || "manual") !== "manual") return fail("This transition is no longer available for your user.");
  const currentState = String(bp.process_info.field_value || "");
  if (args.expectedCurrentState && currentState.toLowerCase() !== args.expectedCurrentState.toLowerCase()) return fail("The booking changed state. Refresh before continuing.");
  const data = JSON.parse(args.transitionDataJson || "{}");
  const quotation = args.moduleApiName === "Deals" && ["616617000135728037", "616617000162599024"].includes(String(args.transitionId));
  let quotationId = "", preparation;
  const journal = (action, extra = {}) => executeWorkflowOperation(crm, {
    action, bookingId: String(args.recordId), operationId: quotationId || undefined,
    transitionId: String(args.transitionId), ...extra
  });
  const recordFailure = async (phase, message, outcome = "unknown") => {
    if (!quotationId) return;
    try { await journal("quotation_outcome", { phase, message, outcome }); }
    catch (_) { /* The durable claim remains pending. Never repeat an uncertain write. */ }
  };
  const progress = message => { try { options.onProgress?.({ message }); } catch (_) { /* Display only. */ } };
  if (quotation) {
    // Validate saved CRM data before recording intent or starting preparation.
    // This also covers existing-project routes that bypass the creation form.
    try {
      if (typeof crm.API.getRecord !== "function") throw new Error("Could not verify the booking dates. Reload the booking before continuing.");
      const saved = await bounded(crm.API.getRecord(config));
      const booking = saved?.data?.[0];
      if (!booking || String(booking.id) !== String(args.recordId)) throw new Error("Could not verify the booking dates. Reload the booking before continuing.");
      validateBookingDates(booking);
    } catch (error) {
      return { ...fail(error.message), requires_input: error.requires_input === true, stage: error.stage || "preflight", field: error.field };
    }
    try {
      progress("Checking the linked project and pending Quotation");
      const intent = await journal("quotation_begin");
      if (intent.transition_completed === true) return { success: true, transition_completed: true, message: intent.message };
      quotationId = String(intent.operation_id || "");
      if (!/^\d+$/.test(quotationId) || String(intent.booking_id) !== String(args.recordId) || String(intent.transition_id) !== String(args.transitionId)) {
        throw new Error("CRM did not confirm this booking's Quotation recovery identity.");
      }
      const readiness = await journal("resume");
      if (readiness.transition_completed === true) return { success: true, transition_completed: true, message: readiness.message };
      if (readiness.native_transition_required !== true) throw new Error("Check the previous Quotation result before continuing.");
      progress("Verifying the project, WorkDrive folder and Desk ticket");
      preparation = await executeWorkflowOperation(crm, { action: readiness.preparation_id ? "resume" : "prepare_start", bookingId: String(args.recordId), operationId: readiness.preparation_id ? String(readiness.preparation_id) : undefined }, {
        onProgress: result => progress(result.desk_completed ? "Preparation confirmed. Checking Quotation permissions"
          : result.workdrive_completed ? "Updating the Desk ticket" : result.project_confirmed ? "Checking the WorkDrive folder" : "Verifying the linked Ezus project")
      });
      if (preparation?.error !== false || preparation?.project_confirmed !== true || preparation?.workdrive_completed !== true || preparation?.desk_completed !== true || !/^\d+$/.test(String(preparation.operation_id || ""))) {
        throw new Error(preparation?.message || "Project, WorkDrive and Desk preparation was not confirmed.");
      }
    } catch (error) {
      if (error.recovery?.stage === "validate_dates" || error.recovery?.requires_input) {
        if (quotationId) await recordFailure("validation", error.message, "rejected");
        return { ...fail(error.message), requires_input: true, stage: "validate_dates", field: error.recovery.field };
      }
      await recordFailure("preparation", error.message);
      return { ...fail("The existing project is preserved. Continue from Pending operations. " + error.message), operation_id: quotationId, project_preparation: error.recovery || preparation };
    }
  }
  const bookingWon = args.moduleApiName === "Deals" && (
    ["616617000135728045", "616617000160099115"].includes(String(args.transitionId)) ||
    /^(?:New\s+Booking\s+Won|Auto[\s-]*Assign(?:\s+Booking\s+Won)?)$/i.test(String(transition.name || "").trim()));
  if (bookingWon) {
    try {
      const sync = await executeSimpleSync(crm, "syncprojectfromezus", {
        bookingId: String(args.recordId), args: JSON.stringify({
          options: { syncProject: true, syncTravelers: true, syncServices: true, dryRun: false, skipDeletes: false }
        })
      }, { onProgress: options.onProgress });
      assertEzusSyncConfirmed(sync);
      if (sync.success !== true || sync.completed !== true) {
        throw new Error("CRM did not confirm the complete synchronization.");
      }
    } catch (error) {
      return { ...fail("Synchronization could not be completed. Booking Won was not executed; the booking remains in its previous stage. " + error.message),
        synchronization_failed: true, transition_completed: false, sync_error: error.message };
    }
  }
  data.Notes = [data.Notes, `Widget action requested by: ${user.name} <${user.email}>; CRM user ID: ${user.id}; Transition: ${transition.name} (${transition.id}).`].filter(Boolean).join("\n\n");
  // Preparations can take time. Recheck immediately before the only mutation.
  let gate;
  try { gate = await read(); }
  catch (error) {
    await recordFailure("permissions", error.message);
    return fail(error.message);
  }
  if (String(gate.process_info.field_value || "") !== currentState || !gate.transitions.some(item => String(item.id) === String(args.transitionId) && item.criteria_matched !== false && String(item.type || item.trigger_type || "manual") === "manual")) {
    await recordFailure("permissions", "The workflow changed during preparation. No transition was executed.");
    return fail("The workflow changed during preparation. Refresh; no transition was executed.");
  }
  if (quotation) {
    try {
      const claim = await journal("quotation_claim", { preparationId: String(preparation.operation_id) });
      if (claim.transition_completed === true) return { success: true, transition_completed: true, message: claim.message };
      if (!/^\d+$/.test(String(claim.step_id || "")) || claim.skip === true || claim.skipped === true) throw new Error("The previous transition must be checked before another request.");
    } catch (error) { return { ...fail(error.message), operation_id: quotationId }; }
  }
  let result;
  if (bookingWon) {
    try { options.onProgress?.({ phase: "transition", message: "Synchronization confirmed. Updating booking status" }); }
    catch (_) { /* Display feedback cannot interrupt or repeat the transition. */ }
  }
  if (quotation) progress("Preparation confirmed. Updating Quotation in CRM");
  let nativeError;
  try {
    result = await bounded(crm.API.updateBluePrint({ ...config, BlueprintData: { blueprint: [{ transition_id: String(args.transitionId), data }] } }));
  } catch (error) {
    nativeError = error;
  }
  if (quotation) {
    progress("Checking the resulting booking status in CRM");
    try {
      const confirmed = await journal("quotation_confirm");
      if (confirmed.transition_completed === true) return { success: true, transition_completed: true, native_result: result, operation_id: quotationId, message: confirmed.message };
    } catch (_) { /* Verify server state even after a lost or partial native response. */ }
    const rejected = !nativeError && result?.status === "error" && result?.code && !/TIMEOUT|INTERNAL|SERVER|UNKNOWN/i.test(String(result.code));
    const message = [nativeError?.message || result?.message || "Quotation was not confirmed in CRM.", result?.code, result?.details?.api_name].filter(Boolean).join(" ? ");
    await recordFailure("quotation", message, rejected ? "rejected" : "unknown");
    return { ...fail(message + " Check Pending operations; the project will be reused."), operation_id: quotationId, transition_outcome_unknown: !rejected };
  }
  if (nativeError) {
    // A lost response does not establish that the write failed. Never retry.
    return { success: false, transition_outcome_unknown: true, message: "CRM did not confirm the result. Check the booking history before any further action; do not repeat the transition." };
  }
  const success = result?.status === "success" && String(result?.code || "SUCCESS").toUpperCase() === "SUCCESS";
  const payload = { success, result, message: result?.message || "CRM did not confirm the transition." };
  if (success && !/partially/i.test(result.message || "") && args.moduleApiName === "Deals" && /^Assign Reservation$/i.test(transition.name || "")) {
    payload.transition_completed = true;
    try {
      const output = await executeWorkflowOperation(crm, { action: "assignment_start", bookingId: String(args.recordId) });
      payload.reservation_assignment = output;
      if (output?.error !== false) throw new Error(output?.message || "CRM did not confirm the reservation assignment follow-up.");
    } catch (error) {
      payload.success = false;
      if (error.recovery) payload.reservation_assignment = error.recovery;
      payload.message = "The transition completed, but its assignment follow-up needs review. " + error.message;
    }
  }
  return payload;
}
