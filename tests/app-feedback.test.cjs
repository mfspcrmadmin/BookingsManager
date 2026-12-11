const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

function setup(reducedMotion = false, root) {
  const events = new Map(), timeouts = new Map();
  let dialog;
  let created = 0;
  let timerId = 0;
  const timers = new Map();
  const context = vm.createContext({
    addEventListener(name, handler) { events.set(name, handler); },
    setTimeout(callback, delay) { assert.equal(delay, 15000); const id = ++timerId; timeouts.set(id, () => { timeouts.delete(id); callback(); }); return id; },
    clearTimeout(id) { timeouts.delete(id); },
    setInterval(callback, delay) { assert.equal(delay, 30000); timers.set(++timerId, callback); return timerId; },
    clearInterval(id) { timers.delete(id); },
    matchMedia() { return { matches: reducedMotion }; },
    document: {
      getElementById: () => dialog,
      querySelectorAll: selector => selector.includes("communication-editor") && root ? [root] : [],
      body: { appendChild: node => { dialog = node; } },
      createElement: () => {
        created++;
        const children = {};
        return {
          dataset: {}, handlers: {}, open: false,
          setAttribute() {}, focus() {},
          querySelector(selector) { return children[selector] ||= { focus() {}, select() {}, attributes: {}, setAttribute(key, value) { this.attributes[key] = value; }, getAttribute(key) { return this.attributes[key]; }, removeAttribute(key) { delete this.attributes[key]; }, hidden: false }; },
          addEventListener(event, handler) { this.handlers[event] = handler; },
          showModal() { this.open = true; }, show() { this.open = true; }, close() { this.open = false; }
        };
      }
    },
    setButtonsDisabled() {}
  });
  const feedback = fs.readFileSync(path.join(__dirname, "../app/js/app-feedback.js"), "utf8").replace(/export /g, "");
  const render = fs.readFileSync(path.join(__dirname, "../app/js/render.js"), "utf8");
  const handlers = ["setNotice", "setError", "clearLoading"].map(name => {
    const start = render.indexOf("export function " + name + "(");
    const rest = render.slice(start);
    return rest.slice(0, rest.search(/\r?\n}/) + (rest.includes("\r\n") ? 3 : 2)).replace("export ", "");
  }).join("\n");
  vm.runInContext(feedback + "\n" + handlers, context);
  return { context, dialog: () => dialog, created: () => created, timers, events, timeouts };
}

test('legacy technical date errors explain what must be filled in and use a validation title', () => {
  const f = setup();
  f.context.setError({}, 'Arrival and departure dates are required in CRM in YYYY-MM-DD format. Review the booking dates before continuing; any linked Ezus project is preserved.');
  assert.equal(f.dialog().querySelector('h3').textContent, 'Complete the booking dates');
  assert.match(f.dialog().querySelector('p').textContent, /Fill in both the arrival and departure dates/);
  assert.doesNotMatch(f.dialog().querySelector('p').textContent, /YYYY-MM-DD|Pending operations/);
});

