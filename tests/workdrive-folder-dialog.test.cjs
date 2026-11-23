const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('app/js/workdrive-folder-dialog.js', 'utf8').replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, '');
function setup(output, booking) {
  const calls = [];
  const context = vm.createContext({
    recordEditLocks: { write: async (module, id, work) => { calls.push(['lock', module, id]); return work(); } },
    crmExecuteFunction: async (name, args) => { calls.push([name, JSON.parse(args.requestBody)]); return { details: { output: JSON.stringify(output) } }; },
    crmGetRecord: async () => booking
  });
  vm.runInContext(source, context);
  return { context, calls };
}
test('folder creation uses the bounded gateway and confirms the saved folder', async () => {
  const booking = { id: '123', Booking_Workdrive_Folder_ID: 'folder' };
  const f = setup({ error: false, booking_folder_id: 'folder' }, booking);
  assert.equal(await f.context.createBookingFolder('123', () => {}), booking);
  assert.equal(f.calls[0][1], 'Deals');
  assert.equal(f.calls[1][1].operation, 'booking_createworkdrivefolder');
  assert.equal(f.calls[1][1].bookingId, '123');
});
test('provider errors and missing or mismatching acknowledgements block success', async () => {
  for (const [output, booking, expected] of [
    [{ error: true, message: 'Agency has no Workdrive Folder ID' }, {}, /Agency has no/],
    [{}, {}, /not confirmed/],
    [{ error: false, booking_folder_id: 'folder' }, { id: '123', Booking_Workdrive_Folder_ID: 'other' }, /could not be confirmed/]
  ]) {
    const f = setup(output, booking);
    await assert.rejects(f.context.createBookingFolder('123', () => {}), expected);
    assert.equal(f.calls.filter(c => c[0] === 'widget_recordlease').length, 1);
  }
});
test('changed booking blocks creation before a write', async () => {
  const f = setup({}, {});
  await assert.rejects(f.context.createBookingFolder('123', () => { throw new Error('Booking changed'); }), /Booking changed/);
  assert.equal(f.calls.length, 1);
});

test('confirmed creation refreshes the same booking without overwriting other fields', () => {
  const controller = fs.readFileSync('app/js/booking-controller.js', 'utf8').replace(/\r\n/g, '\n');
  const start = controller.indexOf('function openBookingWorkdriveCreation(');
  let options, refreshes = 0;
  const original = { id: '123', Deal_Name: 'Keep my unsaved title' };
  const context = vm.createContext({ state: { selectedBookingId: '123', selectedBooking: original, bookings: [{ id: '123' }] }, elements: {},
    openWorkdriveFolderDialog: args => { options = args; }, renderBookingSummary: () => refreshes++, renderBookingWorkspace: () => refreshes++ });
  vm.runInContext(controller.slice(start, controller.indexOf('\n}', start) + 2), context);
  context.openBookingWorkdriveCreation();
  assert.equal(options.autoCreate, true);
  options.onCreated({ id: '123', Booking_Workdrive_Folder_ID: 'folder', Deal_Name: 'Old server title' });
  assert.equal(original.Booking_Workdrive_Folder_ID, 'folder');
  assert.equal(original.Deal_Name, 'Keep my unsaved title');
  assert.equal(context.state.bookings[0].Booking_Workdrive_Folder_ID, 'folder');
  assert.equal(refreshes, 2);
  context.state.selectedBookingId = '456'; context.state.selectedBooking = { id: '456' };
  assert.equal(options.isCurrent(), false);
  options.onCreated({ Booking_Workdrive_Folder_ID: 'another' });
  assert.equal(context.state.selectedBooking.Booking_Workdrive_Folder_ID, undefined);
  assert.equal(refreshes, 2);
});

test('quick creation starts immediately and ignores duplicate clicks while waiting', async () => {
  const f = setup({ error: false, booking_folder_id: 'folder' }, { id: '123', Booking_Workdrive_Folder_ID: 'folder' });
  const nodes = new Map(); let dialog, finish, created;
  f.context.simplifyErrorMessage = text => text;
  f.context.document = {
    querySelector: () => dialog?.isConnected ? dialog : null,
    body: { appendChild(node) { node.isConnected = true; } },
    createElement() {
      dialog = { isConnected: false, setAttribute() {}, addEventListener() {}, showModal() {},
        querySelector(key) { if (!nodes.has(key)) nodes.set(key, { focus() {}, setAttribute() {} }); return nodes.get(key); } };
      return dialog;
    }
  };
  const execute = f.context.crmExecuteFunction;
  f.context.crmExecuteFunction = async (...args) => { await new Promise(resolve => { finish = resolve; }); return execute(...args); };
  f.context.openWorkdriveFolderDialog({ bookingId: '123', isCurrent: () => true, autoCreate: true, onCreated: booking => { created = booking; } });
  for (let attempt = 0; !finish && attempt < 20; attempt++) await new Promise(setImmediate);
  assert.equal(typeof finish, 'function');
  assert.equal(nodes.get('[data-spinner]').hidden, false);
  assert.equal(nodes.get('[data-create]').disabled, true);
  assert.equal(created, undefined);
  await nodes.get('[data-create]').onclick();
  finish(); await new Promise(setImmediate);
  assert.equal(created.Booking_Workdrive_Folder_ID, 'folder');
  assert.equal(nodes.get('[data-create]').hidden, true);
  assert.equal(nodes.get('[data-spinner]').hidden, true);
  assert.match(nodes.get('[data-message]').textContent, /open it from/);
  assert.equal(f.calls.filter(call => call[0] === 'widget_recordlease').length, 1);
});
