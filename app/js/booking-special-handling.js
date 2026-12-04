import { escapeHtml } from "./utils.js";
import { offerFieldConflictReview, offerPendingWriteCheck } from "./field-conflict-review.js";
import { crmGetFields, crmGetRecord, crmGetRelatedRecords, crmUpdateRecord } from "./api.js";

export function specialValue(raw) {
  if (raw === true) return "Yes";
  if (raw === false) return "No";
  const value = String(raw ?? "").trim();
  return !value || value === "-None-" ? "Not provided" : value;
}
export function specialState(raw, tone = 'wow') {
  const value = specialValue(raw);
  const active = value.toLowerCase() === 'yes';
  const pending = value === 'Not provided';
  const modifier = pending ? ' special-state--pending' : active ? ' special-state--' + (tone === 'wow' ? 'gold' : tone) : '';
  return '<span class="special-state' + modifier + '"' + (pending ? ' title="Pending information"' : '') + '>' + escapeHtml(value) + '</span>';
}
export function wowSummary(raw) {
  const template = document.createElement('template');
  template.innerHTML = safeSpecialHtml(raw);
  template.content.querySelectorAll('br').forEach(node => node.replaceWith(' '));
  template.content.querySelectorAll('p,div,li,h1,h2,h3,h4,tr').forEach(node => node.append(' '));
  const text = [...template.content.childNodes].map(node => node.textContent || '').join('').replace(/\s+/g, ' ').trim();
  return text.length > 140 ? text.slice(0, 137).trimEnd() + '…' : text;
}
export function costValue(raw) {
  const text = String(raw ?? "");
  return '<span class="cost-value' + (text.trim() && text.trim().toLowerCase() !== 'no' ? ' cost-value--blue' : '') + '">' + escapeHtml(text.trim() ? text : 'Not provided') + '</span>';
}

