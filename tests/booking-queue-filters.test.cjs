const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const context = vm.createContext({});
vm.runInContext(fs.readFileSync('app/js/booking-queue-filters.js','utf8').replace(/^import .*;\r?\n/gm,'').replace(/^export /gm,''), context);
const base = { bookingBrowserFiltersApplied:true, bookingBrowserOwnerId:'owner', bookingBrowserPendingOwnerId:'owner',
  bookingBrowserSearchField:'booking_owner', bookingBrowserStages:['Testing','Quotation'], bookingBrowserPendingStages:['Quotation','Testing'] };
test('all stages are the baseline and only the active user contributes to the filter count', () => {
  const result = context.queueFilterSummary(base, ['Testing','Quotation']);
  assert.equal(result.count, 1); assert.equal(result.partialStages, false); assert.equal(result.pending, false);
});
test('all users and all stages need no chips or reset action', () => {
  const result = context.queueFilterSummary({...base, bookingBrowserOwnerId:'', bookingBrowserPendingOwnerId:''}, ['Testing','Quotation']);
  assert.equal(result.count, 0); assert.equal(result.pending, false);
});
test('pending field changes are recognized without pretending they are already applied', () => {
  const result = context.queueFilterSummary({...base, bookingBrowserPendingSearchField:'sales_rep'}, ['Testing','Quotation']);
  assert.equal(result.count, 1); assert.equal(result.pending, true);
});
test('a restricted stage selection contributes one secondary filter', () => {
  const result = context.queueFilterSummary({...base, bookingBrowserStages:['Testing'], bookingBrowserPendingStages:['Testing']}, ['Testing','Quotation']);
  assert.equal(result.count, 2); assert.equal(result.partialStages, true); assert.equal(result.pending, false);
});
