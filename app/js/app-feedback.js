const syncGifs = [
  "sync-typing.gif", "sync-boy.gif", "sync-bean.gif", "sync-kermit.gif", "sync-meditation.gif", "sync-shrek-donkey.gif"
];
let syncGifTimer;
let editingRecovery, recoveryTimer;
let editingContext = () => "";
let acceptsEditingRecovery = () => true;

export function configureEditingRecovery(getContext, accepts = () => true) {
  editingContext = getContext; acceptsEditingRecovery = accepts;
}

function stopEditingRecovery() {
  globalThis.clearTimeout?.(recoveryTimer);
  recoveryTimer = undefined;
}

function captureEditingRecovery(detail, lost) {
  if (typeof detail?.checkAvailability !== "function" || !acceptsEditingRecovery(detail)) return;
  stopEditingRecovery();
  const selectors = {
    Deals: ".communication-editor:not(.task-edit-dialog)",
    Booking_Services: "#services-workspace .detail-panel",
    Communications: "#mail-viewer-content, #mail-content-edit-modal",
    Tasks: ".task-edit-dialog",
    Card_Purchases: ".card-purchase-management-dialog",
    Prepayments: ".prepayment-management-dialog:not(.card-purchase-management-dialog)",
    Prepayment_Requests: ".prepayment-management-dialog:not(.card-purchase-management-dialog)"
  };
  const candidates = [...(document.querySelectorAll?.(selectors[detail.module] || "[data-edit-resource]") || [])];
  const resource = detail.module + ":" + detail.id;
  const root = candidates.filter(node => !node.closest("[hidden]") && node.getClientRects().length &&
    (!node.dataset.editResource || node.dataset.editResource === resource) &&
    (!node.dataset.editResources || JSON.parse(node.dataset.editResources).includes(resource))).at(-1);
  editingRecovery = { ...detail, lost, root, context: editingContext(), busy: false, available: false };
}

globalThis.addEventListener?.("record-edit-lock-blocked", event => captureEditingRecovery(event.detail, false));
globalThis.addEventListener?.("record-edit-lock-lost", event => captureEditingRecovery(event.detail, true));
globalThis.addEventListener?.("record-edit-lock-clear", () => {
  stopEditingRecovery();
  editingRecovery = undefined;
  const dialog = document.getElementById("app-feedback-dialog");
  if (dialog) dialog.querySelector("[data-editing-recovery]").hidden = true;
});

export function collectEditorText(root) {
  if (!root?.isConnected) return "";
  return [...root.querySelectorAll('input, textarea, select, [contenteditable]')]
    .filter(node => !node.closest("[hidden], #app-feedback-dialog") && node.getClientRects().length &&
      !["hidden", "password", "file", "button", "submit", "reset"].includes(node.type) &&
      !(node.parentElement?.closest('[contenteditable="true"], .note-rich-input')))
    .map(node => {
      const label = node.labels?.[0]?.textContent?.trim() || node.getAttribute("aria-label") || node.name || "";
      const value = node.matches('[contenteditable]') ? node.innerText :
        node.tagName === "SELECT" ? [...node.selectedOptions].map(option => option.textContent).join(", ") :
        ["checkbox", "radio"].includes(node.type) ? node.checked ? node.value : "" : node.value;
      return value ? (label ? label + ":\n" : "") + value : "";
    }).filter(Boolean).join("\n\n");
}

