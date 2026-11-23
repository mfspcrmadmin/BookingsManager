import { simplifyErrorMessage } from "./app-feedback.js";
import { crmExecuteFunction, crmGetRecord } from "./api.js";
import { recordEditLocks } from "./record-edit-locks.js";

export async function createBookingFolder(bookingId, assertCurrent) {
  return recordEditLocks.write("Deals", bookingId, async () => {
    assertCurrent();
    let result = await crmExecuteFunction("widget_recordlease", {
      action: "widget_operation",
      requestBody: JSON.stringify({ operation: "booking_createworkdrivefolder", bookingId })
    });
    for (let depth = 0; depth < 8; depth++) {
      if (typeof result === "string") {
        try { result = JSON.parse(result); }
        catch (_) { throw new Error("Could not read the result. Check WorkDrive and the booking before trying again."); }
      }
      if (!result || typeof result !== "object") break;
      if (result.error === true || result.success === false || result.status === "error" || (result.code && !["SUCCESS", "success"].includes(result.code))) throw new Error(result.message || "Could not create the WorkDrive folder.");
      if (result.error === false) break;
      result = result.details?.output ?? result.details?.response ?? result.data ?? result;
    }
    if (result?.error !== false || !result.booking_folder_id) throw new Error("Folder creation was not confirmed. Check WorkDrive and the booking before trying again.");
    assertCurrent();
    const booking = await crmGetRecord("Deals", bookingId);
    assertCurrent();
    if (String(booking?.id) !== bookingId || booking.Booking_Workdrive_Folder_ID !== result.booking_folder_id) throw new Error("The folder exists, but its ID could not be confirmed on the booking. Check CRM before continuing.");
    return booking;
  });
}

export function openWorkdriveFolderDialog({ bookingId, isCurrent, onCreated, autoCreate = false }) {
  if (document.querySelector(".workdrive-folder-dialog")) return;
  const previousFocus = document.activeElement;
  const dialog = document.createElement("dialog");
  dialog.className = "create-ezus-dialog blueprint-transition-dialog workdrive-folder-dialog";
  dialog.setAttribute("aria-labelledby", "workdrive-folder-title");
  dialog.setAttribute("aria-describedby", "workdrive-folder-message");
  dialog.innerHTML = '<div class="booking-action-dialog-panel"><header class="ezus-dialog-header"><div class="workdrive-folder-heading"><span class="workdrive-folder-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8V6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8Z"/><path d="M3 9h18"/></svg></span><h4 id="workdrive-folder-title">WorkDrive folder</h4></div><button type="button" class="booking-action-dialog-dismiss" data-dismiss aria-label="Close dialog">&times;</button></header><div class="ezus-dialog-body"><section class="workdrive-folder-notice" data-notice data-state="ready"><span class="ezus-creation-spinner" data-spinner aria-hidden="true" hidden></span><svg class="workdrive-folder-result" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path class="workdrive-folder-check" d="m5 12 4 4L19 6"/><path class="workdrive-folder-alert" d="M12 7v6m0 4h.01"/></svg><div class="workdrive-folder-copy"><strong data-title>Keep this booking’s documents together</strong><p id="workdrive-folder-message" data-message role="status" aria-live="polite">Create or link the folder before passing this booking to Reservations.</p></div></section></div><footer class="booking-action-dialog-footer"><button type="button" class="button tertiary compact" data-close>Close</button><button type="button" class="button booking-action-button compact" data-create>Create WorkDrive folder</button></footer></div>';
  document.body.appendChild(dialog);
  const create = dialog.querySelector("[data-create]");
  const close = dialog.querySelector("[data-close]");
  const dismiss = dialog.querySelector("[data-dismiss]");
  const spinner = dialog.querySelector("[data-spinner]");
  const message = dialog.querySelector("[data-message]");
  const title = dialog.querySelector("[data-title]");
  if (autoCreate) {
    title.textContent = "Create WorkDrive folder";
    message.textContent = "We will create the folder for this booking and save its link here.";
  }
  let busy = false;
  close.onclick = dismiss.onclick = () => { if (!busy) dialog.close(); };
  dialog.addEventListener("cancel", event => { if (busy) event.preventDefault(); });
  dialog.addEventListener("close", () => {
    dialog.remove();
    if (previousFocus?.isConnected && !previousFocus.hidden) previousFocus.focus();
    else document.getElementById("quick-access-workdrive")?.focus();
  });
  create.onclick = async () => {
    if (busy || create.disabled) return;
    const assertCurrent = () => { if (!isCurrent()) throw new Error("The selected booking changed. Close this dialog and reopen the action."); };
    busy = true;
    create.disabled = close.disabled = dismiss.disabled = true;
    create.hidden = true;
    spinner.hidden = false;
    message.hidden = false;
    message.textContent = "We’re preparing the folder and linking it to this booking. This may take a few seconds.";
    title.textContent = "Preparing your folder";
    dialog.setAttribute("aria-busy", "true");
    dialog.querySelector("[data-notice]").setAttribute("data-state", "pending");
    try {
      const booking = await createBookingFolder(bookingId, assertCurrent);
      title.textContent = "Your folder is ready";
      message.textContent = autoCreate ? "The folder is ready. You can now open it from the booking's WorkDrive link." : "The WorkDrive folder is saved on the booking. Close this window and select the Reservations action again to continue.";
      dialog.querySelector("[data-notice]").setAttribute("data-state", "success");
      create.hidden = true;
      onCreated?.(booking);
    } catch (error) {
      title.textContent = "Could not create the WorkDrive folder";
      message.textContent = simplifyErrorMessage(error.message || "Check WorkDrive and the booking before trying again.");
      dialog.querySelector("[data-notice]").setAttribute("data-state", "error");
    } finally {
      busy = false;
      message.hidden = false;
      spinner.hidden = true;
      close.disabled = dismiss.disabled = false;
      dialog.setAttribute("aria-busy", "false");
      close.focus();
    }
  };
  dialog.showModal();
  create.focus();
  if (autoCreate) void create.onclick();
}
