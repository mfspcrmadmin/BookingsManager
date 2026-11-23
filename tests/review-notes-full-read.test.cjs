const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('app/js/api.js', 'utf8').replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, '');
const full = JSON.stringify({ version: 1, notes: [{ id: 'one', body: 'Text '.repeat(150), author: 'User', at: '' }] });
function setup(result) {
  const calls = [], locks = [];
  const ctx = vm.createContext({ extractRecords: value => value.data || [],
    recordEditLocks: { write: async (module, id, fn) => { locks.push([module, id]); return fn(); } },
    ZOHO: { CRM: { API: { getRecord: async () => ({ data: [{ id: '123', Modified_Time: 'v1', Review_Notes: full.slice(0, 500) }] }) },
      FUNCTIONS: { execute: async (name, config) => { calls.push([name, JSON.parse(config.arguments)]); if (result instanceof Error) throw result; return result; } } } } });
  vm.runInContext(source, ctx);
  return { ctx, calls, locks };
}
test('booking reads replace the truncated rich-text projection with the full document', async () => {
  const f = setup({ code: 'SUCCESS', details: { output: JSON.stringify({ success: true, booking_id: '123', notesJson: full }) } });
  const booking = await f.ctx.crmGetRecord('Deals', '123');
  assert.equal(booking.Review_Notes, full); assert.equal(JSON.parse(booking.Review_Notes).notes.length, 1);
  assert.equal(booking.Modified_Time, 'v1'); assert.equal(f.calls.length, 1);
  const request = JSON.parse(f.calls[0][1].requestBody);
  assert.deepEqual(request, { operation: 'reviewnotes_read', bookingId: '123' });
  assert.equal(f.calls[0][0], 'widget_recordlease'); assert.equal(f.locks.length, 0);
});
test('a failed, malformed or wrong-booking full read never falls back to the partial notes', async () => {
  for (const result of [new Error('offline'), {}, { success: false, message: 'denied' },
    { success: true, booking_id: '999', notesJson: full },
    { code: 'DENIED', details: { output: JSON.stringify({ success: true, booking_id: '123', notesJson: full }) } }]) {
    const f = setup(result);
    await assert.rejects(f.ctx.crmGetRecord('Deals', '123'));
    assert.equal(f.calls.length, 1);
  }
});
test('notes repair uses the authenticated gateway and the booking lease', async () => {
  const f = setup({ success: true });
  await f.ctx.crmExecuteFunction('reviewnotes_repair', { bookingId: '123', expectedNotes: 'old', jsonPrefix: 'prefix' });
  const body = JSON.parse(f.calls[0][1].requestBody);
  assert.equal(body.operation, 'reviewnotes_repair'); assert.equal(body.expectedNotes, 'old');
  assert.deepEqual(f.locks, [['Deals', '123']]); assert.equal(f.calls[0][0], 'widget_recordlease');
});
test('notes-only reads skip the ordinary record projection entirely', async () => {
  const f = setup({ success: true, booking_id: '123', notesJson: full });
  f.ctx.ZOHO.CRM.API.getRecord = () => assert.fail('Redundant native read');
  const result = await f.ctx.crmGetRecord('Deals', '123', { reviewNotesOnly: true });
  assert.equal(result.Review_Notes, full); assert.equal(f.calls.length, 1);
});
