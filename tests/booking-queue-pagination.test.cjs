const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('app/js/booking-controller.js', 'utf8');
function setup(search, stages = ['Won']) {
  const calls = [];
  const c = vm.createContext({ state: { bookings: [], bookingBrowserMfsp: 'MFSP26' },
    mergeUniqueTextValues: a => [...new Set(a)], resolveBookingSearchCriteriaField: () => 'Owner',
    resolveBookingStageCriteriaField: () => 'Stage', escapeCriteriaValue: String,
    MODULES: { bookings: 'Deals' }, ZOHO_SDK_TIMEOUT_MS: 4000, withTimeout: p => p,
    crmSearchRecord: async (...args) => { calls.push(args); const result = search(...args); return Array.isArray(result) ? { records: result, moreRecords: result.length === 20 } : result; } });
  vm.runInContext(source.slice(source.indexOf('async function loadBookingsForBrowserFilters'), source.indexOf('async function loadMoreBrowserBookings')), c);
  return { c, calls, load: () => c.loadBookingsForBrowserFilters('user', stages, 'booking_owner'), commit: () => c.commitBrowserPage() };
}
test('first batch requests only twenty and MFSP is part of every remote query', async () => {
  const f = setup((m, q, page) => page === 1 ? Array.from({length: 20}, (_, i) => ({id: String(i)})) : [{id: 'remote-match'}]);
  f.c.state.bookings = await f.load(); f.commit();
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0][3], 20);
  assert.match(f.calls[0][1], /Deal_Name:equals:MFSP26/);
  assert.match(f.calls[0][1], /Owner:equals:user/);
  assert.match(f.calls[0][1], /MFSP_Reference:equals:MFSP26/);
  assert.equal(f.c.state.bookingBrowserHasMore, true);
  const next = await f.load(); f.commit();
  assert.equal(next[0].id, 'remote-match');
  assert.equal(f.calls[1][2], 2);
  assert.equal(f.c.state.bookingBrowserHasMore, false);
});
test('all stages are searched in groups within the ten-criteria limit, skipping empty groups', async () => {
  const f = setup((m, q) => q.includes('Stage:equals:S16') ? [{id:'last-stage'}] : [], Array.from({length: 17}, (_, i) => 'S' + i));
  assert.equal((await f.load())[0].id, 'last-stage'); f.commit();
  assert.equal(f.calls.length, 3);
  for (const call of f.calls) assert.ok((call[1].match(/:equals:|:starts_with:/g) || []).length <= 10);
  assert.equal(f.c.state.bookingBrowserHasMore, false);
});
test('failed later reads leave committed cursor available for retry', async () => {
  let fail = false;
  const f = setup(() => { if (fail) throw new Error('Denied'); return Array.from({length:20}, (_, i) => ({id:String(i)})); });
  await f.load(); f.commit(); fail = true;
  await assert.rejects(f.load(), /Denied/);
  assert.equal(f.c.state.bookingBrowserCursor.page, 2);
  fail = false; await f.load();
  assert.equal(f.calls[2][2], 2);
});

test('removing the owner keeps the global stage and reference/name query', async () => {
  const f = setup(() => [{id:'another-user-booking'}]);
  const rows = await f.c.loadBookingsForBrowserFilters('', ['Won'], 'booking_owner');
  assert.equal(rows[0].id, 'another-user-booking');
  assert.doesNotMatch(f.calls[0][1], /Owner:equals:/);
  assert.match(f.calls[0][1], /Stage:equals:Won/);
  assert.match(f.calls[0][1], /Deal_Name:equals:MFSP26/);
});

test('a short first group with empty remaining stages confirms that no more records exist', async () => {
  const f = setup((m, q) => q.includes('Stage:equals:S0)') ? [{id:'a'}, {id:'b'}] : [], Array.from({length:17}, (_, i) => 'S' + i));
  const rows = await f.load(); f.commit();
  assert.equal(rows.length, 2);
  assert.equal(f.calls.length, 3);
  assert.equal(f.c.state.bookingBrowserHasMore, false);
});
test('exactly twenty results with CRM more_records false do not offer another batch', async () => {
  const f = setup(() => ({ records: Array.from({length:20}, (_, i) => ({id:String(i)})), moreRecords:false }));
  assert.equal((await f.load()).length, 20); f.commit();
  assert.equal(f.c.state.bookingBrowserHasMore, false);
  assert.equal(f.calls.length, 1);
});
test('short stage groups fill twenty rows and retain the remainder without loss', async () => {
  const f = setup((m, q) => q.includes('Stage:equals:S0)') ? [{id:'a'}, {id:'b'}] : Array.from({length:19}, (_, i) => ({id:'last-' + i})), Array.from({length:8}, (_, i) => 'S' + i));
  const first = await f.load(); f.commit();
  assert.equal(first.length, 20);
  assert.equal(f.c.state.bookingBrowserHasMore, true);
  const second = await f.load(); f.commit();
  assert.equal(second.length, 1);
  assert.equal(new Set([...first, ...second].map(r => r.id)).size, 21);
  assert.equal(f.c.state.bookingBrowserHasMore, false);
});
