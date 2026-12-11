const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

const source = fs.readFileSync(path.join(__dirname, "../app/js/booking-controller.js"), "utf8");
const initSource = source.slice(source.indexOf("export async function init()" )).replace(/^export /, "");

for (const mode of ["pending", "rejected", "deep-link"]) {
  test("startup loads Booking Queue when optional tag loading is " + mode, async () => {
    let loaded = false;
    let stageMetadataLoaded = false, tagsStarted = false, navigationCount = 0, releaseBooking;
    const bookingReady = new Promise(resolve => { releaseBooking = resolve; });
    const noop = () => {};
    let resizeCalls = 0;
    const ZOHO = { embeddedApp: { init: async () => {} }, CRM: { UI: { Resize: async () => { resizeCalls++; } } } };
    const context = vm.createContext({
      state: {}, elements: {}, ZOHO, window: { ZOHO, addEventListener: noop }, console: { warn: noop },
      createReviewNotesNavigation: () => {
        const index = navigationCount++;
        return { receive: noop, start: async () => {
          if (mode === 'deep-link' && index === 1) {
            await bookingReady;
            context.state.selectedBooking = { id: 'linked-booking' };
          }
        } };
      }, registerZohoEmbeddedAppListeners: noop,
      parsePrepaymentTarget: noop, parseBookingTarget: noop,
      configureServicesController: noop, loadBookingWorkspace: noop, onSyncEzusClick: noop,
      initializeServiceTableColumns: noop, bindEvents: noop, populateStatusOptions: noop,
      initServiceTextSize: noop, loadServiceTextSizeForUser: noop,
      syncBulkPanels: noop, hideSearchResults: noop, setButtonsDisabled: noop,
      renderBookingWorkspace: noop, renderBookingSummary: noop, renderServicesWorkspace: noop,
      renderActiveTab: noop, renderBookingBrowserPanel: noop, renderEmailsPanel: noop,
      renderTravelersWorkspace: noop, setError: noop,
      hydrateCurrentUser: async () => {}, hydrateBookingBrowserOwners: async () => {},
      initializeBookingTags: () => { tagsStarted = true; return mode === "pending" ? new Promise(() => {}) : Promise.reject(new Error("Tag field unavailable")); },
      hydrateBookingStageOptions: async () => { stageMetadataLoaded = true; },
      bootstrapBookingBrowserQueue: async () => {
        if (mode === 'deep-link') assert.equal(context.state.selectedBooking.id, 'linked-booking');
        loaded = true;
      }
    });
    vm.runInContext(initSource, context);
    const initialization = context.init();
    await new Promise(resolve => setImmediate(resolve));
    if (mode === 'deep-link') {
      assert.equal(loaded, false, 'Queue must wait for the linked booking');
      assert.equal(stageMetadataLoaded, false, 'Queue metadata must wait too');
      assert.equal(tagsStarted, false, 'Optional tags must not compete with the linked booking');
      releaseBooking();
      await new Promise(resolve => setImmediate(resolve));
    }
    assert.equal(loaded, true, "Tags must not block the booking list");
    await initialization;
    assert.equal(context.state.zohoInitDebug.status, "ready");
    assert.equal(resizeCalls, 0, "The web tab must leave viewport sizing to the host");
  });
}
