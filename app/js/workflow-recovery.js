import { escapeHtml } from "./utils.js";

const labels = {
  project_quotation: "Complete Quotation", quotation: "Quotation in CRM", project_creation: "Ezus project creation", project_preparation: "Project preparation",
  reservation_assignment: "Reservation assignment", auto_assignment: "Automatic assignment",
  booking_won_followup: "Booking confirmation follow-up", reservation_notice: "Assignment emails",
  sync_full: "Full Ezus sync", sync_project: "Project sync",
  sync_travelers: "Traveler sync", sync_services: "Service sync",
  sync_project_travelers: "Project and traveler synchronization", sync_project_services: "Project and service synchronization",
  sync_travelers_services: "Traveler and service synchronization",
  ezus_create: "Create Ezus project", project: "Project sync", workdrive: "WorkDrive folder", desk: "Desk ticket",
  travelers: "Travelers", services: "Services", alternative: "Alternative link", audit: "Finalize sync", refresh: "Refreshing booking",
  representative: "Reservation Rep", priority: "Priority", owners: "CRM and Desk owners", ezus_stage: "Ezus stage",
  sync: "Synchronization", notifications: "Notifications", reservation: "Reservation email", sales: "Sales email"
};
const phasePlans = {
  project_quotation: ["quotation"], project_creation: ["ezus_create"], project_preparation: ["project", "workdrive", "desk"],
  reservation_assignment: ["owners", "ezus_stage", "notifications"],
  auto_assignment: ["representative", "priority", "owners", "ezus_stage", "sync", "notifications"],
  booking_won_followup: ["priority", "ezus_stage", "sync", "notifications"], reservation_notice: ["reservation", "sales"]
};

const spinner = '<span class="workflow-recovery-spinner" aria-hidden="true"></span>';
const actionLabels = { stop: "Closing recovery", review: "Saving review", resume: "Continuing operation" };

export function parseWorkflowRecoveryResult(value) {
  for (let depth = 0; depth < 8; depth++) {
    if (typeof value === "string") { try { value = JSON.parse(value); } catch (_) { throw new Error("CRM returned an unreadable recovery result. Check its status before trying again."); } continue; }
    if (!value || typeof value !== "object" || Array.isArray(value)) break;
    if (value.error === true || value.success === false || String(value.status).toLowerCase() === "error" ||
        value.code && String(value.code).toUpperCase() !== "SUCCESS") {
      throw new Error(value.message || "CRM could not confirm this recovery request. Check its status before trying again.");
    }
    if (value.details?.output !== undefined) { value = value.details.output; continue; }
    if (value.success === true || value.error === false) return value;
    break;
  }
  throw new Error("CRM returned an unreadable recovery result. Check its status before trying again.");
}