function renderEditingRecovery(dialog, kind, message) {
  stopEditingRecovery();
  const controls = dialog.querySelector("[data-editing-recovery]");
  const recovery = editingRecovery;
  const matches = /editing lock|editing connection|editor lost|another (editor|session)|already open for editing/i.test(String(message?.message || message));
  if (kind !== "error" || !matches || !recovery || recovery.context !== editingContext()) {
    controls.hidden = true;
    editingRecovery = undefined;
    return;
  }
  controls.hidden = false;
  dialog.querySelector("h3").textContent = recovery.lost ? "Editing connection interrupted" : "Record open in another session";
  const current = () => editingRecovery === recovery && dialog.open && recovery.context === editingContext() &&
    (!recovery.root || recovery.root.isConnected && !recovery.root.closest("[hidden]"));
  const status = dialog.querySelector("[data-editing-status]");
  const check = dialog.querySelector("[data-editing-check]");
  const copy = dialog.querySelector("[data-editing-copy]");
  const fallback = dialog.querySelector("[data-editing-text]");
  const resumable = (recovery.lost || recovery.canResume) && typeof recovery.resumeEditing === 'function';
  const describe = () => {
    dialog.querySelector("p").textContent = resumable
      ? (recovery.holder ? recovery.holder + ' is editing this record. ' : '') + 'Your entered changes are kept. Reconnect editing here when available, or continue on other records.'
      : recovery.lost
      ? "Tu sesión de edición se ha interrumpido. Copia tu texto antes de cerrar y volver a abrir el formulario."
      : recovery.holder ? recovery.holder + " tiene este registro abierto. Pídele que cierre el editor o cierra tu otra ventana."
        : "Este registro está abierto en otra sesión. Cierra el otro editor para poder continuar.";
  };
  describe();
  status.textContent = resumable ? 'Reconnect to restore this editor without closing it.' : "Comprobaremos automáticamente si ya está disponible.";
  fallback.hidden = true;
  fallback.value = "";
  copy.hidden = !recovery.lost || !recovery.root;
  copy.disabled = false;
  check.disabled = false;
  check.textContent = resumable ? 'Reconnect editing' : "Comprobar de nuevo";
  const poll = () => {
    if (current() && !recovery.available) recoveryTimer = globalThis.setTimeout?.(() => {
      if (document.hidden) poll();
      else void checkNow();
    }, 15000);
  };
  const checkNow = async () => {
    if (!current() || recovery.busy || recovery.available) return;
    stopEditingRecovery();
    recovery.busy = true;
    check.disabled = true;
    check.setAttribute("aria-busy", "true");
    check.textContent = "Comprobando…";
    status.textContent = "Comprobando si puedes volver a abrir el registro…";
    try {
      const result = resumable ? await recovery.resumeEditing() : await recovery.checkAvailability();
      if (!current()) return;
      recovery.available = result.available === true;
      if (recovery.available) {
        status.textContent = result.resumed === true
          ? 'Editing reconnected. Close this notice and continue in the same editor. Your text has been kept; saving checks the latest CRM data.'
          : recovery.lost
          ? "Ya está disponible. Copia tu texto, cierra y vuelve a abrir el formulario para revisar los datos actuales."
          : "Ya está disponible. Cierra este aviso y vuelve a abrir el registro para editarlo.";
      } else {
        recovery.holder = result.holder || recovery.holder;
        describe();
        status.textContent = "Sigue abierto en otra sesión. Volveremos a comprobarlo automáticamente.";
      }
    } catch (_) {
      if (current()) status.textContent = resumable ? 'Could not reconnect yet. Your text is kept. Check your connection and try Reconnect editing again.' : "No se pudo comprobar. Revisa tu conexión y pulsa «Comprobar de nuevo».";
      // Network errors require a deliberate retry; do not loop on failures.
      return;
    } finally {
      recovery.busy = false;
      if (current()) {
        check.disabled = recovery.available;
        check.setAttribute("aria-busy", "false");
        check.textContent = resumable ? recovery.available ? 'Editing reconnected' : 'Reconnect editing' : recovery.available ? "Disponible para reabrir" : "Comprobar de nuevo";
      }
    }
    poll();
  };
  check.onclick = () => { void checkNow(); };
  copy.onclick = async () => {
    if (!current()) return;
    const text = collectEditorText(recovery.root);
    if (!text) { status.textContent = "No hay texto para copiar en este formulario."; return; }
    copy.disabled = true;
    try {
      if (!globalThis.navigator?.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await globalThis.navigator.clipboard.writeText(text);
      if (current()) status.textContent = "Texto copiado. Guárdalo antes de cerrar el formulario.";
    } catch (_) {
      if (current()) {
        fallback.value = text;
        fallback.hidden = false;
        fallback.focus();
        fallback.select();
        status.textContent = "Copia el texto seleccionado antes de cerrar el formulario.";
      }
    } finally { if (current()) copy.disabled = false; }
  };
  if (!resumable) poll();
}

function stopSyncGifRotation() {
  clearInterval(syncGifTimer);
  syncGifTimer = undefined;
}

function updateSyncGif(image, active) {
  if (!active) {
    stopSyncGifRotation();
    image.removeAttribute("src");
    image.hidden = true;
    return;
  }
  if (syncGifTimer !== undefined) return;
  let remaining = [];
  const next = () => {
    if (!remaining.length) {
      remaining = syncGifs.filter(name => "assets/" + name !== image.getAttribute("src"));
    }
    const index = Math.floor(Math.random() * remaining.length);
    image.setAttribute("src", "assets/" + remaining.splice(index, 1)[0]);
    image.hidden = false;
  };
  next();
  // Phase updates keep the current animation and rotation schedule intact.
  syncGifTimer = setInterval(next, 30000);
}

export function clearFeedback(kind) {
  const dialog = document.getElementById("app-feedback-dialog");
  if (dialog && dialog.open && (!kind || dialog.dataset.kind === kind)) {
    stopSyncGifRotation();
    stopEditingRecovery();
    editingRecovery = undefined;
    dialog.close();
  }
}

export function simplifyErrorMessage(text) {
  if (/Arrival and departure dates are required.*YYYY-MM-DD/i.test(text)) return "Fill in both the arrival and departure dates in the booking details before continuing.";
  if (/being edited by|another (editor|session)|already open for editing/i.test(text)) {
    const holder = text.match(/being edited by (.+?) in another/i)?.[1];
    return (holder ? holder + " has this record open." : "This record is open in another session.") +
      " Close the other editor, or ask its user to close it. Then reopen here. If that window crashed, wait 90 seconds and reopen. Older sessions may take up to 30 minutes.";
  }
  if (/editing lock|editing connection|editor lost|lease.*(expired|lost|session)/i.test(text)) {
    if (/save to finish|already being saved/i.test(text)) return "Saving is still in progress. Wait for the result before closing this editor.";
    return "The editing connection could not be restored. Your entered changes are kept. Try saving again to reconnect. You can continue working on other records.";
  }
  // Keep partial-success and recovery directions even when they include a
  // provider error: simplifying those away can encourage a duplicate write.
  if (/already (saved|sent|created|submitted)|was (saved|sent|created)|may (already )?have been|do not (repeat|resend|retry)|recovery|confirmed.*(will not|won't).*repeat/i.test(text)) return text;
  if (/^(Result uncertain|Result unconfirmed|Unknown error)\.?$/i.test(text)) {
    return "We could not confirm the result. Check the current record or use the recovery option before repeating the action.";
  }
  if (/failed to fetch|networkerror|network error|load failed|timeout|timed out/i.test(text)) {
    return "The connection was interrupted. Check your internet connection. If you were saving or sending, check the result before trying again.";
  }
  if (/not authorized|unauthorized|permission denied|insufficient.*permission|oauth|authenticated user|User Relationships record/i.test(text)) {
    return "Your access could not be verified. Reopen the widget. If this continues, ask your administrator to check your access.";
  }
  if (/SyntaxError|TypeError|ReferenceError|INVALID_DATA|INTERNAL_ERROR|stack trace|<!doctype|<html/i.test(text)) {
    return "Something went wrong. Check the current record before repeating the action. If this continues, contact your administrator.";
  }
  // Specific business validation and recovery instructions must remain intact.
  return text;
}

export function formatFeedbackMessage(message, kind) {
  // Function output may arrive as an object or as JSON nested inside a string.
  for (let depth = 0; depth < 5; depth++) {
    if (message && typeof message === "object") {
      message = message.message || message.details && message.details.output;
      continue;
    }
    if (typeof message !== "string" || !message.trim()) break;
    const text = message.trim();
    if (/^[\[{\"]/.test(text)) {
      try { message = JSON.parse(text); continue; }
      catch (_) { break; }
    }
    return kind === "error" ? simplifyErrorMessage(text) : text;
  }
  return kind === "error"
    ? "The action couldn't be completed. Check the current record before trying again. If this continues, contact your administrator."
    : "No additional information is available.";
}

export function syncProgressMarkup(progress) {
  const escape = value => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");
  const total = Number(progress.total), completed = Number(progress.completed);
  const known = progress.completed !== null && progress.completed !== undefined && Number.isInteger(total) && total > 0 &&
    Number.isInteger(completed) && completed >= 0 && completed <= total;
  const steps = Array.isArray(progress.steps) ? progress.steps : [];
  return '<div class="sync-progress-counter">' + (known ? completed + ' of ' + total + ' steps complete' : 'Waiting for confirmation') + '</div>' +
    '<div class="sync-progress-track' + (!known || completed < total ? ' is-active' : '') + '"><progress class="sync-progress-bar" aria-label="Confirmed synchronization steps"' + (known ? ' max="' + total + '" value="' + completed + '"' : '') + '></progress></div>' +
    '<ol class="sync-progress-steps" aria-label="Synchronization steps">' + steps.map(step => {
      const state = ["done", "current"].includes(step.state) ? step.state : "pending";
      return '<li class="is-' + state + '"' + (state === "current" ? ' aria-current="step"' : '') + '><span class="sync-progress-indicator" aria-hidden="true">' +
        (state === "done" ? '✓' : '') + '</span><span>' + escape(step.label) + '</span><span class="sync-progress-step-state">' +
        (state === "done" ? 'Done' : state === "current" ? '<span class="sync-progress-step-spinner" aria-hidden="true"></span>In progress' : '') + '</span></li>';
    }).join("") + '</ol>';
}

export function showFeedback(message, kind = "info", options = {}) {
  const previousFocus = document.activeElement;
  let dialog = document.getElementById("app-feedback-dialog");
  if (!dialog) {
    dialog = document.createElement("dialog");
    dialog.id = "app-feedback-dialog";
    dialog.className = "app-feedback-dialog";
    dialog.tabIndex = -1;
    dialog.setAttribute("aria-labelledby", "app-feedback-title");
    dialog.setAttribute("aria-describedby", "app-feedback-message");
    dialog.innerHTML = '<div class="mail-send-spinner" data-feedback-spinner hidden></div>' +
      '<img class="sync-progress-gif" data-feedback-sync-gif width="112" height="63" alt="" aria-hidden="true" hidden>' +
      '<h3 id="app-feedback-title"></h3><p id="app-feedback-message" aria-live="polite"></p>' +
      '<div data-feedback-progress hidden></div>' +
      '<section data-editing-recovery class="editing-recovery" aria-label="Recuperar edición" hidden>' +
      '<p data-editing-status role="status" aria-live="polite"></p><div class="editing-recovery-actions">' +
      '<button type="button" class="button secondary compact" data-editing-check>Comprobar de nuevo</button>' +
      '<button type="button" class="button tertiary compact" data-editing-copy hidden>Copiar mi texto</button></div>' +
      '<textarea data-editing-text aria-label="Texto para copiar" readonly rows="5" hidden></textarea></section>' +
      '<button type="button" class="button tertiary compact" data-feedback-close>Close</button>';
    dialog.querySelector("[data-feedback-close]").onclick = () => { editingRecovery = undefined; dialog.close(); };
    dialog.addEventListener("cancel", event => { if (dialog.dataset.kind === "loading") event.preventDefault(); });
    dialog.addEventListener("close", () => {
      if (!dialog.open) { stopSyncGifRotation(); stopEditingRecovery(); }
    });
    document.body.appendChild(dialog);
  }
  const loading = kind === "loading";
  const progress = loading && options.progress && typeof options.progress === "object" ? options.progress : null;
  const wasOpen = dialog.open;
  const wasLoading = dialog.dataset.kind === "loading";
  if (dialog.open && wasLoading !== loading) dialog.close();
  // Keep notices visible and dismissible when an editor is in the top layer.
  const modal = [...(document.querySelectorAll?.("dialog:modal") || [])].filter(node => node !== dialog).at(-1) ||
    [...(document.querySelectorAll?.(".booking-action-dialog, .columns-panel") || [])]
      .filter(node => !node.closest("[hidden]") && node.getClientRects().length).at(-1);
  const host = !loading && modal ? modal : document.body;
  if (dialog.parentElement && dialog.parentElement !== host) {
    if (dialog.open) dialog.close();
    host.appendChild(dialog);
  }
  dialog.className = loading ? "app-feedback-dialog" : "app-feedback-dialog interface-feedback";
  if (progress) dialog.className += " is-sync-progress";
  dialog.dataset.kind = kind;
  dialog.setAttribute("role", loading ? "dialog" : kind === "error" ? "alert" : "status");
  dialog.querySelector("h3").textContent = loading ? progress ? "Syncing with Ezus" : "Please wait" : kind === "error" ? "Unable to complete" : "Information";
  dialog.querySelector("p").textContent = formatFeedbackMessage(message, kind);
  if (kind === "error" && /(?:arrival|departure).*date|booking dates/i.test(dialog.querySelector("p").textContent)) dialog.querySelector("h3").textContent = "Complete the booking dates";
  dialog.querySelector("[data-feedback-spinner]").hidden = !loading || !!progress;
  const syncGif = dialog.querySelector("[data-feedback-sync-gif]");
  const reducedMotion = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  updateSyncGif(syncGif, !!progress && !reducedMotion);
  syncGif.onerror = () => { syncGif.hidden = true; };
  const progressHost = dialog.querySelector("[data-feedback-progress]");
  progressHost.hidden = !progress;
  progressHost.innerHTML = progress ? syncProgressMarkup(progress) : "";
  const close = dialog.querySelector("[data-feedback-close]");
  close.hidden = loading;
  close.textContent = loading ? "Close" : "×";
  close.setAttribute("aria-label", "Dismiss notification");
  if (!dialog.open) {
    if (loading) dialog.showModal();
    else dialog.show();
  }
  renderEditingRecovery(dialog, kind, message);
  if (loading && !wasOpen) dialog.focus();
  else if (previousFocus?.isConnected && !dialog.contains(previousFocus)) previousFocus.focus({ preventScroll: true });
}
