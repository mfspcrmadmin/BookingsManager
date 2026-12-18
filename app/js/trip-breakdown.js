import { crmGetRecord } from "./api.js";
import { loadBookingServicesForBooking, loadBookingStepsForBooking } from "./data.js";
import { escapeHtml } from "./utils.js";
import { buildTripBreakdown, breakdownGroups, breakdownMoney } from "./trip-breakdown-model.js";
import { createTripBreakdownPdf, saveTripBreakdownPdf } from "./trip-breakdown-pdf.js";

let activeDialog = null;

function customerStep(step) {
  // CRM's customer-facing Included field can contain rich text. Parse it in an
  // inert template and retain plain text only; never export internal step notes.
  const template = document.createElement('template');
  template.innerHTML = String(step.Included || '').replace(/<\/(?:p|div|li)>|<br\s*\/?>/gi, '\n');
  template.content.querySelectorAll('script,style,iframe,object').forEach(node => node.remove());
  return { ...step, Included: template.content.textContent || '' };
}

function reviewMarkup(model) {
  const e = escapeHtml, money = cents => e(breakdownMoney(cents, model.currency));
  const groups = breakdownGroups(model);
  return '<header class="breakdown-journey"><span class="breakdown-eyebrow">YOUR JOURNEY · ' + e(model.reference) + '</span><h3>' + e(model.title) + '</h3><p>' + e([model.arrival || "Dates TBC", model.departure, model.guests ? model.guests + " guests" : ""].filter(Boolean).join(" · ")) + '</p>' +
    (model.agency ? '<p>In collaboration with ' + e([model.agency, model.contact].filter(Boolean).join(" · ")) + '</p>' : '') + '</header>' +
    (model.warnings.length ? '<aside class="breakdown-warnings" aria-label="Review notices"><strong>Before downloading</strong><ul>' + model.warnings.map(w => '<li>' + e(w) + '</li>').join('') + '</ul></aside>' : '') +
    '<div class="breakdown-rules">All booking services are reviewed, regardless of table filters. ' + model.excluded.cancelled + ' cancelled without charges excluded. ' + (model.excluded.deleted + model.excluded.descriptive) + ' deleted, draft or description-only records excluded.</div>' +
    groups.map(group => '<section class="breakdown-group"><h3>' + e(group.label) + '</h3><div class="breakdown-table-wrap"><table><caption class="sr-only">' + e(group.label) + ' prices</caption><thead><tr><th scope="col">Date</th><th scope="col">Service &amp; details</th><th scope="col">Sales price</th></tr></thead><tbody>' + group.rows.map(row => '<tr><td>' + e(row.date || 'TBC') + '</td><td><strong>' + e(row.title) + '</strong>' + (row.details ? '<p>' + e(row.details) + '</p>' : '') + (row.status ? '<span class="breakdown-status">' + e(row.status) + '</span>' : '') + row.issues.map(issue => '<span class="breakdown-issue">' + e(issue) + '</span>').join('') + (row.cancellation ? '<label class="breakdown-charge"><input type="checkbox" data-confirm-charge="' + e(row.id) + '"> I confirm ' + money(row.cents) + ' is the applicable customer cancellation charge.</label>' : '') + '</td><td>' + money(row.cents) + '</td></tr>').join('') + '</tbody><tfoot><tr><th colspan="2" scope="row">Subtotal' + (group.label.startsWith('Optional') ? ' (excluded)' : '') + '</th><td>' + money(group.total) + '</td></tr></tfoot></table></div></section>').join('') +
    (!model.rows.length ? '<p class="breakdown-empty">No eligible services are available for this booking.</p>' : '') +
    '<div class="breakdown-total"><span>' + (model.partial ? 'Known services subtotal' : 'Total trip price') + '</span><strong>' + money(model.total) + '</strong></div>' +
    '<div class="breakdown-reconciliation"><span>Booking sales total: <strong>' + money(model.bookingTotal) + '</strong></span><span>Difference: <strong>' + (model.difference === null ? 'TBC' : money(model.difference)) + '</strong></span></div>' +
    (model.difference !== 0 || model.rows.some(row => row.pending) ? '<label class="breakdown-ack"><input type="checkbox" data-confirm-review> I have reviewed the totals and pending confirmations.</label>' : '') +
    '<p class="breakdown-footnote">Optional services are outside the trip total. Prices are total customer sales amounts for each service, with the recorded quantity already applied. Download only; no document is saved to CRM or WorkDrive.</p>';
}