export function workflowRecoveryMarkup({ operations = [], error = "", loading = false, busy = false, pendingAction = "", modalOpen = false, activeOperationId = "", operationErrors = {}, expandedOperationIds = [] } = {}) {
  if (!operations.length && !error && !loading && !busy) {
    return '<details class="workflow-recovery-empty"><summary>Pending operations <span>None</span></summary>' +
      '<div class="workflow-recovery-heading"><p>No pending operations.</p><button class="button tertiary compact" type="button" data-recovery-action="refresh">Refresh status</button></div></details>';
  }
  const disabled = busy || loading ? " disabled" : "";
  const suggestPreparationFirst = operations.some(op => op.kind === "project_preparation") && operations.some(op => String(op.kind).startsWith("sync_"));
  const displayedOperations = suggestPreparationFirst ? [...operations].sort((a, b) => Number(b.kind === "project_preparation") - Number(a.kind === "project_preparation")) : operations;
  const cards = displayedOperations.map(op => {
    const id = escapeHtml(String(op.operation_id));
    const continuing = busy && pendingAction === "resume" && String(op.operation_id) === activeOperationId;
    const failure = operationErrors[String(op.operation_id)] || op.last_failure?.message || op.phases?.find(step => step.message && step.state !== "Completed")?.message;
    const opened = continuing || failure || expandedOperationIds.includes(String(op.operation_id)) ? ' open' : '';
    const failureMarkup = failure ? '<div class="workflow-recovery-error" role="alert"><strong>Could not continue</strong><p>' + escapeHtml(failure) + '</p></div>' : '';
    const plan = phasePlans[op.kind] || (String(op.kind).startsWith("sync_")
      ? ["project", "travelers", "services"].filter(phase => op.kind === "sync_full" || String(op.kind).includes(phase)).concat(String(op.kind).includes("services") || op.kind === "sync_full" ? ["alternative", "audit"] : ["audit"]) : []);
    const known = op.phases || [];
    const ordered = plan.map(phase => known.find(step => step.phase === phase) || { phase, state: "Not started", can_review: false })
      .concat(known.filter(step => !plan.includes(step.phase)))
      .concat(continuing ? [{ phase: "refresh", state: "Not started", can_review: false }] : []);
    const confirmedCount = ordered.filter(step => step.state === "Completed").length;
    const focus = ordered.find(step => step.state === "Started" || step.state === "Uncertain")
      || ordered.find(step => step.state !== "Completed" && step.state !== "Not started")
      || ordered.find(step => step.state !== "Completed");
    const phaseName = step => labels[step.phase] || (step.phase === "services_plan" ? "Prepare service blocks"
      : /^services_b\d+$/.test(step.phase) ? "Service block " + (Number(step.phase.slice(10)) + 1) : step.phase);
    const stateName = step => step.state === "Completed" ? "Confirmed" : step.state === "Not started" ? "Not started"
      : step.state === "Started" ? "Result pending" : step.state === "Uncertain" ? "Check result" : "Needs attention";
    const reviewButton = step => step?.can_review && !op.may_be_running && step.state !== "Completed"
      ? '<button class="button secondary compact" type="button" aria-label="Review ' + escapeHtml(phaseName(step).toLowerCase()) + ' result" data-recovery-action="review" data-operation-id="' + id + '" data-phase="' + escapeHtml(step.phase) + '"' + disabled + '>Review result</button>' : '';
    const phases = ordered.map(step => {
      const active = continuing && step === focus;
      const color = step.state === "Completed" ? 'confirmed' : active || step.state === "Started" ? 'running'
        : step.state === "Uncertain" || step.state === "Failed" ? 'attention' : 'pending';
      return '<li><span>' + escapeHtml(phaseName(step)) + '</span><span class="workflow-recovery-state is-' + color + '"' + (active ? ' role="status" aria-live="polite"' : '') + '>' +
      (active && !modalOpen ? spinner : '') + (active ? 'In progress' : stateName(step)) + '</span>' +
      (step === focus ? '' : reviewButton(step)) + '</li>';
    }).join("");
    const running = op.may_be_running;
    const needsReview = op.needs_review || ordered.some(step => step.state === "Uncertain" || step.state === "Failed" && !op.can_resume);
    if (String(op.kind).startsWith('sync_') && op.can_resume && !continuing && !running && !needsReview && !op.obsolete &&
        known.every(step => step.state === 'Completed' || step.state === 'Failed' && step.retry_safe === true)) {
      return '<article class="workflow-recovery-card" data-operation-id="' + id + '">' +
        '<div class="workflow-recovery-card-heading"><h3>Synchronization not completed</h3></div>' +
        '<p class="workflow-recovery-summary">Press Sync to start again.</p>' +
        (failure ? '<details class="workflow-recovery-steps" data-operation-id="' + id + '"' + opened + '><summary>Details</summary>' + failureMarkup + '</details>' : '') + '</article>';
    }
    if (op.requires_admin_review && !running) {
      return '<article class="workflow-recovery-card" data-operation-id="' + id + '">' +
        '<div class="workflow-recovery-card-heading"><h3>Synchronization paused</h3><span class="workflow-recovery-badge is-review">Needs help</span></div>' +
        '<p class="workflow-recovery-summary">Saved changes are kept. ' + (op.can_review ? 'Review the interrupted step before continuing.' : 'Contact Administration to finish this sync.') + '</p>' +
        failureMarkup + '<details class="workflow-recovery-steps" data-operation-id="' + id + '"' + opened + '><summary>' + (op.can_review ? 'Administrator tools' : 'Details') + '</summary>' +
        '<ul>' + phases + '</ul>' + (focus ? reviewButton(focus) : '') +
        '<p class="workflow-recovery-meta">' + escapeHtml(labels[op.kind] || op.kind) + ' · #' + id + '</p>' +
        (op.can_close ? '<button type="button" class="button tertiary compact" data-recovery-action="stop" data-operation-id="' + id + '"' + disabled + '>Close recovery</button>' : '') +
        '</details></article>';
    }
    const continuingLabel = String(op.kind).startsWith("sync_") ? "Synchronizing" : "Continuing";
    const status = continuing ? continuingLabel : running ? "Result pending" : op.obsolete ? "Earlier workflow stage" : failure ? "Blocked" : needsReview ? "Needs review" : op.can_resume ? "Ready to continue" : "Check status";
    let instruction = "";
    if (focus && needsReview && !running) {
      const phase = focus.phase;
      const system = ["reservation", "sales", "notifications"].includes(phase) ? "the recipients' mailboxes"
        : phase === "workdrive" ? "CRM and WorkDrive" : phase === "desk" || phase === "owners" ? "CRM and Desk"
        : ["project", "ezus_create", "travelers", "services", "alternative", "ezus_stage", "sync"].includes(phase) ? "CRM and Ezus" : "CRM";
      instruction = "Check the result in " + system + ".";
    }
    const summary = continuing ? (focus ? "Current step: " + phaseName(focus) : "Refreshing booking")
      : running ? "This step may still be running. Refresh its status before continuing."
      : op.obsolete ? "This follow-up belongs to an earlier workflow stage. Review its remaining tasks before closing it; do not repeat the transition."
      : op.can_resume ? "Completed steps will be skipped."
      : "Refresh status to see the next step.";
    return '<article class="workflow-recovery-card" data-operation-id="' + id + '">' +
      '<div class="workflow-recovery-card-heading"><h3>' + escapeHtml(labels[op.kind] || op.kind) + '</h3><span class="workflow-recovery-badge' +
      (failure || needsReview && !running ? ' is-review' : op.can_resume ? ' is-ready' : '') + '">' + status + '</span></div>' +
      failureMarkup +
      (op.resource_policy_version === 1 && Array.isArray(op.blocking_resources) && !op.blocking_resources.includes('services')
        ? '<p class="workflow-recovery-summary">Service editing is available. This follow-up is tracked separately.</p>' : '') +
      (ordered.length && (op.kind === "project_preparation" || continuing || confirmedCount > 0) ? '<div class="workflow-recovery-progress" role="status" aria-live="polite"><progress max="' + ordered.length + '" value="' + confirmedCount + '" aria-label="Completed steps"></progress><span>' + confirmedCount + ' of ' + ordered.length + ' complete</span></div>' : '') +
      (running || op.obsolete || !needsReview ? '<p class="workflow-recovery-summary">' + escapeHtml(summary) + '</p>' : '') +
      (focus && (needsReview || running) ? '<div class="workflow-recovery-focus"><div><strong>' + escapeHtml(phaseName(focus)) +
        '</strong>' + (instruction ? '<p>' + escapeHtml(instruction) + '</p>' : '<span class="workflow-recovery-state">' + stateName(focus) + '</span>') + '</div>' + reviewButton(focus) + '</div>' : '') +
      (!op.can_review && needsReview && !running ? '<p class="workflow-recovery-help">The initiator or an Administrator can review this result.</p>' : '') +
      '<details class="workflow-recovery-steps" data-operation-id="' + id + '"' + opened + '><summary>Steps and details</summary><ul>' + phases + '</ul>' +
      '<p class="workflow-recovery-meta">' + (op.initiator ? 'Started by ' + escapeHtml(op.initiator) + '<br>' : '') + 'Recovery <span class="workflow-recovery-id">#' + id + '</span></p></details>' +
      (op.can_resume || op.can_close ? '<footer class="workflow-recovery-footer">' +
        (op.can_close ? '<span class="workflow-recovery-saved"><span aria-hidden="true">&#10003;</span>Closing keeps saved changes</span>' : '') +
        '<div class="workflow-recovery-buttons">' +
        (op.can_close ? '<span class="workflow-recovery-close-help"><button type="button" class="button tertiary compact" aria-describedby="close-recovery-help-' + id + '" data-recovery-action="stop" data-operation-id="' + id + '"' + disabled + '><span>Close recovery</span><svg class="workflow-recovery-info" aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><circle cx="10" cy="10" r="7.25"/><path d="M10 9v4.5"/><circle cx="10" cy="6.3" r=".85" fill="currentColor" stroke="none"/></svg></button><span class="workflow-recovery-tooltip" role="tooltip" id="close-recovery-help-' + id + '">Stops tracking this operation. Saved changes stay; unfinished steps are not completed.</span></span>' : '') +
        (op.can_resume ? '<button type="button" class="button primary compact workflow-recovery-continue" data-recovery-action="resume" data-operation-id="' + id + '"' + disabled + '>' + (continuing ? continuingLabel : 'Continue') + ' <span aria-hidden="true">&#8594;</span></button>' : '') +
        '</div></footer>' : '') + '</article>';

  }).join("");
  const heading = operations.length && operations.every(op => String(op.kind).startsWith("sync_")) ? "Synchronization status" : "Pending operations";
  return '<div class="workflow-recovery-heading"><strong>' + heading + (operations.length ? ' <span class="workflow-recovery-count">' + operations.length + '</span>' : '') + '</strong>' +
    '<button class="button tertiary compact" type="button" data-recovery-action="refresh"' + disabled + '>' + (loading && !modalOpen ? spinner + 'Checking status' : 'Refresh status') + '</button></div>' +
    (suggestPreparationFirst ? '<p class="workflow-recovery-order"><strong>Suggested order</strong><span>Project preparation &#8594; Ezus sync</span></p>' : '') +
    (busy && !modalOpen && !(pendingAction === "resume" && operations.some(op => String(op.operation_id) === activeOperationId)) ? '<p class="workflow-recovery-activity" role="status">' + spinner + escapeHtml(actionLabels[pendingAction] || "Working") + '</p>' : '') +
    (error ? '<p role="alert">' + escapeHtml(error) + '</p>' : '') +
    (cards ? '<div class="workflow-recovery-list">' + cards + '</div>' : (loading ? modalOpen ? '' : '<p role="status">Checking pending operations</p>' : !error ? '<p>No pending operations.</p>' : ''));
}