// Only recreate trusted formatting tags; no source attributes reach the live DOM.
export function safeSpecialHtml(raw) {
  const source = document.createElement('template');
  source.innerHTML = String(raw ?? '');
  const allowed = new Set(['P','DIV','BR','STRONG','B','EM','I','U','S','UL','OL','LI','BLOCKQUOTE','H1','H2','H3','H4','TABLE','THEAD','TBODY','TR','TH','TD','SPAN','A']);
  const walk = node => {
    if (node.nodeType === 3) return escapeHtml(node.textContent);
    if (node.nodeType !== 1 || ['SCRIPT','STYLE','IFRAME','OBJECT','SVG','MATH','TEMPLATE'].includes(node.tagName)) return '';
    const body = [...node.childNodes].map(walk).join('');
    if (!allowed.has(node.tagName)) return body;
    const tag = node.tagName.toLowerCase();
    let attrs = '';
    if (tag === 'a' && /^https?:\/\//i.test(node.getAttribute('href') || '')) attrs = ' href="' + escapeHtml(node.getAttribute('href')) + '" target="_blank" rel="noopener noreferrer"';
    const styles = ['color', 'background-color', 'font-weight', 'font-style', 'text-decoration', 'text-align'].map(key => {
      const value = node.style.getPropertyValue(key);
      return value && /^[a-z0-9#(),.%\s-]+$/i.test(value) ? key + ':' + value : '';
    }).filter(Boolean).join(';');
    if (styles) attrs += ' style="' + escapeHtml(styles) + '"';
    return '<' + tag + attrs + '>' + body + (tag === 'br' ? '' : '</' + tag + '>');
  };
  return [...source.content.childNodes].map(walk).join('') || '<span class="overview-missing">Not provided</span>';
}

export function renderSpecialHandling(booking) {
  const active = specialValue(booking.Has_WOW_Moment).toLowerCase() === 'yes';
  const card = (field, label, icon, tone) => '<section class="overview-section special-card special-card--' + tone + (specialValue(booking[field]).toLowerCase() === 'yes' ? ' is-active' : '') + '"><h2><span class="special-card-title"><span class="special-icon" aria-hidden="true">' + icon + '</span>' + label + '</span>' + specialState(booking[field], tone) + '</h2></section>';
  return '<div class="special-handling"><section class="overview-section special-card special-wow' + (active ? ' is-active' : '') + '" data-wow-block tabindex="-1"><h2><span class="special-card-title"><span class="special-icon" aria-hidden="true">✦</span>WOW Moment</span>' + specialState(booking.Has_WOW_Moment) + '</h2><div class="special-description" data-wow-details role="status">Loading…</div><div class="special-linked-services"><h3>Linked services</h3><div data-wow-services role="status">Loading…</div></div></section>' +
    card('Virginia_Notice', 'Virginia Notice', 'ⓘ', 'info') +
    card('Is_Hidden_Doorways', 'Hidden Doorways', '◇', 'doorways') +
    card('VIP_Treatment', 'VIP Treatment', '♛', 'vip') + '</div>';
}

export async function loadSpecialHandling(container, booking) {
  const services = container.querySelector('[data-wow-services]');
  const details = container.querySelector('[data-wow-details]');
  if (!services || !details) return;
  const retry = (target, message) => { target.innerHTML = '<span>' + escapeHtml(message) + '</span> <button type="button" class="button tertiary compact">Retry</button>'; target.querySelector('button').onclick = () => { void loadSpecialHandling(container, booking); }; };
  await Promise.allSettled([
    (async () => {
      try {
        const rows = [];
        for (let page = 1; ; page++) {
          const batch = await crmGetRelatedRecords('Deals', booking.id, 'Booking_Services16', { page, perPage: 200 });
          rows.push(...batch);
          if (batch.length < 200) break;
          if (page >= 100) throw new Error('Too many services. Open CRM to review all services.');
        }
        services.innerHTML = rows.length ? '<ul class="special-services">' + rows.map(row => '<li><button type="button" class="button tertiary compact" data-wow-service="' + escapeHtml(row.id) + '">' + escapeHtml(row.Name || row.Product_Description || row.WOW_Moment_Services?.name || 'Booking service') + '</button></li>').join('') + '</ul>' : '<span class="overview-missing">No services linked</span>';
        services.querySelectorAll('[data-wow-service]').forEach(button => { button.onclick = async () => {
          try { await ZOHO.CRM.UI.Record.open({ Entity: 'Booking_Services', RecordID: button.dataset.wowService }); }
          catch (_) { retry(services, 'Could not open the service.'); }
        }; });
      } catch (error) { retry(services, 'Could not load WOW Moment Services. ' + error.message); }
    })(),
    (async () => {
      try {
        // Confirm native record/field access before invoking the existing connection.
        const native = await crmGetRecord('Deals', booking.id);
        if (!native || native.WOW_Moment_Details === undefined) throw new Error('Field unavailable. Check CRM permissions.');
        if (!native.WOW_Moment_Details) { details.innerHTML = safeSpecialHtml(''); return; }
        let result = await ZOHO.CRM.CONNECTION.invoke('crm_oauth_connection', {
          method: 'GET', url: 'https://www.zohoapis.eu/crm/v8/Deals/' + encodeURIComponent(booking.id) + '/actions/fetch_full_data',
          parameters: { fields: 'WOW_Moment_Details' }, param_type: 1
        });
        for (let depth = 0; depth < 8; depth++) {
          if (typeof result === 'string') { result = JSON.parse(result); continue; }
          if (result?.data) break;
          result = result?.details?.statusMessage ?? result?.details?.response ?? result?.response ?? result?.body;
        }
        const row = result?.data?.find(item => String(item.id) === String(booking.id));
        if (!row || row.WOW_Moment_Details === undefined) throw new Error('Complete details could not be retrieved.');
        details.innerHTML = safeSpecialHtml(row.WOW_Moment_Details);
      } catch (error) { retry(details, 'Could not load complete WOW Moment Details. ' + error.message); }
    })()
  ]);
}

export function renderSpecialStatus(elements, state, openDetails) {
  const host = document.getElementById('booking-special-status');
  if (!host) return;
  const booking = state.selectedBooking;
  if (state.costBreakdownEditing && host.dataset.bookingId === String(booking?.id)) return;
  host.dataset.bookingId = String(booking?.id || '');
  const wow = specialValue(booking?.Has_WOW_Moment);
  const active = wow.toLowerCase() === 'yes';
  const summary = wowSummary(booking?.WOW_Moment_Details);
  const secondaryCost = !String(booking?.Cost_Breakdown ?? '').trim() || String(booking?.Cost_Breakdown ?? '').trim().toLowerCase() === 'no';
  host.innerHTML = '<article class="booking-status-item special-cost' + (secondaryCost ? ' is-secondary' : '') + '"><span class="label">Cost breakdown</span><button type="button" class="cost-edit" aria-label="Edit Cost Breakdown">' + costValue(booking?.Cost_Breakdown) + '<span class="cost-pencil" aria-hidden="true">✎</span></button></article><article class="booking-status-item special-status-wow' + (active ? ' is-active' : '') + '"><strong class="special-status-title"><span aria-hidden="true">✦</span> WOW Moment</strong>' + (summary && summary !== 'Not provided' ? '<span class="special-status-description">' + escapeHtml(summary) + '</span>' : '') + (!active ? specialState(booking?.Has_WOW_Moment) : '') + '<button type="button" class="special-details-link" data-wow-open>View special handling →</button></article>';
  host.querySelector('[data-wow-open]').disabled = !booking;
  host.querySelector('[data-wow-open]').onclick = openDetails;
  const trigger = host.querySelector('.cost-edit');
  trigger.disabled = !booking || booking.Cost_Breakdown === undefined || booking.$editable === false;
  trigger.onclick = async () => {
    if (state.costBreakdownEditing) return;
    state.costBreakdownEditing = true;
    const id = String(booking.id), version = state.bookingWorkspaceRequestId;
    const current = () => state.selectedBooking === booking && state.bookingWorkspaceRequestId === version;
    const article = trigger.parentElement;
    trigger.hidden = true;
    const form = document.createElement('form');
    form.className = 'cost-editor';
    form.setAttribute('data-edit-resource', 'Deals:' + id);
    form.innerHTML = '<textarea rows="4" maxlength="2000" aria-label="Cost Breakdown" disabled></textarea><div><button type="button" class="button tertiary compact" aria-label="Cancel Cost Breakdown" title="Cancel">✕</button><button type="submit" class="button tertiary compact" aria-label="Save Cost Breakdown" title="Save" disabled>✓</button></div><p role="status">Loading…</p>';
    article.append(form);
    const input = form.querySelector('textarea'), save = form.querySelector('[type="submit"]'), cancel = form.querySelector('[type="button"]'), feedback = form.querySelector('[role="status"]');
    let busy = false, ready = false, initial;
    const close = async () => {
      if (busy) return;
      state.costBreakdownEditing = false;
      form.remove(); trigger.hidden = false;
      if (current()) { renderSpecialStatus(elements, state, openDetails); host.querySelector('.cost-edit').focus(); }
    };
    cancel.onclick = () => { void close(); };
    form.onsubmit = async event => {
      event.preventDefault();
      if (busy || !ready || save.disabled || !current()) return;
      busy = true; input.disabled = save.disabled = cancel.disabled = true; feedback.textContent = 'Saving…';
      try {
        const fresh = await crmGetRecord('Deals', id);
        if (!fresh || fresh.$editable === false || fresh.Cost_Breakdown === undefined) throw new Error('Cost Breakdown is unavailable for editing.');
        if (String(fresh.Cost_Breakdown ?? '') !== initial) {
          const error = new Error('Cost Breakdown changed in another session. Your text is kept. Review the current value below.');
          error.currentValue = String(fresh.Cost_Breakdown ?? ''); throw error;
        }
        await crmUpdateRecord('Deals', { id, Cost_Breakdown: input.value }, { expectedRecord: fresh });
        if (current()) { booking.Cost_Breakdown = input.value; booking.Modified_Time = fresh.Modified_Time; }
        for (const row of state.bookings || []) if (String(row.id) === id) { row.Cost_Breakdown = input.value; row.Modified_Time = fresh.Modified_Time; }
        busy = false; await close();
      } catch (error) {
        feedback.textContent = error.message || 'Could not save Cost Breakdown. Your text has been kept.';
        if (Object.hasOwn(error, 'currentValue')) offerFieldConflictReview(form, error.currentValue, () => {
          initial = error.currentValue;
          feedback.textContent = 'Your text is kept. Review it, then Save when ready.';
        }, current);
        // An uncertain business write must be reconciled in CRM before another attempt.
        save.dataset.uncertain = String(error.resultUncertain === true);
        if (error.resultUncertain === true) {
          const submitted = input.value;
          offerPendingWriteCheck(form, async () => {
            if (busy) return;
            busy = true;
            try {
              const result = await crmUpdateRecord('Deals', { id, Cost_Breakdown: submitted }, { reconcileOnly: true });
              if (!result.reconciled) throw new Error('The save result is still unconfirmed. Your text is kept.');
              if (current()) { booking.Cost_Breakdown = submitted; booking.Modified_Time = result.details?.Modified_Time; }
              for (const row of state.bookings || []) if (String(row.id) === id) row.Cost_Breakdown = submitted;
              busy = false; await close();
            } finally { busy = false; }
          }, message => { feedback.textContent = message; }, current);
        }
      } finally { busy = false; input.disabled = cancel.disabled = false; save.disabled = save.dataset.uncertain === 'true'; }
    };
    try {
      const fields = await crmGetFields('Deals');
      const field = fields.find(item => item.api_name === 'Cost_Breakdown');
      if (!field || field.read_only || field.field_read_only || field.operation_type?.api_update === false || field.visible === false) throw new Error('You do not have permission to edit Cost Breakdown.');
      if (!form.isConnected || !current()) return;
      // No reservation until saving.
      const fresh = await crmGetRecord('Deals', id);
      if (!form.isConnected || !current()) return;
      if (!fresh || fresh.Cost_Breakdown === undefined || fresh.$editable === false) throw new Error('Cost Breakdown is unavailable for editing.');
      initial = String(fresh.Cost_Breakdown ?? ''); input.value = initial; ready = true;
      input.disabled = save.disabled = false; feedback.textContent = ''; input.focus();
    } catch (error) { feedback.textContent = error.message || 'Could not open Cost Breakdown.'; }
  };
}
