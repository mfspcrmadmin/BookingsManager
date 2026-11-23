const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { createHash } = require('node:crypto');
const ctx = vm.createContext({});
vm.runInContext(fs.readFileSync('app/js/sync-audit.js', 'utf8').replace(/^export /gm, ''), ctx);
const plain = value => JSON.parse(JSON.stringify(value));
const snap = record => ({ verified: true, record, retrieved: Object.keys(record) });
const schema = { Purchase_Price: 'currency', Quantity: 'integer', Supplier: 'lookup', Service_Date: 'date' };
function mutation(overrides = {}) {
  return ctx.buildAuditMutation({ operationId: '10', attemptId: '11', module: 'Booking_Services', recordId: '12',
    kind: 'update', process: 'services', origin: 'ezus_import', detectedAt: '2026-11-17T12:00:00+01:00',
    before: snap({ Purchase_Price: '925', Quantity: 2 }), after: snap({ Purchase_Price: '1243', Quantity: 2 }),
    requested: { Purchase_Price: 1243 }, schema: { Purchase_Price: 'currency', Quantity: 'integer' },
    receipt: { confirmed: true, recordId: '12', evidence: 'write_response' }, ...overrides });
}
test('exact numeric normalization removes formatting noise without rounding real differences', () => {
  for (const value of ['47482', '47482.0', '0047482.000', '4.7482e4', 47482]) assert.equal(ctx.auditDecimal(value), '47482');
  assert.equal(ctx.auditDecimal('-0.00'), '0');
  assert.equal(ctx.auditDecimal('0.01000'), '0.01');
  assert.equal(ctx.auditDecimal('9007199254740993.001'), '9007199254740993.001');
  assert.equal(ctx.compareAuditFields(snap({ p: '47482' }), snap({ p: '47482.0' }), { p: 'currency' }).length, 0);
  assert.equal(ctx.compareAuditFields(snap({ p: '1.001' }), snap({ p: '1.002' }), { p: 'currency' }).length, 1);
  for (const value of ['1,243', 'NaN', '1e99999']) assert.throws(() => ctx.auditDecimal(value));
});
test('unknown, explicitly absent and empty remain distinct', () => {
  assert.equal(ctx.auditField(null, 'p', 'currency').state, 'not_retrieved');
  assert.equal(ctx.auditField({ verified: true, record: {}, retrieved: ['p'] }, 'p', 'currency').state, 'not_retrieved');
  assert.equal(ctx.auditField({ verified: true, record: {}, retrieved: ['p'], absent: ['p'] }, 'p', 'currency').state, 'absent');
  assert.equal(ctx.auditField(snap({ p: null }), 'p', 'currency').state, 'empty');
  const changes = ctx.compareAuditFields(null, snap({ p: 20 }), { p: 'currency' });
  assert.equal(changes[0].certainty, 'unverified');
  assert.equal(changes[0].before.state, 'not_retrieved');
  assert.ok(!('value' in changes[0].before));
});
test('lookups use string IDs and preserve names even when names are identical', () => {
  const changes = ctx.compareAuditFields(snap({ Supplier: { id: '1', name: 'Same' } }), snap({ Supplier: { id: '2', name: 'Same' } }), { Supplier: 'lookup' });
  assert.equal(changes.length, 1); assert.equal(changes[0].after.value.name, 'Same');
  assert.equal(ctx.compareAuditFields(snap({ Supplier: { id: '1', name: 'Old' } }), snap({ Supplier: { id: '1', name: 'New' } }), { Supplier: 'lookup' }).length, 0);
  assert.equal(ctx.normalizeAuditValue({ id: 616617000161604260 }, 'lookup').state, 'invalid');
});
test('boolean, dates, timezones and multiselect normalize by type', () => {
  for (const [a, b, type] of [[false, 'false', 'boolean'], ['2026-10-25T02:30:00+02:00', '2026-10-25T00:30:00Z', 'datetime'], [['Spain', 'Portugal'], ['Portugal', 'Spain'], 'multiselectpicklist']]) {
    assert.equal(ctx.compareAuditFields(snap({ x: a }), snap({ x: b }), { x: type }).length, 0);
  }
  for (const value of ['2026-02-30', '2026-13-01']) assert.equal(ctx.normalizeAuditValue(value, 'date').state, 'invalid');
  for (const value of ['2026-10-25T02:30:00', '2026-10-25T24:00:00Z']) assert.equal(ctx.normalizeAuditValue(value, 'datetime').state, 'invalid');
  assert.equal(ctx.compareAuditFields(snap({ x: '2026-10-25T02:30:00+02:00' }), snap({ x: '2026-10-25T02:30:00+01:00' }), { x: 'datetime' }).length, 1);
  assert.equal(ctx.normalizeAuditValue('false ', 'boolean').state, 'invalid');
  assert.equal(ctx.normalizeAuditValue('2.5', 'integer').state, 'invalid');
});
test('long text placeholders are unknown evidence and meaningful whitespace survives', () => {
  assert.equal(ctx.normalizeAuditValue('ZCRMTAREA', 'textarea').state, 'invalid');
  assert.equal(ctx.compareAuditFields(snap({ n: 'note' }), snap({ n: 'note\n' }), { n: 'textarea' }).length, 1);
});
test('new services record initial values, identifiers, zero sales and no invented before', () => {
  const m = mutation({ kind: 'create', before: null, references: { item: 'ezus-item', step: 'ezus-step' },
    after: snap({ Purchase_Price: 100, Sales_Price: 0 }), requested: { Purchase_Price: 100, Sales_Price: 0 },
    schema: { Purchase_Price: 'currency', Sales_Price: 'currency' } });
  assert.equal(m.applied.length, 2); assert.equal(m.applied[0].before.state, 'record_absent');
  assert.equal(m.references.item, 'ezus-item');
  assert.match(ctx.describeAuditMutation(m).join(' '), /Venta unitaria: 0/);
});
test('no differences in source lists ever imply deletion', () => {
  assert.equal(ctx.summarizeAuditOperation([], { complete: true, readsComplete: false }).status, 'partial');
  const deleted = mutation({ kind: 'delete', after: null });
  assert.equal(ctx.summarizeAuditOperation([deleted], { complete: true, readsComplete: true }).servicesDeleted, 1);
  const uncertain = mutation({ kind: 'delete', receipt: {} });
  assert.equal(ctx.summarizeAuditOperation([uncertain], { complete: true, readsComplete: true }).servicesDeleted, 0);
});
test('requested and observed values remain separate; read divergence has no invented cause', () => {
  const m = mutation({ after: snap({ Purchase_Price: 1200, Quantity: 2 }) });
  assert.deepEqual(plain(m.divergence), ['Purchase_Price']);
  assert.equal(m.requested.Purchase_Price, 1243);
  assert.match(ctx.describeAuditMutation(m).join(' '), /causa no está acreditada/);
});
test('uncertain, rejected, partial, complete and no-change outcomes are distinct', () => {
  const complete = { complete: true, readsComplete: true };
  const good = mutation(), bad = mutation({ receipt: { rejected: true } }), uncertain = mutation({ receipt: {} });
  assert.equal(ctx.summarizeAuditOperation([good], complete).status, 'completed');
  assert.equal(ctx.summarizeAuditOperation([bad], complete).status, 'failed');
  assert.equal(ctx.summarizeAuditOperation([bad, good], complete).status, 'partial');
  assert.equal(ctx.summarizeAuditOperation([uncertain, good], complete).status, 'uncertain');
  assert.equal(uncertain.applied.length, 0);
  const same = mutation({ after: snap({ Purchase_Price: '925.00', Quantity: 2 }), requested: { Purchase_Price: 925 } });
  assert.equal(ctx.summarizeAuditOperation([same], complete).status, 'no_changes');
  assert.equal(ctx.summarizeAuditOperation([mutation({ before: null })], complete).status, 'uncertain');
});
test('write acknowledgement must identify the exact record', () => {
  assert.equal(mutation({ receipt: { confirmed: true, recordId: '99', evidence: 'write_response' } }).outcome, 'uncertain');
});