export async function openTripBreakdown({ state, trigger }) {
  if (activeDialog) { activeDialog.focus(); return; }
  const bookingId = String(state.selectedBookingId || state.selectedBooking?.id || "");
  const requestId = state.bookingWorkspaceRequestId;
  if (!bookingId) return;
  const dialog = document.createElement('dialog');
  dialog.className = 'trip-breakdown-dialog';
  dialog.setAttribute('aria-labelledby', 'trip-breakdown-title');
  dialog.innerHTML = '<div class="breakdown-dialog-header"><div><span class="breakdown-eyebrow">MADE FOR SPAIN &amp; PORTUGAL</span><h2 id="trip-breakdown-title">Trip breakdown</h2></div><button type="button" class="button tertiary compact" data-close aria-label="Close trip breakdown">✕</button></div><div class="breakdown-body" aria-busy="true"><p role="status"><span class="table-loading-indicator" aria-hidden="true"></span> Loading all booking services and prices…</p></div><footer class="breakdown-dialog-footer"><p data-feedback role="status" aria-live="polite"></p><div><button type="button" class="button tertiary" data-refresh>Refresh prices</button><button type="button" class="button" data-download disabled>Download PDF</button></div></footer>';
  document.body.appendChild(dialog);
  activeDialog = dialog;
  let model = null, busy = false;
  const body = dialog.querySelector('.breakdown-body'), feedback = dialog.querySelector('[data-feedback]');
  const download = dialog.querySelector('[data-download]'), refresh = dialog.querySelector('[data-refresh]');
  const current = () => dialog.isConnected && String(state.selectedBookingId || state.selectedBooking?.id) === bookingId && state.bookingWorkspaceRequestId === requestId;
  const close = () => { if (dialog.open) dialog.close(); };
  dialog.addEventListener('close', () => {
    clearInterval(watch);
    dialog.remove();
    if (activeDialog === dialog) activeDialog = null;
    const target = trigger?.isConnected ? trigger : document.querySelector('[data-trip-breakdown]');
    if (String(state.selectedBookingId || state.selectedBooking?.id) === bookingId) target?.focus({ preventScroll: true });
  }, { once: true });
  const watch = setInterval(() => { if (!current()) close(); }, 250);
  dialog.querySelector('[data-close]').addEventListener('click', close);
  dialog.addEventListener('click', event => { if (event.target === dialog) { const r = dialog.getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) close(); } });
  function updateButton() {
    download.disabled = busy || !model || model.blocked || [...body.querySelectorAll('input[type="checkbox"]')].some(input => !input.checked);
    refresh.disabled = busy;
  }
  body.addEventListener('change', updateButton);
  async function load() {
    let timer;
    let result;
    try {
      result = await Promise.race([
        Promise.all([crmGetRecord('Deals', bookingId), loadBookingServicesForBooking(bookingId), loadBookingStepsForBooking(bookingId)]),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Loading prices timed out. Use Refresh prices to try again.')), 60000); })
      ]);
    } finally { clearTimeout(timer); }
    const [booking, services, steps] = result;
    if (!current()) throw new Error('The active booking changed. Reopen the breakdown.');
    if (String(booking?.id) !== bookingId) throw new Error('The booking could not be verified.');
    return buildTripBreakdown(booking, services, steps.map(customerStep), model ? new Date(model.issued + 'T12:00:00Z') : new Date());
  }
  function render(next) { model = next; body.innerHTML = reviewMarkup(model); body.scrollTop = 0; }
  async function reload() {
    if (busy) return;
    busy = true; updateButton(); body.setAttribute('aria-busy', 'true');
    feedback.innerHTML = '<span class="table-loading-indicator" aria-hidden="true"></span> Refreshing all prices…';
    try { const next = await load(); if (current()) { render(next); feedback.textContent = model.blocked ? 'Resolve the highlighted data issues before downloading.' : 'Review the prices below, then download your PDF.'; } }
    catch (error) { if (current()) { model = null; body.innerHTML = '<p class="breakdown-issue">The breakdown could not be loaded. Use Refresh prices to retry.</p>'; feedback.textContent = error.message || 'Could not load prices.'; } }
    finally { busy = false; body.setAttribute('aria-busy', 'false'); updateButton(); }
  }
  refresh.addEventListener('click', () => void reload());
  download.addEventListener('click', async () => {
    if (download.disabled || !current()) return;
    busy = true; updateButton(); body.setAttribute('aria-busy', 'true');
    download.innerHTML = '<span class="table-loading-indicator" aria-hidden="true"></span> Preparing PDF…';
    feedback.textContent = 'Checking the latest prices…';
    try {
      const fresh = await load();
      if (JSON.stringify(fresh) !== JSON.stringify(model)) {
        render(fresh); feedback.textContent = 'Booking details or prices changed. Review the refreshed breakdown before downloading.'; return;
      }
      const pdf = await createTripBreakdownPdf(model);
      if (!current()) return;
      saveTripBreakdownPdf(pdf, model.reference);
      feedback.textContent = 'PDF downloaded. No document was saved to CRM or WorkDrive.';
    } catch (error) { if (current()) feedback.textContent = error.message || 'Could not download the PDF. Please try again.'; }
    finally { busy = false; download.textContent = 'Download PDF'; body.setAttribute('aria-busy', 'false'); updateButton(); }
  });
  dialog.showModal();
  dialog.querySelector('[data-close]').focus();
  await reload();
}
