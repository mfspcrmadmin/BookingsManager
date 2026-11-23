import { escapeHtml, formatCurrency } from "./utils.js";

const APP = "https://creatorapp.zoho.eu/madeforspainandportugal/administration-manager/";
const API = "https://www.zohoapis.eu/creator/v2.1/data/madeforspainandportugal/administration-manager/report/";
const ICONS = {
  refresh: '<path d="M21 12a9 9 0 0 0-15.5-6.2L3 8.5M3 3v5.5h5.5M3 12a9 9 0 0 0 15.5 6.2l2.5-2.3M21 21v-5.5h-5.5"/>',
  report: '<path d="M14 3H5v18h14V8zM14 3v5h5M8 12h8M8 16h8"/>',
  filter: '<path d="M3 4h18l-7 8v7l-4 2v-9z"/>',
  open: '<path d="M14 3h7v7M21 3 10 14M10 3H3v18h18v-7"/>'
};
function icon(name) { return '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + ICONS[name] + '</svg>'; }
function reportLink(url, label, iconName, iconOnly = false) {
  return '<a class="button tertiary compact creator-report-link' + (iconOnly ? ' icon-button' : '') + '" target="_blank" rel="noopener noreferrer" href="' + escapeHtml(url) + '" title="' + escapeHtml(label) + '" aria-label="' + escapeHtml(label) + '">' + icon(iconName) + (iconOnly ? '' : '<span>' + escapeHtml(label) + '</span>') + '</a>';
}

// Creator status color families confirmed by the user.
const STATUS_TONES = { PAID: 'success', SUCCESS: 'success', UNPAID: 'unpaid', 'NOT PAID': 'unpaid', PENDING: 'pending', CANCELLED: 'cancelled', FAILED: 'failed', MIGRATED: 'migrated', EXPIRED: 'neutral' };
function reportCell(row, column) {
  const value = cellValue(row[column[0]], column[2]);
  if (column[0] === 'Status' && row.Status) {
    const tone = STATUS_TONES[String(row.Status).trim().toUpperCase()] || 'neutral';
    return '<span class="card-purchase-status creator-record-status is-' + tone + '"><span class="creator-record-status-dot" aria-hidden="true"></span>' + escapeHtml(value) + '</span>';
  }
  if (['Travellers_Payment_Request.Payment_Method', 'Payment_Method', 'Refund_Method'].includes(column[0]) && row[column[0]]) {
    const method = String(row[column[0]]).trim().toLowerCase();
    const tone = method === 'airwallex' ? 'airwallex' : method === 'bank transfer' ? 'bank-transfer' : 'other';
    return '<span class="card-purchase-status creator-payment-method is-' + tone + '">' + escapeHtml(value) + '</span>';
  }
  return escapeHtml(value);
}
function columnClass(column) { return column[2] === 'money' || column[0] === 'Payment_Amount' ? 'creator-records-amount' : ''; }
// Field names verified against the production Creator form metadata.
export const CREATOR_REPORTS = {
  travelers: { report: "All_Travellers_Payments", title: "Travelers Payments", field: "Travellers_Payment_Request.Booking_Id", columns: [["Recipient_Name", "Recipient"], ["Payer_Name", "Payer"], ["Status", "Status"], ["Amount", "Amount (EUR)", "money"], ["Payment_Amount", "Payment amount"], ["Payment_Currency", "Currency"], ["Payment_Date", "Payment date"], ["Travellers_Payment_Request.Payment_Method", "Payment method"]] },
  refunds: { report: "All_Refunds", title: "Refunds", field: "Booking_Id", columns: [["Status", "Status"], ["Refund_Method", "Method"], ["Sent_Refund_Amount_in_EUR", "Sent amount (EUR)", "money"], ["Final_Amount_Refunded", "Final amount (EUR)", "money"], ["Requested_by", "Requested by"], ["Refund_Reason", "Reason"]] },
  renfe: { report: "All_Renfe_Payments", title: "Renfe Payments", field: "MFSP_Reference", reference: true, columns: [["Requested_Date", "Requested date"], ["Localizador_Ticket_RENFE", "Ticket reference"], ["Total_Tickets_Amount", "Amount (EUR)", "money"], ["Requested_By", "Requested by"], ["Observations", "Observations"]] },
  cancellations: { report: "All_Cancellations", title: "Cancellations", field: "Booking_ID", columns: [["Date_field", "Reported date"], ["Cancellation_Received_On", "Cancellation received"], ["Cancellation_Fee", "Cancellation fee"], ["Paid_Amount", "Paid (EUR)", "money"], ["Amount", "Amount (EUR)", "money"], ["Transaction_Type", "Transaction type"], ["Reason_for_Cancelation", "Reason"], ["Reported_By", "Reported by"]] },
  changes: { report: "All_Changes", title: "Changes", field: "Booking_ID", columns: [["Date_field", "Date"], ["New_PVP", "New PVP (EUR)", "money"], ["New_Cost", "New cost (EUR)", "money"], ["Comission", "Commission (EUR)", "money"], ["Transaction_Type", "Transaction type"], ["Transaction_Amount", "Transaction amount (EUR)", "money"], ["Change_Description", "Description"], ["Reported_By", "Reported by"]] }
};

export function reportFilter(key, state) {
  const config = CREATOR_REPORTS[key];
  const bookingId = String(state.selectedBookingId || "");
  if (!config || !/^\d+$/.test(bookingId)) return null;
  const value = config.reference ? String(state.selectedBooking?.MFSP_Reference || "").trim() : bookingId;
  if (!value) return null;
  return { field: config.field, value, criteria: config.field + " == " + JSON.stringify(value) };
}

function parse(value) { return typeof value === "string" ? JSON.parse(value) : value; }

export async function readCreatorReport(key, filter, invoke = (name, request) => ZOHO.CRM.CONNECTION.invoke(name, request)) {
  const config = CREATOR_REPORTS[key];
  if (!config || !filter || filter.field !== config.field || !filter.value) throw new Error("Select a booking with a valid reference first.");
  const records = [], ids = new Set(), cursors = new Set();
  let cursor = "";
  for (let page = 0; page < 50; page++) {
    const envelope = parse(await invoke("administrationmanager", {
      url: API + config.report, method: "GET", param_type: 1,
      parameters: { criteria: filter.criteria, max_records: 200, field_config: "all" },
      headers: cursor ? { record_cursor: cursor } : {}
    }));
    if (!envelope || (envelope.code && envelope.code !== "SUCCESS" && !Number.isFinite(Number(envelope.code)))) throw new Error("Creator access failed. Open the report or try refreshing.");
    const details = envelope.details || {};
    const body = parse(details.statusMessage ?? details.response ?? envelope);
    const code = Number(body?.code);
    if (Number(details.statusCode ?? details.CODE) >= 400 && code !== 3100 && code !== 9280) throw new Error("Creator could not load these records. Open the report or try refreshing.");
    if ([3100, 9280].includes(code)) return records;
    if (code !== 3000 || !Array.isArray(body.data)) throw new Error("Creator could not load these records. Open the report or try refreshing.");
    for (const row of body.data) {
      const id = String(row.ID || "");
      if (!/^\d+$/.test(id) || ids.has(id)) throw new Error("Creator repeated records. Refresh to load the complete list.");
      ids.add(id); records.push(row);
    }
    const headers = details.responseHeaders || details.headers || envelope.headers || {};
    const headerKey = Object.keys(headers).find(name => name.toLowerCase() === "record_cursor");
    const next = String(headers[headerKey] || "");
    if (!next) {
      if (body.data.length >= 200) throw new Error("Creator returned 200 records without a continuation cursor. Open the filtered report to see the complete list.");
      return records;
    }
    if (cursors.has(next)) throw new Error("Creator repeated a page. Refresh to load the complete list.");
    cursors.add(next); cursor = next;
  }
  throw new Error("The list is too large. Open the filtered report to see all records.");
}

const slots = new WeakMap();
function slotFor(host) { if (!slots.has(host)) slots.set(host, {}); return slots.get(host); }

export function renderCreatorReports(elements, state) {
  for (const panel of [elements.managePaymentsPanel, elements.manageReportsPanel]) {
    panel?.querySelectorAll("[data-creator-report]").forEach(host => {
      const key = host.dataset.creatorReport, config = CREATOR_REPORTS[key], filter = reportFilter(key, state);
      if (!config) return;
      const slot = slotFor(host);
      const identity = String(state.selectedBookingId || "") + ":" + (filter?.value || "") + ":" + state.bookingWorkspaceRequestId;
      if (slot.identity !== identity) Object.assign(slot, { identity, loading: false, loaded: false, records: [], error: "", request: (slot.request || 0) + 1 });
      const base = APP + "#Report:" + config.report;
      const filtered = filter ? base + "?" + encodeURIComponent(filter.field) + "=" + encodeURIComponent(filter.value) : "";
      const message = !filter ? "Select a booking with a valid reference to load records." : slot.loading ? "Loading records…" : slot.error || (!slot.loaded ? "Open this tab to load records." : !slot.records.length ? "No records found for this booking." : "");
      const html = '<div class="creator-records-heading"><h3>' + escapeHtml(config.title) + (slot.loaded ? ' <span class="creator-records-count">(' + slot.records.length + ')</span>' : '') + '</h3><div class="creator-records-actions">' + reportLink(base, "Open report", "report") + (filtered ? reportLink(filtered, "Report for this booking", "filter") : '') + '<button type="button" class="button tertiary compact icon-button refresh-card-purchases-button creator-records-refresh' + (slot.loading ? ' is-loading' : '') + '" data-creator-refresh title="Refresh ' + escapeHtml(config.title) + '" aria-label="Refresh ' + escapeHtml(config.title) + '"' + (!filter || slot.loading ? ' disabled' : '') + '>' + icon('refresh') + '</button></div></div><div role="status" class="creator-records-status">' + escapeHtml(message) + '</div>' +
        (!message ? '<div class="table-wrap creator-records-table-wrap" tabindex="0" role="region" aria-label="' + escapeHtml(config.title) + ' for this booking"><table class="services-table creator-records-table"><thead><tr>' + config.columns.map(column => '<th scope="col" class="' + columnClass(column) + '">' + escapeHtml(column[1]) + '</th>').join('') + '<th scope="col" class="creator-records-row-action">Actions</th></tr></thead><tbody>' + slot.records.map(row => '<tr>' + config.columns.map(column => '<td class="' + columnClass(column) + '">' + reportCell(row, column) + '</td>').join('') + '<td class="creator-records-row-action"><div class="prepayment-row-actions">' + reportLink(APP + 'record-summary/' + config.report + '/' + row.ID, "Open record", "open", true) + '</div></td></tr>').join('') + '</tbody></table></div>' : '');
      if (slot.html !== html) {
        const active = host.ownerDocument?.activeElement;
        const restore = active && host.contains(active) && active.matches("[data-creator-refresh]");
        host.innerHTML = html;
        slot.html = html;
        if (restore && !slot.loading) host.querySelector("[data-creator-refresh]").focus({ preventScroll: true });
      }
      host.setAttribute("aria-busy", slot.loading ? "true" : "false");
      host.querySelector("[data-creator-refresh]").onclick = () => {
        slot.restoreRefreshFocus = true;
        void ensureCreatorReport(elements, state, key, true).finally(() => {
          if (slot.identity === identity && slot.restoreRefreshFocus && host.ownerDocument?.activeElement === host.ownerDocument?.body) host.querySelector("[data-creator-refresh]")?.focus({ preventScroll: true });
          slot.restoreRefreshFocus = false;
        });
      };
    });
  }
}

function cellValue(value, type) {
  if (value == null || value === "") return "—";
  if (typeof value === "object") return value.display_value || "—";
  return type === "money" && Number.isFinite(Number(value)) ? formatCurrency(Number(value)) : String(value);
}

export async function ensureCreatorReport(elements, state, key, force = false) {
  renderCreatorReports(elements, state);
  const panel = ["changes", "cancellations"].includes(key) ? elements.manageReportsPanel : elements.managePaymentsPanel;
  const host = panel?.querySelector('[data-creator-report="' + key + '"]');
  const filter = reportFilter(key, state);
  if (!host || !filter) return;
  const slot = slotFor(host);
  if (slot.loading || slot.loaded && !force) return;
  const identity = slot.identity, request = slot.request = (slot.request || 0) + 1;
  const workspace = state.bookingWorkspaceRequestId, bookingId = String(state.selectedBookingId);
  const current = () => slot.identity === identity && slot.request === request && workspace === state.bookingWorkspaceRequestId && bookingId === String(state.selectedBookingId);
  Object.assign(slot, { loading: true, loaded: false, error: "", records: [] });
  renderCreatorReports(elements, state);
  try {
    const records = await readCreatorReport(key, filter);
    if (current()) Object.assign(slot, { records, loaded: true });
  } catch (error) {
    if (current()) slot.error = error?.message || "Creator could not load these records. Open the report or try refreshing.";
  } finally {
    if (current()) { slot.loading = false; renderCreatorReports(elements, state); }
  }
}

export async function ensureActiveCreatorReports(elements, state) {
  renderCreatorReports(elements, state);
  if (state.activeTab === "reports") await Promise.all(["cancellations", "changes"].map(key => ensureCreatorReport(elements, state, key)));
  if (state.activeTab === "payments" && CREATOR_REPORTS[state.activePaymentTab || "travelers"]) await ensureCreatorReport(elements, state, state.activePaymentTab || "travelers");
}