test('recovered confirmed evidence counts the mutation once and keeps attempt identities', () => {
  const summary = ctx.summarizeAuditOperation([mutation(), mutation({ attemptId: 'retry' })], { complete: true, readsComplete: true });
  assert.equal(summary.servicesModified, 1);
  assert.deepEqual(plain(summary.attempts), ['11', 'retry']);
});
test('initiator, executor and original author never substitute for one another', () => {
  const m = mutation({ initiator: { id: '1' }, executor: { id: '2' }, originalChange: { author: { id: '3' }, changedAt: '2026-11-16T10:00:00Z' } });
  assert.equal(m.originalChange, null); assert.equal(m.initiator.id, '1'); assert.equal(m.executor.id, '2');
  const proven = mutation({ originalChange: { author: { id: '3' }, changedAt: '2026-11-16T10:00:00Z', evidenceRef: 'native-history:42' } });
  assert.equal(proven.originalChange.author.id, '3');
  for (const origin of ['ezus_import', 'crm_direct', 'automation']) assert.equal(mutation({ origin }).origin, origin);
});
test('economic deltas distinguish unit price, quantity and observed total without forcing reconciliation', () => {
  const before = snap({ Purchase_Price: 925, Quantity: 2, Total_Purchase_Price: 1850 });
  const after = snap({ Purchase_Price: 1243, Quantity: 2, Total_Purchase_Price: 2486 });
  const delta = ctx.auditEconomicDelta(before, after);
  assert.equal(delta.Purchase_Price, '318'); assert.equal(delta.Quantity, '0'); assert.equal(delta.Total_Purchase_Price, '636');
  assert.equal(delta.Total_Sales_Price, null);
  assert.equal(ctx.auditEconomicDelta(snap({ Quantity: 1 }), snap({ Quantity: 3 })).Quantity, '2');
  assert.equal(ctx.auditEconomicDelta(snap({ Purchase_Price: '.1' }), snap({ Purchase_Price: '.2' })).Purchase_Price, null);
});
test('long notes round-trip losslessly within CRM limits including escaping and emoji', () => {
  const detail = { notes: '"\\\n🚆'.repeat(18000), version: 2 };
  const { manifest, fragments } = ctx.splitAuditEvidence(detail, 'op:1:step:2:service:3');
  assert.ok(fragments.length > 1); assert.equal(manifest.truncated, false);
  assert.ok(fragments.every(f => JSON.stringify(f).length <= 32000));
  assert.deepEqual(plain(ctx.joinAuditEvidence(manifest, [...fragments].reverse())), detail);
  assert.throws(() => ctx.joinAuditEvidence(manifest, fragments.slice(1)));
  assert.throws(() => ctx.joinAuditEvidence(manifest, fragments.map((f, i) => i === 1 ? { ...f, index: 0 } : f)));
});
test('lost log create is never blindly retried and confirmed evidence deduplicates by durable key', async () => {
  let writes = 0, saved;
  const adapter = { find: async () => saved, create: async (key, payload) => {
    writes++; saved = { confirmed: true, key, payload }; throw Error('lost response');
  } };
  await assert.rejects(ctx.persistAuditEvidence(adapter, 'same', { version: 2 }));
  assert.equal(writes, 1);
  const result = await ctx.persistAuditEvidence(adapter, 'same', { version: 2 });
  assert.equal(result.key, 'same'); assert.equal(writes, 1);
  await assert.rejects(ctx.persistAuditEvidence(adapter, 'same', { version: 3 }));
  assert.equal(writes, 1);
});