test("loading becomes a closable error and cleanup does not dismiss it", () => {
  const { context, dialog, created } = setup();
  context.setNotice({}, "Saving...", { loading: true });
  assert.equal(dialog().querySelector("[data-feedback-spinner]").hidden, false);
  assert.equal(dialog().querySelector("[data-feedback-close]").hidden, true);
  let prevented = false;
  dialog().handlers.cancel({ preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  context.setError({}, "CRM rejected the update");
  context.clearLoading({}, {});
  assert.equal(created(), 1);
  assert.equal(dialog().open, true);
  assert.equal(dialog().dataset.kind, "error");
  assert.equal(dialog().querySelector("p").textContent, "CRM rejected the update");
  assert.equal(dialog().querySelector("[data-feedback-close]").hidden, false);
  dialog().querySelector("[data-feedback-close]").onclick();
  assert.equal(dialog().open, false);
});

test("sync rotates all six GIFs without repeats and preserves the timer across phases", () => {
  const { context, dialog, timers } = setup();
  const loading = { loading: true, progress: { completed: 0, total: 6 } };
  context.setNotice({}, "Syncing", loading);
  const image = dialog().querySelector('[data-feedback-sync-gif]');
  const sources = new Set([image.getAttribute('src')]);
  const timer = [...timers.values()][0];
  context.setNotice({}, "Next phase", loading);
  assert.equal([...timers.values()][0], timer);
  assert.equal(sources.has(image.getAttribute('src')), true);
  for (let i = 0; i < 5; i++) { timer(); sources.add(image.getAttribute('src')); }
  assert.equal(sources.size, 6);
  assert.deepEqual([...sources].sort(), ['sync-bean.gif', 'sync-boy.gif', 'sync-kermit.gif', 'sync-meditation.gif', 'sync-shrek-donkey.gif', 'sync-typing.gif'].map(name => 'assets/' + name));
  assert.equal(sources.has('assets/sync-typing.gif'), true);
  for (const source of sources) assert.equal(fs.existsSync(path.join(__dirname, '../app', source)), true);
  const previous = image.getAttribute('src');
  timer();
  assert.notEqual(image.getAttribute('src'), previous);
  context.setError({}, "Sync failed");
  assert.equal(timers.size, 0);
  assert.equal(image.getAttribute('src'), undefined);
  context.setNotice({}, "Syncing again", loading);
  assert.equal(timers.size, 1);
  context.clearLoading({}, {});
  assert.equal(timers.size, 0);
});

test("reduced motion disables GIF rotation", () => {
  const { context, dialog, timers } = setup(true);
  context.setNotice({}, "Syncing", { loading: true, progress: { completed: 0, total: 6 } });
  assert.equal(timers.size, 0);
  assert.equal(dialog().querySelector('[data-feedback-sync-gif]').hidden, true);
});

test("function JSON shows its message and never its serialized envelope", () => {
  const { context, dialog } = setup();
  const output = { error: false, message: "Synchronization done successfully!" };
  for (const input of [output, JSON.stringify(output), JSON.stringify(JSON.stringify(output)), { details: { output: JSON.stringify(output) } }]) {
    context.setNotice({}, input);
    assert.equal(dialog().querySelector("p").textContent, output.message);
  }
  for (const input of ['{"broken":', { code: "INVALID_DATA" }, ["technical", "payload"]]) {
    context.setError({}, input);
    assert.equal(dialog().querySelector("p").textContent, "The action couldn't be completed. Check the current record before trying again. If this continues, contact your administrator.");
  }
});

test("loading ends without a notice while important results remain until closed", () => {
  const { context, dialog } = setup();
  context.setNotice({}, "Loading...", { loading: true });
  context.clearLoading({}, {});
  assert.equal(dialog().open, false);
  context.setNotice({}, "Sync launched");
  context.clearLoading({}, {});
  assert.equal(dialog().open, true);
  context.setNotice({}, "Routine message", { silent: true });
  assert.equal(dialog().open, false);
});

test("sync progress replaces the spinner, stays below completion during refresh and resets on error", () => {
  const { context, dialog } = setup();
  context.setNotice({}, "Refreshing booking data", { loading: true, progress: { completed: 5, total: 6,
    steps: [{ label: '<Services>', state: 'done' }, { label: 'Refresh booking', state: 'current' }] } });
  assert.equal(dialog().querySelector('[data-feedback-spinner]').hidden, true);
  assert.equal(dialog().querySelector('[data-feedback-progress]').hidden, false);
  const html = dialog().querySelector('[data-feedback-progress]').innerHTML;
  assert.match(html, /max="6" value="5"/);
  assert.match(html, /5 of 6 steps complete/);
  assert.match(html, /&lt;Services>/);
  assert.match(html, /aria-current="step"/);
  context.setNotice({}, "Waiting for CRM", { loading: true, progress: { completed: null, total: 6, steps: [] } });
  assert.doesNotMatch(dialog().querySelector('[data-feedback-progress]').innerHTML, /value=/);
  context.setError({}, "Result uncertain");
  context.clearLoading({}, {});
  assert.equal(dialog().querySelector('[data-feedback-progress]').hidden, true);
  assert.equal(dialog().querySelector('[data-feedback-close]').hidden, false);
  assert.equal(dialog().open, true);
});


test("editing errors explain how to recover without exposing module IDs", () => {
  const { context } = setup();
  const text = context.formatFeedbackMessage("This Booking_Services record (123) is being edited by Ana in another editor or session. Other records can still be edited.", "error");
  assert.match(text, /Ana has this record open/);
  assert.match(text, /90 seconds/);
  assert.match(text, /30 minutes/);
  assert.doesNotMatch(text, /Booking_Services|123/);
  assert.match(context.formatFeedbackMessage("This editor lost its editing lock.", "error"), /entered changes are kept.*saving again/);
});

test("technical errors are simplified while business and recovery instructions survive", () => {
  const { context } = setup();
  assert.match(context.formatFeedbackMessage("TypeError: Cannot read properties of undefined", "error"), /Check the current record/);
  assert.match(context.formatFeedbackMessage("Failed to fetch", "error"), /connection was interrupted/);
  for (const text of ["Paid prepayments cannot be edited.", "The payment was saved but its result could not be confirmed. Reopen recovery before creating another payment.", "Choose a supplier."]) {
    assert.equal(context.formatFeedbackMessage(text, "error"), text);
  }
  assert.equal(context.formatFeedbackMessage("Failed to fetch", "info"), "Failed to fetch");
});


function recoveryRoot() {
  return { isConnected: true, dataset: { editResource: "Deals:1" }, closest: () => null, getClientRects: () => [1], querySelectorAll: () => [] };
}

test('late lock events from another booking cannot replace the current recovery notice', () => {
  const f = setup();
  f.context.configureEditingRecovery(() => 'booking-1', detail => detail.id === '1');
  f.events.get('record-edit-lock-blocked')({ detail: { module: 'Deals', id: '1', holder: 'Ana', checkAvailability: async () => ({ available: false }) } });
  f.events.get('record-edit-lock-lost')({ detail: { module: 'Deals', id: '2', holder: 'Wrong booking', checkAvailability: async () => ({ available: true }) } });
  f.context.setError({}, 'Another session is editing this record');
  assert.match(f.dialog().querySelector('p').textContent, /Ana/);
  assert.doesNotMatch(f.dialog().querySelector('p').textContent, /Wrong booking/);
});

test("blocked session shows its holder and manual checks coalesce until available", async () => {
  const f = setup(); let resolve, calls = 0;
  f.events.get("record-edit-lock-blocked")({ detail: { module: "Deals", id: "1", holder: "Ana", checkAvailability: () => { calls++; return new Promise(done => { resolve = done; }); } } });
  f.context.setError({}, "This record is being edited by Ana in another editor or session.");
  const dialog = f.dialog(), check = dialog.querySelector('[data-editing-check]');
  assert.equal(dialog.querySelector('[data-editing-recovery]').hidden, false);
  assert.match(dialog.querySelector('p').textContent, /Ana/);
  assert.equal(dialog.querySelector('[data-editing-copy]').hidden, true);
  assert.equal(f.timeouts.size, 1);
  check.onclick(); check.onclick();
  assert.equal(calls, 1); assert.equal(check.disabled, true);
  resolve({ available: true }); await new Promise(setImmediate);
  assert.match(dialog.querySelector('[data-editing-status]').textContent, /now available/);
  assert.equal(check.disabled, true); assert.equal(f.timeouts.size, 0);
});
test('lost editing sessions reconnect in place without requiring users to copy text or reopen', async () => {
  const f = setup(); let finish, attempts = 0;
  const root = recoveryRoot();
  f.context.document.querySelectorAll = selector => selector.includes('communication-editor') ? [root] : [];
  f.events.get('record-edit-lock-lost')({ detail: { module: 'Deals', id: '1', checkAvailability: async () => ({ available: true }),
    resumeEditing: () => { attempts++; return new Promise(resolve => { finish = resolve; }); } } });
  f.context.setError({}, 'This editor lost its editing lock.');
  const dialog = f.dialog(), button = dialog.querySelector('[data-editing-check]');
  assert.equal(button.textContent, 'Reconnect editing');
  button.onclick(); button.onclick(); assert.equal(attempts, 1);
  finish({ available: true, resumed: true }); await new Promise(setImmediate);
  assert.match(dialog.querySelector('[data-editing-status]').textContent, /continue in the same editor/);
  assert.doesNotMatch(dialog.querySelector('p').textContent, /close and reopen|Copy any/);
});

test("automatic check updates the holder and dismissal stops polling", async () => {
  const f = setup(); let calls = 0;
  f.events.get("record-edit-lock-blocked")({ detail: { module: "Deals", id: "1", checkAvailability: async () => { calls++; return { available: false, holder: "Bea" }; } } });
  f.context.setError({}, "Another session is editing this record");
  await [...f.timeouts.values()][0](); await new Promise(setImmediate);
  assert.equal(calls, 1); assert.match(f.dialog().querySelector('p').textContent, /Bea/);
  assert.equal(f.timeouts.size, 1);
  f.dialog().querySelector('[data-feedback-close]').onclick();
  // The browser's close event performs timer cleanup.
  f.dialog().handlers.close();
  assert.equal(f.timeouts.size, 0);
});

test("late checks cannot update another booking and failed checks allow manual retry", async () => {
  const f = setup(); let context = 'booking1', resolve;
  f.context.configureEditingRecovery(() => context);
  f.events.get("record-edit-lock-blocked")({ detail: { module: "Deals", id: "1", checkAvailability: () => new Promise(done => { resolve = done; }) } });
  f.context.setError({}, "Another session is editing this record");
  const check = f.dialog().querySelector('[data-editing-check]'); check.onclick();
  context = 'booking2';
  const previous = f.dialog().querySelector('[data-editing-status]').textContent;
  resolve({ available: true }); await new Promise(setImmediate);
  assert.equal(f.dialog().querySelector('[data-editing-status]').textContent, previous);
  assert.equal(f.timeouts.size, 0);
  f.events.get('record-edit-lock-clear')();
  assert.equal(f.dialog().querySelector('[data-editing-recovery]').hidden, true);
  f.events.get("record-edit-lock-blocked")({ detail: { module: "Deals", id: "1", checkAvailability: async () => { throw new Error('offline'); } } });
  f.context.setError({}, "Another session is editing this record");
  check.onclick(); await new Promise(setImmediate);
  assert.equal(check.disabled, false); assert.equal(f.timeouts.size, 0);
  assert.match(f.dialog().querySelector('[data-editing-status]').textContent, /Check your connection/);
});

test("lost session copies current form values and provides manual clipboard fallback", async () => {
  const root = recoveryRoot(); let value = 'My unsaved note';
  const input = { type: 'text', labels: [{ textContent: 'Note' }], closest: () => null, getClientRects: () => [1], parentElement: { closest: () => null }, matches: () => false, get value() { return value; } };
  const secret = { ...input, type: 'password', value: 'secret' };
  root.querySelectorAll = () => [input, secret];
  const f = setup(false, root); let copied;
  f.context.navigator = { clipboard: { writeText: async text => { copied = text; } } };
  f.events.get('record-edit-lock-lost')({ detail: { module: 'Deals', id: '1', checkAvailability: async () => ({ available: true }) } });
  f.context.setError({}, 'This editor lost its editing lock.');
  const copy = f.dialog().querySelector('[data-editing-copy]');
  assert.equal(copy.hidden, false);
  value = 'Latest unsaved note';
  await copy.onclick();
  assert.equal(copied, 'Note:\nLatest unsaved note'); assert.doesNotMatch(copied, /secret/);
  f.context.navigator.clipboard.writeText = async () => { throw new Error('denied'); };
  await copy.onclick();
  const fallback = f.dialog().querySelector('[data-editing-text]');
  assert.equal(fallback.hidden, false); assert.equal(fallback.value, copied);
  root.isConnected = false;
  copied = ''; await copy.onclick(); assert.equal(copied, '');
});


test("background tabs pause availability requests and unrelated editors cannot be copied", async () => {
  const root = recoveryRoot(); root.dataset.editResource = 'Deals:other';
  const f = setup(false, root); let calls = 0;
  f.events.get('record-edit-lock-lost')({ detail: { module: 'Deals', id: '1', checkAvailability: async () => { calls++; return { available: false }; } } });
  f.context.setError({}, 'This editor lost its editing lock.');
  assert.equal(f.dialog().querySelector('[data-editing-copy]').hidden, true);
  f.context.document.hidden = true;
  [...f.timeouts.values()][0]();
  assert.equal(calls, 0);
  f.context.document.hidden = false;
  [...f.timeouts.values()].at(-1)(); await new Promise(setImmediate);
  assert.equal(calls, 1);
  f.context.clearFeedback('error');
  assert.equal(f.timeouts.size, 0);
});