export function createWorkflowRecovery({ host, getContext, execute, beforeResume = () => {}, refresh = async () => {}, continueNative = async () => { throw new Error("Reopen the booking workflow to complete Quotation."); }, report = () => {} }) {
  let sequence = 0, operations = [], busy = false, loading = false, error = "", dialog, focusAnchor, pendingAction = "", activeOperationId = "";
  const operationErrors = {}, expandedOperations = new Set();
  const same = snapshot => { const current = getContext(); return current.bookingId === snapshot.bookingId && current.workspaceId === snapshot.workspaceId; };
  const render = () => {
    if (!host) return;
    const opened = new Set([...(host.querySelectorAll?.('details[open][data-operation-id]') || [])].map(item => item.dataset.operationId));
    const active = globalThis.document?.activeElement;
    if (active && host.contains?.(active) && active.dataset?.recoveryAction) focusAnchor = { ...active.dataset };
    else if (active && active !== globalThis.document?.body && !host.contains?.(active)) focusAnchor = null;
    host.hidden = !getContext().bookingId;
    host.setAttribute?.("aria-busy", String(busy || loading));
    host.innerHTML = workflowRecoveryMarkup({ operations, busy, loading, error, pendingAction, modalOpen: !!dialog, activeOperationId, operationErrors, expandedOperationIds: [...expandedOperations] });
    for (const card of host.querySelectorAll?.('details[data-operation-id]') || []) if (opened.has(card.dataset.operationId)) card.open = true;
    if (focusAnchor && (!globalThis.document?.activeElement || globalThis.document.activeElement === globalThis.document.body)) {
      const target = [...(host.querySelectorAll?.('[data-recovery-action]') || [])].find(item => !item.disabled &&
        ['recoveryAction', 'operationId', 'phase'].every(key => item.dataset[key] === focusAnchor[key]));
      if (target) { target.focus({ preventScroll: true }); focusAnchor = null; }
      else if (!busy && !loading) focusAnchor = null;
    }
  };
  async function request(action, snapshot, data = {}, options = {}) {
    return parseWorkflowRecoveryResult(await execute({ requestBody: JSON.stringify({ ...data, action, bookingId: snapshot.bookingId }) }, options));
  }
  async function load() {
    const snapshot = { ...getContext() }, ticket = ++sequence;
    if (!snapshot.bookingId) { reset(); return; }
    loading = true; error = ""; render();
    try {
      const result = await request("status", snapshot);
      if (!same(snapshot) || ticket !== sequence) return;
      if (!Array.isArray(result.operations)) throw new Error("CRM did not return a complete recovery list. Try checking its status again.");
      const ids = result.operations.map(op => String(op.operation_id || ""));
      if (ids.some(id => !/^\d+$/.test(id)) || new Set(ids).size !== ids.length) throw new Error("CRM returned ambiguous recovery identities. Reload before changing a recovery.");
      operations = [...result.operations].sort((a, b) => String(b.operation_id).localeCompare(String(a.operation_id)));
    } catch (cause) {
      if (same(snapshot) && ticket === sequence) { error = cause.message; operations = []; }
    } finally {
      if (same(snapshot) && ticket === sequence) { loading = false; render(); }
    }
  }
  function reset() { sequence++; operations = []; error = ""; loading = false; expandedOperations.clear(); for (const id of Object.keys(operationErrors)) delete operationErrors[id]; if (dialog && !busy) dialog.close(); render(); }
  async function perform(action, operationId, data = {}) {
    if (busy) return;
    const snapshot = { ...getContext() };
    if (!snapshot.bookingId) throw new Error("Load the booking before reviewing an operation.");
    delete operationErrors[String(operationId)];
    if (action === "resume") expandedOperations.add(String(operationId));
    pendingAction = action; activeOperationId = String(operationId); busy = true; render();
    try {
      if (action === "resume") await beforeResume(snapshot.bookingId);
      if (!same(snapshot)) throw new Error("The booking changed. Reopen recovery on the correct booking.");
      let result = await request(action, snapshot, { ...data, operationId }, { onProgress: result => {
        if (action !== "resume" || !same(snapshot) || activeOperationId !== String(operationId)) return;
        const selected = operations.find(op => String(op.operation_id) === String(operationId));
        const progress = result.sync_progress || (selected?.kind === "project_preparation" && result.kind === "project_preparation"
          ? { phases: ["project", "workdrive", "desk"], completed_phases: [
            ...(result.project_confirmed === true ? ["project"] : []),
            ...(result.workdrive_completed === true ? ["workdrive"] : []),
            ...(result.desk_completed === true ? ["desk"] : [])] } : null);
        if (!Array.isArray(progress?.phases) || !Array.isArray(progress.completed_phases) ||
            !progress.phases.length || new Set(progress.phases).size !== progress.phases.length ||
            progress.phases.some(phase => !(selected?.kind === "project_preparation" ? ["project", "workdrive", "desk"] : ["project", "travelers", "services", "alternative", "audit"]).includes(phase)) ||
            progress.completed_phases.some(phase => !progress.phases.includes(phase))) return;
        operations = operations.map(op => String(op.operation_id) !== String(operationId) ? op : { ...op,
          phases: progress.phases.map(phase => progress.completed_phases.includes(phase)
            ? { phase, state: "Completed", can_review: false }
            : op.phases?.find(step => step.phase === phase) || { phase, state: "Not started", can_review: false }) });
        render();
      } });
      if (!same(snapshot)) return result;
      if (action === "resume" && (result.native_transition_required === true || ["project_creation", "project_preparation"].includes(operations.find(op => String(op.operation_id) === String(operationId))?.kind))) {
        result = await continueNative(snapshot.bookingId, result);
        if (!same(snapshot)) return result;
      }
      report(result.message || (action === "resume" ? "The remaining operation steps completed." : "Recovery review recorded."));
      if (action === "resume") {
        try {
          if (await refresh(snapshot.bookingId) === false && same(snapshot)) report("The operation completed. Save or cancel your new edits, then refresh the booking.", true);
        } catch (cause) {
          throw new Error("The operation completed, but the booking could not be refreshed. Refresh it before further changes. " + cause.message);
        }
      }
      return result;
    } catch (cause) {
      if (same(snapshot)) {
        const selected = operations.find(op => String(op.operation_id) === String(operationId));
        const message = cause.recovery?.context_changed && !cause.recovery?.context_reason
          ? String(selected?.kind).startsWith('sync_') && selected?.can_resume && !selected?.needs_review && !selected?.may_be_running
            ? "The source data changed. Press Sync to start again. Existing saved changes are kept."
            : "The source data changed. This recovery cannot continue with its previous snapshot. Completed steps are kept. Ask Administration to review this recovery before starting a new sync."
          : cause.message || "The result could not be confirmed. Refresh status before trying again.";
        operationErrors[String(operationId)] = message;
        report((labels[selected?.kind] || "Operation") + ": " + message + " See Steps and details in its card. Recovery #" + operationId, true);
      }
      throw cause;
    } finally {
      busy = false; pendingAction = ""; activeOperationId = "";
      // Refreshing this booking creates a new workspace ID. Clear the activity
      // already rendered by its status request even when the old snapshot ended.
      render();
      if (same(snapshot)) await load();
    }
  }
  function review(operationId, phase, stop = false) {
    const snapshot = { ...getContext() }, previous = document.activeElement;
    if (dialog || busy || loading) return;
    const selected = operations.find(op => String(op.operation_id) === String(operationId));
    if (!selected || !(stop ? selected.can_close : selected.phases?.some(step => step.phase === phase && step.can_review))) {
      report("This recovery changed. Check its status before reviewing it.", true); return;
    }
    const targetId = String(selected.operation_id);
    dialog = document.createElement("dialog");
    dialog.className = "workflow-recovery-dialog";
    dialog.setAttribute("aria-labelledby", "workflow-recovery-title");
    dialog.setAttribute("aria-describedby", "workflow-recovery-description");
    const submitLabel = stop ? "Close recovery" : "Save review";
    dialog.innerHTML = '<form><header class="workflow-recovery-dialog-heading"><span class="workflow-recovery-dialog-icon" aria-hidden="true">' + (stop ? '✓' : '?') + '</span><div><h3 id="workflow-recovery-title">' + (stop ? 'Close recovery?' : 'Review result') + '</h3>' +
      '<p>' + (stop ? 'Stop tracking this operation.' : escapeHtml(labels[phase] || phase)) + '</p></div></header>' +
      '<div class="workflow-recovery-target"><strong>' + escapeHtml(labels[selected.kind] || selected.kind) + '</strong>' +
      (snapshot.bookingReference ? '<span>' + escapeHtml(snapshot.bookingReference) + '</span>' : '') + '</div>' +
      '<p id="workflow-recovery-description">' + (stop ? 'Saved changes stay in CRM, Ezus and Desk. Closing recovery does not complete unfinished steps.' : 'Check the result before choosing. Allowing a retry does not start it now.') + '</p>' +
      (stop ? '' : '<label>What happened?<select name="decision" required><option value="" disabled selected>Choose a result</option><option value="confirm">Completed — keep the result</option><option value="retry">Not completed — allow a retry</option></select></label>') +
      '<label class="workflow-recovery-check"><input name="reviewed" type="checkbox" required><span>' + (stop ? 'I checked this operation and want to close its recovery.' : 'I checked the result. A retry will not duplicate completed work.') + '</span></label>' +
      '<details class="workflow-recovery-dialog-details"><summary>Reference details</summary><p>Recovery #' + escapeHtml(targetId) + '<br>Booking #' + escapeHtml(snapshot.bookingId) + '</p></details>' +
      '<p data-feedback role="status" aria-live="polite"></p><div class="workflow-recovery-actions"><button class="button tertiary compact" type="button" data-cancel>Keep open</button><button class="button secondary compact" type="submit">' + submitLabel + '</button></div></form>';
    const form = dialog.querySelector("form"), feedback = dialog.querySelector("[data-feedback]"), submit = form.querySelector('[type="submit"]');
    if (!stop) dialog.querySelector("[data-cancel]").textContent = "Cancel";
    dialog.querySelector("[data-cancel]").onclick = () => { if (!busy) dialog.close(); };
    dialog.addEventListener("cancel", event => { if (busy) event.preventDefault(); });
    dialog.addEventListener("close", () => {
      dialog.remove(); dialog = null;
      render();
      if (previous?.isConnected) previous.focus();
      else {
        const card = [...(host?.querySelectorAll("details[data-operation-id]") || [])].find(item => item.dataset.operationId === operationId);
        (card?.querySelector("summary") || host?.querySelector('[data-recovery-action="refresh"]'))?.focus({ preventScroll: true });
      }
    }, { once: true });
    form.onsubmit = async event => {
      event.preventDefault();
      if (busy || !form.reportValidity()) return;
      if (!same(snapshot)) { feedback.textContent = "The booking changed. Close this dialog and reopen recovery."; return; }
      submit.disabled = true;
      submit.innerHTML = spinner + (stop ? "Closing recovery" : "Saving review");
      form.setAttribute("aria-busy", "true");
      for (const control of form.querySelectorAll("input, select, [data-cancel]")) control.disabled = true;
      try {
        await perform(stop ? "stop" : "review", targetId, { phase, reviewed: form.elements.reviewed.checked, decision: stop ? "stop" : form.elements.decision.value });
        dialog?.close();
      } catch (cause) { feedback.setAttribute?.("role", "alert"); feedback.textContent = cause.message; }
      finally {
        submit.disabled = false; submit.textContent = submitLabel; form.setAttribute("aria-busy", "false");
        for (const control of form.querySelectorAll("input, select, [data-cancel]")) control.disabled = false;
      }
    };
    document.body.appendChild(dialog); dialog.showModal(); (dialog.querySelector("select") || dialog.querySelector('input[type="checkbox"]')).focus();
  }
  host?.addEventListener("booking-recovery-refresh", () => { void load(); });
  host?.addEventListener("booking-recovery-reset", reset);
  host?.addEventListener("click", event => {
    const button = event.target.closest?.("[data-recovery-action]");
    if (!button || button.disabled || busy) return;
    const { recoveryAction: action, operationId, phase } = button.dataset;
    if (action === "refresh") { void load(); return; }
    if (action === "review" || action === "stop") { review(operationId, phase, action === "stop"); return; }
    if (action === "resume") {
      void perform(action, operationId).catch(() => { /* perform reports both in the card and the notification. */ });
    }
  });
  return { load, reset, perform };
}