test('unique CRM names distinguish intent, result and every fragment, while replay deduplicates', async () => {
  const prefix = 'attempt|Deals|update|616617000169140301|' + 'a'.repeat(64);
  const events = [prefix + '|intent', prefix + '|result'];
  assert.equal(events[0].slice(0, 80), events[1].slice(0, 80)); // Previous naming collided.
  const rows = new Map(), names = new Set();
  let creates = 0;
  const adapter = {
    find: async key => rows.get(key),
    create: async (key, payload) => {
      const name = ctx.auditRecordName(key);
      assert.ok(name.length <= 120);
      assert.ok(!names.has(name), 'CRM rejects duplicate Name independently of Audit_Key');
      names.add(name); creates++;
      const row = { confirmed: true, key, payload };
      rows.set(key, row);
      return row;
    }
  };
  for (let replay = 0; replay < 2; replay++) for (const event of events) for (let part = 0; part < 3; part++) {
    const key = createHash('sha256').update('operation|' + event + '|' + part).digest('hex');
    await ctx.persistAuditEvidence(adapter, key, { event, part });
  }
  assert.equal(creates, 6);
  assert.equal(names.size, 6);
  assert.throws(() => ctx.auditRecordName('a'.repeat(63)));
});
test('audit failures do not conceal an uncertain business mutation', async () => {
  await assert.rejects(ctx.persistAuditEvidence({ find: async () => null, create: async () => ({ confirmed: false }) }, 'k', { version: 2 }));
  const m = mutation({ attemptId: 'retry-2', receipt: {} });
  assert.equal(m.attemptId, 'retry-2'); assert.equal(m.outcome, 'uncertain');
});

test('pagination requires verified EOF, unique IDs and booking membership', async () => {
  const pages = [{ verified: true, records: [{ id: '1', Booking: 'b' }], more: true, next: 'second' },
    { verified: true, records: [{ id: '2', Booking: 'b' }], more: false }];
  const read = await ctx.readCompleteAuditPages(async cursor => pages[cursor ? 1 : 0], { belongsTo: r => r.Booking === 'b' });
  assert.equal(read.records.length, 2); assert.equal(read.complete, true);
  for (const response of [{ records: [], more: false }, { verified: true, records: [] },
    { verified: true, records: [{ id: '1' }, { id: '1' }], more: false },
    { verified: true, records: [], more: true }, { verified: true, records: [{ id: '2', Booking: 'other' }], more: false }]) {
    await assert.rejects(ctx.readCompleteAuditPages(async () => response, { belongsTo: r => r.Booking === 'b' }));
  }
  await assert.rejects(ctx.readCompleteAuditPages(async () => ({ verified: true, records: [], more: true, next: 'same' })));
  await assert.rejects(ctx.readCompleteAuditPages(async () => { throw Error('API failure'); }));
  let cursor = 0;
  await assert.rejects(ctx.readCompleteAuditPages(async () => ({ verified: true, records: [], more: true, next: String(++cursor) }), { maxPages: 2 }));
});
