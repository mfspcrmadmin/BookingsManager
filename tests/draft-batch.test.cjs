const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

function setup() {
  const messages = [], calls = [];
  const drafts = ["d1", "d2", "d3"].map(id => ({ id, communication_id: "c-" + id, from: "sender@example.com", communication_status: "Draft" }));
  const state = { selectedBookingId: "b1", emailDrafts: drafts, selectedDraftIds: { d1: true, d2: true, d3: true }, mailContentByKey: {} };
  const context = vm.createContext({
    state, elements: { mailSendSpinner: {}, mailSendModalClose: {}, draftDeleteConfirmTitle: {}, draftDeleteConfirmDescription: {}, draftDeleteConfirmSubmit: {}, draftDeleteConfirmModal: {}, draftDeleteConfirmCancel: { focus() {} } },
    findMailRecordById: (records, _, id) => records.find(record => record.id === id),
    getMailCacheKey: (_, id) => id,
    getMailRecordId: record => record.id,
    removeMailRecordFromCollection: (records, _, id) => { const index = records.findIndex(record => record.id === id); if (index >= 0) records.splice(index, 1); },
    setError: (_, message) => { if (message) messages.push(message); }, setNotice() {}, renderEmailsPanel() {},
    showSendModal: message => messages.push(message),
    crmExecuteFunction: async (_, args) => { calls.push(args.draftId); return { success: true }; },
    extractFunctionPayload: response => response,
    getFunctionPayloadErrorDetails: payload => payload?.error ? { message: payload.error } : null,
    buildFunctionPayloadError: details => new Error(details.message),
    ensureBookingEmailsLoaded: async () => {},
    loadBookingServicesForBooking: async () => [{ id: 's1', Status_EZUS: 'On Request' }],
    applyServiceFilter() {}, renderSelectionPanel() {}, renderBookingSummary() {}
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../app/js/draft-batch.js"), "utf8").replace(/^export /gm, ""), context);
  const source = fs.readFileSync(path.join(__dirname, "../app/js/booking-controller.js"), "utf8");
  const helperStart = source.indexOf("async function sendCommunicationOnce(");
  vm.runInContext(source.slice(helperStart, source.indexOf("async function onSendDraftClick()", helperStart)), context);
  const start = source.indexOf("async function onSendSelectedDraftsClick()");
  const end = source.indexOf("\nfunction showSendModal", start);
  vm.runInContext(source.slice(start, end), context);
  for (const name of ["onDeleteSelectedDraftsClick", "deleteDraftBatch", "onConfirmDraftDelete", "closeDraftDeleteConfirmation"]) {
    const start = source.search(new RegExp("^(?:async )?function " + name + "\\(", "m"));
    const rest = source.slice(start);
    const end = rest.search(/\r?\n}\r?\n/);
    vm.runInContext(rest.slice(0, end) + "\n}", context);
  }
  return { context, state, messages, calls };
}

test("a damaged last draft prevents the entire selection from sending", async () => {
  const f = setup();
  Object.assign(f.state.emailDrafts[2], { service_links_valid: false, send_blocked: true, subject: 'Broken draft' });
  await f.context.onSendSelectedDraftsClick();
  assert.equal(f.calls.length, 0);
  assert.match(f.messages.at(-1), /No emails were sent.*Broken draft/);
  assert.equal(Object.keys(f.state.selectedDraftIds).length, 3);
});

test("all unread drafts are checked before sending, so a late discovered orphan causes no partial send", async () => {
  const f = setup(), checked = [];
  f.state.emailDrafts.forEach(row => { row.content_loaded = false; });
  f.context.loadBookingMailRecordsFromFunction = async (_, __, options) => {
    checked.push(options.communicationId);
    const row = f.state.emailDrafts.find(row => row.communication_id === options.communicationId);
    return [{ ...row, draft_id: 'native-' + row.id, service_links_valid: row.id !== 'd3', send_blocked: row.id === 'd3', content_loaded: true }];
  };
  await f.context.onSendSelectedDraftsClick();
  assert.equal(checked.length, 3);
  assert.equal(f.calls.length, 0);
  assert.match(f.messages.at(-1), /No emails were sent/);
  assert.equal(f.state.emailDrafts[2].send_blocked, true);
  assert.equal(Object.keys(f.state.selectedDraftIds).length, 3);
});

test("unread batch access failure and workspace changes stop before any send", async () => {
  for (const changed of [false, true]) {
    const f = setup();
    f.state.emailDrafts.forEach(row => { row.content_loaded = false; });
    f.context.loadBookingMailRecordsFromFunction = async () => {
      if (!changed) throw new Error('Access denied');
      f.state.bookingWorkspaceRequestId = 2;
      return [{ ...f.state.emailDrafts[0], draft_id: 'native', service_links_valid: true }];
    };
    await f.context.onSendSelectedDraftsClick();
    assert.equal(f.calls.length, 0);
    assert.match(f.messages.at(-1), /No emails were sent/);
  }
});

test("orphaned drafts remain selectable for confirmed deletion without deleting Booking Services", async () => {
  const f = setup(), deleted = [];
  f.state.emailDrafts.forEach(row => Object.assign(row, { service_links_valid: false, send_blocked: true }));
  f.context.crmExecuteFunction = async (name, args) => { deleted.push([name, args.communicationId]); return { success: true }; };
  f.context.onDeleteSelectedDraftsClick();
  assert.equal(deleted.length, 0);
  assert.equal(f.state.draftDeleteConfirmOpen, true);
  await f.context.onConfirmDraftDelete();
  assert.deepEqual(deleted, ['d1', 'd2', 'd3'].map(id => ['comm_deletecommunication', 'c-' + id]));
  assert.equal(f.state.emailDrafts.length, 0);
});

test("bulk drafts send strictly one at a time and clear confirmed selections", async () => {
  const f = setup();
  const calls = [];
  let release;
  f.context.crmExecuteFunction = async (_, args) => {
    calls.push(args.draftId);
    if (calls.length === 1) await new Promise(resolve => { release = resolve; });
    return { success: true };
  };
  const pending = f.context.onSendSelectedDraftsClick();
  assert.deepEqual(calls, ["d1"]);
  assert.equal(f.state.draftBatchSending, true);
  await f.context.onSendSelectedDraftsClick();
  assert.deepEqual(calls, ["d1"], "a second click cannot start another batch");
  release();
  await pending;
  assert.deepEqual(calls, ["d1", "d2", "d3"]);
  assert.equal(Object.keys(f.state.selectedDraftIds).length, 0);
  assert.ok(f.state.emailDrafts.every(record => record.communication_status === "Sent"));
  assert.equal(f.state.services[0].Status_EZUS, 'On Request');
  assert.equal(f.state.draftBatchSending, false);
  assert.ok(f.messages.includes("3 of 3 drafts confirmed sent."));
});

test("failure stops the batch and keeps only unsent drafts selected", async () => {
  const f = setup();
  f.context.crmExecuteFunction = async (_, args) => {
    f.calls.push(args.draftId);
    return args.draftId === "d2" ? { error: "Send failed" } : { success: true };
  };
  await f.context.onSendSelectedDraftsClick();
  assert.deepEqual(f.calls, ["d1", "d2"]);
  assert.deepEqual(Object.keys(f.state.selectedDraftIds), ["d2", "d3"]);
  assert.match(f.messages.at(-1), /1 of 3 drafts confirmed sent.*Delivery could not be confirmed/);
  assert.equal(f.state.services[0].Status_EZUS, 'On Request');
  assert.equal(f.state.draftEditorSaving, false);
});

test("invalid selection prevents any sends", async () => {
  const f = setup();
  f.state.emailDrafts[2].from = "";
  await f.context.onSendSelectedDraftsClick();
  assert.equal(f.calls.length, 0);
  assert.match(f.messages.at(-1), /Sender Email/);
});

test('uncertain batch stops, preserves remaining selection and never repeats the uncertain send', async () => {
  const f = setup();
  f.context.crmExecuteFunction = async (_, args) => {
    f.calls.push(args.draftId);
    return args.draftId === 'd2' ? { success: false, delivery_status: 'unknown' } : { success: true, delivery_status: 'sent' };
  };
  await f.context.onSendSelectedDraftsClick();
  assert.deepEqual(f.calls, ['d1', 'd2']);
  assert.deepEqual(Object.keys(f.state.selectedDraftIds), ['d2', 'd3']);
  assert.match(f.messages.at(-1), /1 of 3 drafts confirmed sent.*mailbox.*CC copy.*CRM.*No automatic retry/);
  await f.context.onSendSelectedDraftsClick();
  assert.deepEqual(f.calls, ['d1', 'd2']);
});

test("switching bookings stops before sending the next draft", async () => {
  const f = setup();
  f.context.crmExecuteFunction = async (_, args) => {
    f.calls.push(args.draftId);
    f.state.selectedBookingId = "b2";
    f.state.selectedDraftIds = { other: true };
    return { success: true };
  };
  await f.context.onSendSelectedDraftsClick();
  assert.deepEqual(f.calls, ["d1"]);
  assert.deepEqual(Object.keys(f.state.selectedDraftIds), ["other"]);
  assert.match(f.messages.at(-1), /Booking changed/);
});

test("empty response is not reported as a successful send", async () => {
  for (const response of [null, [], {}]) {
    const f = setup();
    f.context.crmExecuteFunction = async () => response;
    await f.context.onSendSelectedDraftsClick();
    assert.equal(Object.keys(f.state.selectedDraftIds).length, 3);
    assert.match(f.messages.at(-1), /0 of 3 drafts confirmed sent.*Delivery could not be confirmed/);
  }
});

test("bulk deletion requires confirmation and cancel performs no deletion", () => {
  const f = setup();
  f.context.onDeleteSelectedDraftsClick();
  assert.equal(f.calls.length, 0);
  assert.equal(f.state.draftDeleteConfirmOpen, true);
  assert.equal(f.context.elements.draftDeleteConfirmTitle.textContent, "Delete 3 selected drafts?");
  f.context.closeDraftDeleteConfirmation();
  assert.equal(f.state.pendingDraftBatchDeletion, null);
  assert.equal(f.calls.length, 0);
});

test("confirmed deletion uses captured selection and removes only confirmed records", async () => {
  const f = setup();
  const calls = [];
  f.context.crmExecuteFunction = async (name, args) => {
    assert.equal(name, "comm_deletecommunication");
    calls.push(args.communicationId);
    return { success: true };
  };
  f.state.selectedDraftIds = { d1: true, d2: true };
  f.context.onDeleteSelectedDraftsClick();
  f.state.selectedDraftIds.d3 = true;
  await f.context.onConfirmDraftDelete();
  assert.deepEqual(calls, ["c-d1", "c-d2"]);
  assert.deepEqual(f.state.emailDrafts.map(record => record.id), ["d3"]);
  assert.deepEqual(Object.keys(f.state.selectedDraftIds), ["d3"]);
  assert.equal(f.state.draftDeleteConfirmOpen, false);
});

test("bulk deletion stops on failure and keeps undeleted drafts selected", async () => {
  const f = setup();
  const calls = [];
  f.context.crmExecuteFunction = async (_, args) => {
    calls.push(args.communicationId);
    return args.communicationId === "c-d2" ? { error: "Deletion failed" } : { success: true };
  };
  f.context.onDeleteSelectedDraftsClick();
  await f.context.onConfirmDraftDelete();
  assert.deepEqual(calls, ["c-d1", "c-d2"]);
  assert.deepEqual(f.state.emailDrafts.map(record => record.id), ["d2", "d3"]);
  assert.deepEqual(Object.keys(f.state.selectedDraftIds), ["d2", "d3"]);
  assert.match(f.messages.at(-1), /1 of 3 drafts deleted.*Deletion failed/);
  assert.equal(f.state.draftEditorSaving, false);
});

test("changing bookings after deletion confirmation opens prevents deletion", async () => {
  const f = setup();
  f.context.onDeleteSelectedDraftsClick();
  f.state.selectedBookingId = "b2";
  await f.context.onConfirmDraftDelete();
  assert.equal(f.calls.length, 0);
});
