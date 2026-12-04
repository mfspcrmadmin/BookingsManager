const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../app/js/render.js'), 'utf8');
function fn(name) {
  const start = source.search(new RegExp('^(?:export )?function ' + name + '\\(', 'm'));
  assert.ok(start >= 0, name);
  const rest = source.slice(start).replace(/^export /, ''), end = /\r?\n}/.exec(rest);
  return rest.slice(0, end.index + end[0].length);
}
const escapeHtml = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
function context() {
  const c = vm.createContext({
    escapeHtml, getMailRecordId: row => row.id, getMailSubject: row => row.subject,
    formatMailValue: value => value, getMailField: (row, keys) => keys.map(key => row[key]).find(Boolean) || '',
    getMailRecordTimeValue: () => '', formatDateTime: value => value,
    renderMailRow: (_, value) => escapeHtml(value), compareMailRecordsByMostRecent: () => 0,
    getValidatedSelectedMailRecordId: () => '', getMailRecordById: () => null,
    buildMailViewerMarkup: () => '', getServiceSupplierName: row => row.Supplier?.name || 'No supplier linked'
  });
  vm.runInContext(['renderMailList', 'renderCommunicationServices', 'renderCommunicationServiceEditor', 'renderEmailsPanel'].map(fn).join('\n'), c);
  return c;
}
const broken = { id: 'broken', communication_id: 'comm', subject: 'Old supplier draft', communication_status: 'Draft', service_links_valid: false, send_blocked: true };

test('a broken draft retains its checkbox and a visible warning while sent rows stay unselectable', () => {
  const c = context();
  const html = c.renderMailList([broken, { ...broken, id: 'sent', communication_status: 'Sent' }], 'drafts', '', '', { broken: true });
  assert.match(html, /data-draft-select="broken"[^>]*checked/);
  assert.doesNotMatch(html, /data-draft-select="sent"/);
  assert.match(html, /mail-draft-warning-label[^>]*>Service links need review/);
});

test('mixed selections retain every selected draft, disable Send and keep Delete available with an explanation', () => {
  const c = context(), nodes = {};
  const elements = new Proxy(nodes, { get: (target, key) => target[key] ||= { classList: { toggle() {} } } });
  const state = {
    selectedBooking: { id: '123' }, selectedBookingId: '123', draftSelectionBookingId: '123',
    emailDrafts: [{ id: 'valid', subject: 'Valid draft', communication_status: 'Draft' }, broken],
    selectedDraftIds: { valid: true, broken: true }, mailContentByKey: {}
  };
  c.renderEmailsPanel(elements, state);
  assert.equal(state.selectedDraftIds.broken, true);
  assert.equal(nodes.mailSendSelected.disabled, true);
  assert.equal(nodes.mailDeleteSelected.disabled, false);
  assert.equal(nodes.mailSelectAllDrafts.checked, true);
  assert.equal(nodes.mailBulkValidation.hidden, false);
  assert.match(nodes.mailBulkValidation.textContent, /Old supplier draft/);
  assert.match(nodes.mailBulkValidation.textContent, /still delete/);
});

test('broken service details open with an explicit repair action and escaped diagnostics', () => {
  const c = context(), element = { dataset: {} };
  c.renderCommunicationServices(element, { ...broken, service_link_errors: ['Missing <service>'] }, { services: [] });
  assert.equal(element.open, true);
  assert.match(element.innerHTML, /data-review-communication-services/);
  assert.match(element.innerHTML, /Select the current services, save and regenerate/);
  assert.match(element.innerHTML, /Missing &lt;service&gt;/);
});

test('a rebuild requirement is visible even when the selected service relationships are now valid', () => {
  const c = context(), row = { ...broken, service_links_valid: true, requires_regeneration: true };
  assert.match(c.renderMailList([row], 'drafts', '', ''), /Regenerate draft before sending/);
  const element = { dataset: {} };
  c.renderCommunicationServices(element, row, { services: [] });
  assert.equal(element.open, true);
  assert.match(element.innerHTML, /Regenerate draft before sending/);
});

test('sent history never offers an enabled repair action', () => {
  const c = context(), element = { dataset: {} };
  c.renderCommunicationServices(element, { ...broken, communication_status: 'Sent' }, { services: [] });
  assert.match(element.innerHTML, /data-review-communication-services disabled/);
});

test('service choices display the actual date, product and supplier rather than an ambiguous sequence number', () => {
  const c = context(), elements = { mailEditServices: {}, mailEditServicesList: {}, mailEditServiceOptions: {} };
  c.renderCommunicationServiceEditor(elements, { draftEditorOpen: true, draftEditorServiceIds: [], services: [{ id: '10', Name: '5/1', Service_Date: '2027-03-25', Product_Description: 'Car at Disposal: Lisboa', Supplier: { name: 'Limoutravel' } }] });
  assert.match(elements.mailEditServiceOptions.innerHTML, /10 \| 2027-03-25 \| Car at Disposal: Lisboa \| Limoutravel/);
});
