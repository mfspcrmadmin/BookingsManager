const { test } = require('node:test');
const assert = require('node:assert/strict');
const update = require('./helpers/booking-queue-record.cjs');

test('confirmed detail refresh replaces only its queue record and clears old search labels', () => {
  const old = { id:'one', Deal_Name:'Old', Travelers_Number:'2', Sales_Price:'10' };
  const other = { id:'two', Deal_Name:'Other' };
  const state = { bookings:[old, other], selectedBookingId:'two', bookingIndex:{ old, other } };
  const saved = { id:'one', Deal_Name:'Updated', Stage:'Quotation', Arrival_Date:'2027-07-20', Departure_Date:'2027-07-28', Travellers_Number:4, Sales_Price_inc_Taxes:120, Account_Name:{id:'agency',name:'Agency'}, Owner:{id:'owner',name:'Owner'}, Last_Ezus_Sync_At:'2026-12-10T12:00:00Z' };
  update(state, saved);
  assert.equal(state.bookings.length, 2);
  assert.equal(state.bookings[1], other);
  assert.equal(state.selectedBookingId, 'two');
  assert.equal(state.bookings[0].Deal_Name, 'Updated');
  assert.equal(state.bookings[0].Stage, 'Quotation');
  assert.equal(state.bookings[0].Arrival_Date, saved.Arrival_Date);
  assert.equal(state.bookings[0].Departure_Date, saved.Departure_Date);
  assert.equal(state.bookings[0].Travelers_Number, '4');
  assert.equal(state.bookings[0].Sales_Price, '120');
  assert.equal(state.bookings[0].Account_Name.name, 'Agency');
  assert.equal(state.bookings[0].Last_Ezus_Sync_At, saved.Last_Ezus_Sync_At);
  assert.equal(state.bookingIndex.old, undefined);
  assert.equal(state.bookingIndex.updated, saved);
  assert.equal(state.bookingIndex.other, other);
});

test('cleared values replace old values and an unlisted booking is not inserted', () => {
  const state = { bookings:[{id:'one', Arrival_Date:'2027-07-20', Travelers_Number:'4', Account_Name:{name:'Old'}}], bookingIndex:{} };
  update(state, {id:'one', Arrival_Date:null, Travellers_Number:0, Account_Name:null});
  assert.equal(state.bookings[0].Arrival_Date, '');
  assert.equal(state.bookings[0].Travelers_Number, '0');
  assert.equal(state.bookings[0].Account_Name, null);
  update(state, {id:'unlisted', Deal_Name:'Not in this queue'});
  assert.equal(state.bookings.length, 1);
  assert.equal(state.bookings[0].id, 'one');
});
