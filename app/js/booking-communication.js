import { simplifyErrorMessage } from "./app-feedback.js";
import { offerFieldConflictReview, offerPendingWriteCheck } from "./field-conflict-review.js";
import { noteEditor } from "./communication-note-editor.js";
import { escapeHtml } from "./utils.js";
import { crmGetRecord, crmUpdateRecord, crmExecuteFunction } from "./api.js";
import { MODULES } from "./constants.js";
import { renderAccountingNoteContext } from "./accounting-note-context.js";

const fields = [
  ["Warnings_OP_GE", "Warnings OP GE", 32000],
  ["PAX_INFO_celebrations_special_requests_or_intere", "PAX info: celebrations, special requests or interests", 32000],
  ["Important_changes_logistic_explanation", "Important changes & logistic explanation", 32000],
  ["Information_for_admin", "Information for admin", 32000]
];
const noteFields = [["Accounting_Notes", "Accounting Notes"], ["Review_Notes", "Review Notes"], ["h_Notes", "24h Notes"]];
const dateFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Madrid" });

export function parseCommunicationNotes(raw) {
  if (raw === undefined) throw new Error("Notes field is unavailable. Check field permissions.");
  if (raw === null || raw === "") return { version: 1, notes: [] };
  const doc = typeof raw === "string" ? JSON.parse(raw) : raw;
  if (!doc || doc.version !== 1 || !Array.isArray(doc.notes)) throw new Error("Unsupported notes format.");
  const ids = new Set();
  for (const note of doc.notes) {
    if (!note || typeof note.id !== "string" || !note.id || ids.has(note.id) || typeof note.body !== "string" || !note.body.trim() || typeof note.author !== "string" || typeof note.at !== "string" || (note.at !== "" && !Number.isFinite(Date.parse(note.at)))) throw new Error("Invalid saved note.");
    if (note.pinned !== undefined && typeof note.pinned !== "boolean") throw new Error("Invalid saved note pin.");
    ids.add(note.id);
    let end = 0;
    if (note.formatting !== undefined) {
      if (!Array.isArray(note.formatting)) throw new Error("Invalid note formatting.");
      for (const span of note.formatting) {
        if (!span || !Number.isInteger(span.start) || !Number.isInteger(span.end) || span.start < end || span.end <= span.start || span.end > note.body.length || (span.bold !== undefined && typeof span.bold !== "boolean") || (span.underline !== undefined && typeof span.underline !== "boolean")) throw new Error("Invalid note formatting.");
        end = span.end;
        for (const key of ["color", "backgroundColor"]) {
          if (span[key] !== undefined && !/^#[0-9a-f]{6}$/i.test(span[key])) throw new Error("Invalid note color.");
        }
      }
    }
  }
  return doc;
}

// Imported CRM rich text is kept intact in storage. Convert only its display and
// editor value; keep the original note for concurrency comparisons on save.
export function importedNoteForDisplay(note) {
  if (!/^imported-review-note-*$/.test(note.id || "") || note.formatting?.length) return note;
  const source = note.body.replace(/\\(?=<\/?[a-z])/gi, "");
  if (!/<\/?(?:br|span|div|p|b|strong|i|em|u|ul|ol|li|a|table|tr|td|blockquote)\b/i.test(source)) return note;
  // Template content is inert and never attached to the page. Extract text only.
  const template = document.createElement("template");
  template.innerHTML = source;
  let body = "";
  const walk = node => {
    if (node.nodeType === 3) { body += node.textContent; return; }
    if (node.nodeType !== 1) return;
    if (["SCRIPT", "STYLE", "IFRAME", "OBJECT", "TEMPLATE"].includes(node.tagName)) return;
    if (node.tagName === "BR") { body += "\n"; return; }
    const block = ["DIV", "P", "LI", "UL", "OL", "TR", "BLOCKQUOTE", "H1", "H2", "H3"].includes(node.tagName);
    if (block && body && !body.endsWith("\n")) body += "\n";
    node.childNodes.forEach(walk);
    if (block && body && !body.endsWith("\n")) body += "\n";
    if (["TD", "TH"].includes(node.tagName)) body += "\t";
  };
  template.content.childNodes.forEach(walk);
  body = body.replace(/\u00a0/g, " ").replace(/^(?:[ \t\r\n]*(?:\\)?-{3,}[ \t]*(?:\r?\n|$))+/, "").trim();
  return { ...note, body, formatting: [] };
}

export function renderCommunicationNote(note) {
  note = importedNoteForDisplay(note);
  let end = 0, html = "";
  for (const span of note.formatting || []) {
    html += escapeHtml(note.body.slice(end, span.start));
    let text = escapeHtml(note.body.slice(span.start, span.end));
    if (span.bold) text = "<strong>" + text + "</strong>";
    if (span.underline) text = "<u>" + text + "</u>";
    const colors = [["color", span.color], ["background-color", span.backgroundColor]]
      .filter(([, value]) => /^#[0-9a-f]{6}$/i.test(value || ""))
      .map(([property, value]) => property + ":" + value).join(";");
    if (colors) text = '<span style="' + colors + '">' + text + '</span>';
    html += text;
    end = span.end;
  }
  return html + escapeHtml(note.body.slice(end));
}

export function parseNotesField(raw, field) {
  if (field === "Review_Notes") {
    raw = normalizeReviewNotes(raw);
    const recovered = recoverReviewNotes(raw);
    if (recovered) return recovered.doc;
  }
  // Older Review Notes are free text. Preserve them without inventing an author or date.
  if (field !== "h_Notes" && noteFields.some(item => item[0] === field) && typeof raw === "string" && raw.trim() && !/^[{\[]/.test(raw.trim())) {
    return { version: 1, notes: [], legacyText: raw };
  }
  const doc = parseCommunicationNotes(raw);
  if (field === "h_Notes" && doc.notes.some(note => !Number.isFinite(Date.parse(note.at)))) throw new Error("Invalid saved note date.");
  return doc;
}

// Ignore only empty rich-text wrappers around the whole JSON document.
// Never strip HTML inside a note body or actual text appended after the JSON.
export function normalizeReviewNotes(raw) {
  if (typeof raw !== "string") return raw;
  const match = raw.trim().match(/^(?:\s*<(?:div|p|span)(?:\s[^>]*)?>\s*)*(\{[\s\S]*\})(?:\s*(?:<br(?:\s[^>]*)?\s*\/?>|<\/?(?:div|p|span)(?:\s[^>]*)?>|&nbsp;))*\s*$/i);
  if (!match) return raw;
  try { parseCommunicationNotes(match[1]); return match[1]; } catch (_) { return raw; }
}

// Only recover text AFTER a complete, valid document. Braces inside strings
// (including escaped quotes/backslashes) must never terminate the JSON prefix.
export function recoverReviewNotes(raw) {
  raw = normalizeReviewNotes(raw);
  if (typeof raw !== "string" || !raw.trimStart().startsWith("{")) return null;
  let depth = 0, quoted = false, escaped = false;
  for (let i = 0; i < raw.length; i++) {
    const char = raw[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') quoted = false;
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === "{") depth++;
    else if (char === "}" && --depth === 0) {
      const jsonPrefix = raw.slice(0, i + 1);
      const tail = raw.slice(i + 1);
      if (!tail.trim()) return null;
      const doc = parseCommunicationNotes(jsonPrefix);
      // Strip leading separator-only lines, preserving all text and inner lines.
      const body = tail.replace(/^(?:[ \t\r\n]*(?:\\)?-{3,}[ \t]*(?:\r?\n|$))+/, "").trim();
      if (body) {
        let id = "imported-review-note";
        while (doc.notes.some(note => note.id === id)) id += "-";
        doc.notes.push({ id, body, formatting: [], author: "Imported text", at: "" });
      }
      return { jsonPrefix, doc };
    }
  }
  return null;
}

export async function repairReviewNotes(raw, bookingId, currentUserId) {
  const normalized = normalizeReviewNotes(raw);
  const recovered = recoverReviewNotes(normalized);
  if (!recovered) return normalized;
  if (!currentUserId) throw new Error("The signed-in user is unavailable. Reload the widget.");
  if (JSON.stringify(recovered.doc).length > 30000) throw new Error("The notes field is full. Imported text could not be saved.");
  const response = await crmExecuteFunction("reviewnotes_repair", {
    bookingId: String(bookingId), actingUserId: String(currentUserId),
    expectedNotes: raw, jsonPrefix: recovered.jsonPrefix
  });
  let result = (Array.isArray(response) ? response[0] : response);
  result = result?.details?.output ?? result;
  if (typeof result === "string") {
    try { result = JSON.parse(result); } catch (_) { throw new Error("CRM returned an unreadable repair response. Reopen notes before retrying."); }
  }
  if (result?.success !== true || result?.saved !== true || typeof result.notesJson !== "string") {
    throw new Error(result?.message || "Imported notes could not be saved. Check the reviewnotes_repair CRM function and reopen notes.");
  }
  parseCommunicationNotes(result.notesJson);
  return result.notesJson;
}

export function changeCommunicationNote(raw, note, original, remove = false, field = "h_Notes") {
  const doc = parseNotesField(raw, field);
  if (original) {
    const current = doc.notes.find(item => item.id === original.id);
    if (JSON.stringify(current) !== JSON.stringify(original)) throw new Error("This note changed in another session. Reopen notes.");
    doc.notes = doc.notes.flatMap(item => item.id !== original.id ? [item] : remove ? [] : [note]);
  } else if (!doc.notes.some(item => item.id === note.id)) doc.notes.push(note);
  const value = JSON.stringify(doc);
  parseCommunicationNotes(value);
  if (value.length > 30000) throw new Error("The notes field is full. Shorten the note before saving.");
  return value;
}

export function appendCommunicationNote(raw, note) {
  return changeCommunicationNote(raw, note);
}

const orderedNotes = notes => [...notes].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned));

function renderNoteCard(note) {
  return '<article class="communication-note"><strong>' + escapeHtml(note.author) + '</strong>' + (note.pinned ? '<span class="communication-pin-label">Pinned</span>' : '') + '<time>' + (note.at ? escapeHtml(dateFormat.format(new Date(note.at))) : '') + '</time>' + (note.context ? renderAccountingNoteContext(note.context) : '') + '<div class="communication-text">' + renderCommunicationNote(note) + '</div>' + (note.editedAt && Number.isFinite(Date.parse(note.editedAt)) ? '<small>Edited ' + escapeHtml(dateFormat.format(new Date(note.editedAt))) + (note.editedBy ? ' by ' + escapeHtml(note.editedBy) : '') + '</small>' : '') + '</article>';
}

function legacyNotes(doc, field = "Review_Notes") {
  const label = field === "Accounting_Notes" ? "Previous accounting notes" : "Previous review notes";
  return typeof doc.legacyText === "string" && doc.legacyText ? '<article class="communication-note"><strong>' + label + '</strong><div class="communication-text">' + escapeHtml(doc.legacyText) + '</div></article>' : '';
}

const pencilIcon = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m16 3 5 5-12 12-6 1 1-6L16 3Zm-2 2 5 5"/></svg>';

const deleteIcon = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/></svg>';
const closeIcon = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="m6 6 12 12M18 6 6 18"/></svg>';
const confirmDeleteIcon = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 4 4L19 6"/></svg>';

export function renderBookingCommunication(booking, activeNotes = "Review_Notes") {
  if (!["Review_Notes", "h_Notes"].includes(activeNotes)) activeNotes = "Review_Notes";
  const button = (field, label) => '<button type="button" class="button tertiary compact' + (label === "Edit" ? ' communication-edit-icon' : ' communication-add-button') + '" data-communication-edit="' + field + '"' + (label === "Edit" ? ' aria-label="Edit" title="Edit"' : '') + '>' + (label === "Edit" ? pencilIcon : label) + '</button>';
  const histories = noteFields.map(([field, label]) => {
    let notes, manage = "";
    try {
      const doc = parseNotesField(booking[field], field);
      notes = legacyNotes(doc, field) + orderedNotes(doc.notes).map(renderNoteCard).join("");
      notes = notes || '<p class="muted">No notes yet.</p>';
      manage = field === "Accounting_Notes" ? "" : button(field, "Add / Manage notes");
    } catch (error) { notes = '<p role="status">' + escapeHtml(simplifyErrorMessage(error.message || "Could not load this information.")) + '</p>'; }
    return '<section id="communication-history-' + field + '" class="communication-history" role="tabpanel" aria-labelledby="communication-switch-' + field + '"' + (field === activeNotes ? '' : ' hidden') + '><div class="communication-history-scroll">' + notes + '</div><div class="communication-history-footer">' + manage + '</div></section>';
  }).join("");
  const switcher = '<div class="communication-notes-tabs"><div class="segmented-control" role="tablist" aria-label="Internal notes">' + noteFields.map(([field, label]) => field === 'Accounting_Notes' ? '<button type="button" id="communication-switch-Accounting_Notes" class="segmented-control-button" role="tab" aria-selected="false" aria-disabled="true" title="Accounting Notes is currently unavailable." disabled>Accounting Notes</button>' : '<button type="button" id="communication-switch-' + field + '" class="segmented-control-button' + (field === activeNotes ? ' is-active' : '') + '" role="tab" aria-selected="' + (field === activeNotes) + '" aria-controls="communication-history-' + field + '" data-communication-switch="' + field + '">' + label + '</button>').join('') + '</div></div>';
  return '<div class="communication-layout"><div class="communication-fields">' + fields.map(([field, label]) => '<section class="summary-section"><div class="summary-section-header"><h2>' + escapeHtml(label) + '</h2>' + (booking[field] !== undefined ? button(field, "Edit") : '') + '</div><div class="communication-text">' + escapeHtml(booking[field] === undefined ? "Field unavailable." : booking[field] || "No notes yet.") + '</div></section>').join("") + '</div><div class="communication-notes-workspace">' + switcher + '<div class="summary-section communication-history-container">' + histories + '</div></div></div>';
}

export async function openBookingCommunicationEditor(state, field, onSaved) {
  if (field === "Accounting_Notes") return;
  if (noteFields.some(item => item[0] === field)) return openNotesDialog(state, field, onSaved);
  const config = fields.find(item => item[0] === field);
  if (!config) return;
  const id = String(state.selectedBooking.id);
  const dialog = document.createElement("dialog");
  dialog.className = "communication-editor";
  dialog.setAttribute("data-edit-resource", MODULES.bookings + ":" + id);
  dialog.innerHTML = '<form><h2>' + escapeHtml(config[1]) + '</h2><label>Note<textarea required rows="10" disabled></textarea></label><p role="status">Loading…</p><div class="communication-editor-actions"><button type="button" class="button tertiary">Cancel</button><button type="submit" class="button primary" disabled>Save</button></div></form>';
  document.body.append(dialog);
  const form = dialog.querySelector("form"), input = dialog.querySelector("textarea"), status = dialog.querySelector('[role="status"]'), save = dialog.querySelector('[type="submit"]');
  let busy = false, initial;
  let uncertain = false;
  input.required = false;
  input.maxLength = config[2];
  dialog.querySelector('[type="button"]').onclick = () => { if (!busy) dialog.close(); };
  dialog.addEventListener("cancel", event => { if (busy) event.preventDefault(); });
  dialog.addEventListener("close", () => { dialog.remove(); }, { once: true });
  dialog.showModal();
  try {
    if (!dialog.isConnected) return;
    const fresh = await crmGetRecord(MODULES.bookings, id);
    if (!dialog.isConnected) return;
    if (!fresh || fresh[field] === undefined) throw new Error("This field is unavailable. Check field permissions.");
    initial = fresh[field] || "";
    input.value = initial;
    input.disabled = save.disabled = false;
    status.textContent = "";
    input.focus();
  } catch (error) { status.textContent = simplifyErrorMessage(error.message || "Something went wrong. Check the current record before trying again."); return; }
  form.onsubmit = async event => {
    event.preventDefault();
    if (busy || uncertain) return;
    busy = true;
    input.disabled = save.disabled = true;
    status.textContent = "Saving…";
    try {
      const latest = await crmGetRecord(MODULES.bookings, id);
      if (!latest || latest[field] === undefined) throw new Error("This field is unavailable.");
      const value = input.value;
      if ((latest[field] || "") !== initial) {
        const error = new Error("This field changed in another session. Your text is kept. Review the current value below.");
        error.currentValue = latest[field] || ''; throw error;
      }
      const result = await crmUpdateRecord(MODULES.bookings, { id, [field]: value }, { expectedRecord: latest });
      if (result.code !== "SUCCESS") throw new Error(result.message || "CRM could not save this note.");
      if (String(state.selectedBooking?.id) === id) state.selectedBooking[field] = value;
      for (const booking of state.bookings || []) if (String(booking.id) === id) booking[field] = value;
      onSaved();
      dialog.close();
    } catch (error) {
      status.textContent = simplifyErrorMessage(error.message || "Something went wrong. Check the current record before trying again.");
      if (Object.hasOwn(error, 'currentValue')) offerFieldConflictReview(form, error.currentValue, () => {
        initial = error.currentValue;
        status.textContent = 'Your text is kept. Review it, then Save when ready.';
      });
      if (error.resultUncertain === true) {
        uncertain = true;
        const submitted = input.value;
        offerPendingWriteCheck(form, async () => {
          const result = await crmUpdateRecord(MODULES.bookings, { id, [field]: submitted }, { reconcileOnly: true });
          if (!result.reconciled) throw new Error('The save result is still unconfirmed. Your text is kept.');
          if (String(state.selectedBooking?.id) === id) state.selectedBooking[field] = submitted;
          for (const booking of state.bookings || []) if (String(booking.id) === id) booking[field] = submitted;
          onSaved(); dialog.close();
        }, message => { status.textContent = message; });
      }
    }
    finally { busy = false; input.disabled = false; save.disabled = uncertain; }
  };
}

export async function saveCommunicationNotes(field, bookingId, notes, expectedNotes, currentUserId) {
  if (field === "Review_Notes") {
    return window.ReviewNotesSave.save({ executeFunction: crmExecuteFunction, bookingId,
      currentUserId, expectedNotes: expectedNotes ?? '', notes });
  }
  if (field === "h_Notes") {
    parseNotesField(notes, field);
    const latest = await crmGetRecord(MODULES.bookings, bookingId);
    parseNotesField(latest?.[field], field);
    if ((latest[field] ?? '') !== (expectedNotes ?? '')) throw new Error("These notes changed in another session. Reopen notes.");
    const result = await crmUpdateRecord(MODULES.bookings, { id: String(bookingId), [field]: notes }, { expectedRecord: latest, trigger: [] });
    if (result.code !== "SUCCESS") throw new Error(result.message || "CRM did not confirm the update. Reopen to check before retrying.");
    const saved = await crmGetRecord(MODULES.bookings, bookingId);
    if (saved?.[field] !== notes) throw new Error("Saved content changed or could not be verified. Reopen the editor.");
    return { notesJson: saved[field] };
  }
  if (field !== "Accounting_Notes") throw new Error("Unsupported notes field.");
  parseCommunicationNotes(notes);
  return window.AccountingNotesSave.save({ executeFunction: crmExecuteFunction, bookingId,
    currentUserId, expectedNotes: expectedNotes ?? '', notes });
}

async function openNotesDialog(state, field, onSaved) {
  const id = String(state.selectedBooking.id);
  const label = noteFields.find(item => item[0] === field)[1];
  const dialog = document.createElement("dialog");
  dialog.className = "communication-editor communication-notes-dialog";
  dialog.setAttribute("data-edit-resource", MODULES.bookings + ":" + id);
  dialog.setAttribute("aria-label", label);
  dialog.innerHTML = '<header class="summary-section-header"><h2>' + label + '</h2><button type="button" class="button tertiary communication-edit-icon" data-close aria-label="Close" title="Close">' + closeIcon + '</button></header><p role="status"></p><div data-notes-body></div>';
  const body = dialog.querySelector("[data-notes-body]"), feedback = dialog.querySelector('[role="status"]');
  const expand = document.createElement("button");
  expand.type = "button";
  expand.className = "button tertiary communication-edit-icon";
  const resizeIcon = expanded => '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="' + (expanded
    ? 'M9 3v6H3M3 3l6 6M15 3v6h6M21 3l-6 6M9 21v-6H3M3 21l6-6M15 21v-6h6M21 21l-6-6'
    : 'M8 3H3v5M3 3l6 6M16 3h5v5M21 3l-6 6M8 21H3v-5M3 21l6-6M16 21h5v-5M21 21l-6-6') + '"/></svg>';
  expand.innerHTML = resizeIcon(false);
  expand.title = "Expand";
  expand.setAttribute("aria-label", "Expand " + label);
  expand.setAttribute("aria-expanded", "false");
  expand.onclick = () => {
    const expanded = dialog.classList.toggle("is-expanded");
    expand.innerHTML = resizeIcon(expanded);
    expand.title = expanded ? "Reduce" : "Expand";
    expand.setAttribute("aria-label", (expanded ? "Reduce " : "Expand ") + label);
    expand.setAttribute("aria-expanded", String(expanded));
  };
  const headerActions = document.createElement("div");
  headerActions.className = "communication-notes-header-actions";
  headerActions.append(expand, dialog.querySelector("[data-close]"));
  dialog.querySelector("header").append(headerActions);
  let busy = false, fresh, saving = false, closing = false;
  const button = (label, action) => {
    const node = document.createElement("button");
    node.type = "button"; node.className = "button tertiary compact"; node.textContent = label; node.onclick = action;
    if (label === "Edit" || label === "Delete") { node.innerHTML = label === "Edit" ? pencilIcon : deleteIcon; node.classList.add("communication-edit-icon"); node.setAttribute("aria-label", label); node.title = label; }
    return node;
  };
  const setBusy = value => {
    busy = value;
    dialog.querySelectorAll("button, input").forEach(node => { node.disabled = value; });
    dialog.querySelector("[data-close]").disabled = saving;
    dialog.querySelectorAll(".note-rich-input").forEach(node => { node.contentEditable = String(!value); node.setAttribute("aria-disabled", String(value)); });
  };
  const closePanel = async () => {
    if (saving || closing) return;
    closing = true;
    dialog.classList.add("is-closing");
    if (!globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches && typeof dialog.animate === "function") {
      try {
        await dialog.animate([{ transform: "translateX(0)", opacity: 1 }, { transform: "translateX(48px)", opacity: 0 }],
          { duration: 180, easing: "cubic-bezier(.4,0,1,1)", fill: "forwards" }).finished;
      } catch (_) { /* A cancelled animation must still finish closing. */ }
    }
    dialog.close();
  };
  dialog.querySelector("[data-close]").onclick = () => { void closePanel(); };
  dialog.addEventListener("cancel", event => { event.preventDefault(); void closePanel(); });
  dialog.addEventListener("close", () => { dialog.remove(); }, { once: true });
  document.body.append(dialog);
  const opener = document.activeElement;
  dialog.addEventListener("close", () => { if (opener?.isConnected) opener.focus({ preventScroll: true }); }, { once: true });
  if (field === "h_Notes") {
    const outside = event => {
      const bounds = dialog.getBoundingClientRect();
      return event.target === dialog && (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom);
    };
    let startedOutside = false;
    dialog.addEventListener("pointerdown", event => { startedOutside = outside(event); });
    dialog.addEventListener("pointerup", event => { if (startedOutside && outside(event)) void closePanel(); startedOutside = false; });
    dialog.addEventListener("pointercancel", () => { startedOutside = false; });
  }
  dialog.showModal();

  const save = async (note, original, remove = false) => {
    if (busy || closing) return;
    saving = true;
    setBusy(true); feedback.textContent = "Saving…";
    try {
      const latest = await crmGetRecord(MODULES.bookings, id);
      if (field === "Review_Notes") {
        const repaired = await repairReviewNotes(latest?.[field], id, state.currentUserId);
        if (repaired !== latest?.[field]) publish(repaired);
        if (latest) latest[field] = repaired;
      }
      const value = changeCommunicationNote(latest?.[field], note, original, remove, field);
      const result = await saveCommunicationNotes(field, id, value, latest[field], state.currentUserId);
      publish(result.notesJson); draw(); feedback.textContent = result.notificationWarning || result.notificationMessage || "Saved";
    } catch (error) { feedback.textContent = simplifyErrorMessage(error.message || "Something went wrong. Check the current record before trying again."); }
    finally { saving = false; feedback.className = ""; setBusy(false); }
  };
  const publish = value => {
    fresh = value;
    if (String(state.selectedBooking?.id) === id) state.selectedBooking[field] = value;
    for (const booking of state.bookings || []) if (String(booking.id) === id) booking[field] = value;
    onSaved();
  };
  const draw = () => {
    const doc = parseNotesField(fresh, field);
    const list = document.createElement("div");
    list.className = "communication-notes-list";
    list.setAttribute("aria-label", label + " history");
    list.tabIndex = 0;
    list.innerHTML = legacyNotes(doc, field);
    body.replaceChildren(list);
    if (!doc.notes.length && !doc.legacyText) list.innerHTML = '<p class="muted">No notes yet.</p>';
    for (const note of orderedNotes(doc.notes)) {
      const wrapper = document.createElement("div");
      wrapper.innerHTML = renderNoteCard(note);
      const card = wrapper.firstElementChild;
      const actions = document.createElement("div"); actions.className = "communication-editor-actions";
      actions.append(button("Edit", () => {
        const editor = noteEditor("Edit note", importedNoteForDisplay(note));
        const controls = document.createElement("div"); controls.className = "communication-editor-actions";
        controls.append(button("Cancel", draw), button("Save", () => {
          try {
            const value = editor.read();
            if (!value.body) throw new Error("Enter a note.");
            void save({ ...note, ...value, editedAt: new Date().toISOString() }, note);
          } catch (error) { feedback.textContent = simplifyErrorMessage(error.message || "Something went wrong. Check the current record before trying again."); }
        }));
        card.replaceChildren(editor.node, controls); editor.input.focus();
      }));
      let confirming = false;
      const remove = button("Delete", () => {
        if (!confirming) { confirming = true; remove.innerHTML = confirmDeleteIcon; remove.setAttribute("aria-label", "Confirm delete"); remove.title = "Confirm delete"; remove.classList.add("is-confirming-delete"); feedback.textContent = "Click the checkmark to confirm deletion."; return; }
        void save(note, note, true);
      });
      if (field === "h_Notes") {
        const pin = button(note.pinned ? "Unpin" : "Pin", () => void save({ ...note, pinned: !note.pinned }, note));
        pin.setAttribute("aria-label", note.pinned ? "Unpin note" : "Pin note to top");
        pin.setAttribute("aria-pressed", String(!!note.pinned));
        actions.prepend(pin);
      }
      actions.append(remove);
      const head = document.createElement("div"); head.className = "communication-note-head";
      head.append(card.querySelector("strong"), actions); card.prepend(head); list.append(card);
    }
    const composer = document.createElement("form"), editor = noteEditor("New note");
    const context = field === "Accounting_Notes" ? state.accountingNoteContext : null;
    if (context) {
      const preview = document.createElement("div");
      preview.innerHTML = renderAccountingNoteContext(context);
      editor.node.insertBefore(preview, editor.input);
    }
    composer.className = "communication-note-composer";
    const add = button("Add note", null); add.type = "submit"; add.className = "button primary communication-add-button";
    composer.append(editor.node, add);
    let pending;
    composer.onsubmit = event => {
      event.preventDefault();
      if (busy) return;
      try {
        const value = editor.read();
        if (!value.body) throw new Error("Enter a note.");
        if (!state.currentUserId || !state.currentUserName) throw new Error("Current user is unavailable. Reload before adding a note.");
        if (!pending || pending.body !== value.body || JSON.stringify(pending.formatting) !== JSON.stringify(value.formatting)) pending = { id: crypto.randomUUID(), ...value, author: state.currentUserName, authorId: state.currentUserId, at: new Date().toISOString(), ...(context ? { context } : {}) };
        void save(pending);
      } catch (error) { feedback.textContent = simplifyErrorMessage(error.message || "Something went wrong. Check the current record before trying again."); }
    };
    body.append(composer);
  };
  const load = async () => {
    setBusy(true); feedback.className = "communication-notes-loading"; feedback.textContent = "Loading notes..."; body.replaceChildren();
    try {
      if (!dialog.isConnected || closing) return;
      const record = await crmGetRecord(MODULES.bookings, id, { reviewNotesOnly: field === "Review_Notes" });
      if (!dialog.isConnected || closing) return;
      fresh = record?.[field];
      const repaired = field === "Review_Notes" ? await repairReviewNotes(fresh, id, state.currentUserId) : fresh;
      const imported = repaired !== fresh && field === "Review_Notes" && Boolean(recoverReviewNotes(fresh));
      if (repaired !== fresh) publish(repaired);
      if (!dialog.isConnected || closing) return;
      draw(); feedback.textContent = imported ? "Text outside the JSON was imported and saved. No email was sent." : "";
    } catch (error) {
      feedback.textContent = simplifyErrorMessage(error.message || "Something went wrong. Check the current record before trying again.");
      body.append(button("Retry", () => void load()));
    } finally { feedback.className = ""; setBusy(false); }
  };
  await load();
}
