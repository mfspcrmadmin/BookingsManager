const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const controller = fs.readFileSync('app/js/booking-controller.js', 'utf8');
const toggle = controller.slice(controller.indexOf('function onBookingBrowserCollapseToggleClick()'), controller.indexOf('function onBookingBrowserStagesToggleClick('));

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.hostname !== 'small.test') return route.abort();
      const file = path.resolve('app', '.' + url.pathname);
      if (!file.startsWith(path.resolve('app') + path.sep) || !fs.existsSync(file)) return route.abort();
      let body = fs.readFileSync(file);
      if (file.endsWith('widget.html')) body = Buffer.from(body.toString().replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, ''));
      return route.fulfill({ contentType: file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html', body });
    });
    for (const width of [1440, 1080, 960, 768, 540, 375]) {
      await page.setViewportSize({ width, height: width <= 540 ? 400 : 720 });
      await page.goto('http://small.test/widget.html');
      await page.evaluate(async toggleSource => {
        window.ZOHO = { CRM: { API: { searchRecord: async () => ({ data: [] }) } } };
        const dom = await import('./js/dom.js');
        const shell = await import('./js/booking-shell.js');
        const store = await import('./js/state.js');
        window.elements = dom.elements;
        window.state = store.state;
        Object.assign(window, shell);
        Object.assign(state, { initialized: true, bookingBrowserFiltersApplied: true,
          bookingBrowserStageOptions: ['Proposal Sent'], bookingBrowserStages: ['Proposal Sent'],
          bookingBrowserPendingStages: ['Proposal Sent'], bookingBrowserHasMore: false,
          bookings: Array.from({ length: 20 }, (_, i) => ({ id: String(i + 1), Deal_Name: 'Booking ' + (i + 1),
            MFSP_Reference: 'TEST' + i, Stage: 'Proposal Sent', Arrival_Date: '2027-03-06', Departure_Date: '2027-03-08' })) });
        window.renderBookingBrowserPanel = () => renderBookingBrowser({ elements, state, onBookingSelected: booking => {
          // Model the accepted selection before the CRM read completes.
          state.bookingBrowserSmallQueueOpen = false;
          state.bookingWorkspaceLoadingLabel = booking.Deal_Name;
          state.bookingWorkspaceLoadingContext = { id: booking.id, name: booking.Deal_Name };
          state.selectedBookingId = booking.id;
          renderBookingWorkspace(elements, state);
          renderBookingBrowserPanel();
        } });
        window.onBookingBrowserSizeToggleClick = () => {
          state.bookingBrowserWide = !state.bookingBrowserWide;
          renderBookingWorkspace(elements, state);
          renderBookingBrowserPanel();
        };
        (0, eval)(toggleSource);
        elements.bookingBrowserRailToggle.onclick = onBookingBrowserCollapseToggleClick;
        elements.bookingBrowserCollapseToggle.onclick = onBookingBrowserCollapseToggleClick;
        elements.bookingBrowserSizeToggle.onclick = onBookingBrowserSizeToggleClick;
        window.draw = () => { renderBookingWorkspace(elements, state); renderBookingBrowserPanel(); };
        window.matchMedia('(max-width: 1080px)').addEventListener('change', draw);
        draw();
      }, toggle);
      await page.locator('[data-browser-booking-id="2"]').focus();
      await page.keyboard.press('Enter');
      await page.waitForTimeout(300);
      if (width > 1080) {
        assert.equal(await page.locator('#booking-browser-panel.is-collapsed').count(), 0);
        // Resizing / increasing browser zoom also reveals the active workspace.
        await page.setViewportSize({ width: 960, height: 720 });
        await page.waitForTimeout(300);
      }
      assert.equal(await page.locator('#booking-browser-panel.is-collapsed').count(), 1);
      assert.equal(await page.locator('#booking-browser-rail-toggle').isVisible(), true);
      assert.equal(await page.evaluate(() => document.activeElement.id), 'booking-main-shell');
      const geometry = await page.locator('#booking-main-shell').evaluate(el => ({ top: el.getBoundingClientRect().top, overflow: document.documentElement.scrollWidth > innerWidth }));
      assert.ok(geometry.top >= 0 && geometry.top < 150, JSON.stringify({ width, geometry }));
      assert.equal(geometry.overflow, false, 'horizontal overflow at ' + width);
      await page.locator('#booking-browser-rail-toggle').click();
      assert.equal(await page.locator('#booking-browser-panel.is-collapsed').count(), 0);
      assert.equal(await page.evaluate(() => document.activeElement.dataset.browserBookingId), '2');
      assert.deepEqual(await page.evaluate(() => state.bookingBrowserStages), ['Proposal Sent']);
      await page.locator('#booking-browser-size-toggle').click();
      assert.equal(await page.locator('dialog.booking-queue-overlay[open]').count(), 1);
      await page.locator('#booking-browser-collapse-toggle').click();
      assert.equal(await page.locator('dialog.booking-queue-overlay').count(), 0);
      assert.equal(await page.locator('#booking-browser-panel.is-collapsed').count(), 1);
      await page.evaluate(() => {
        state.selectedBookingId = '';
        state.bookingWorkspaceLoadingLabel = '';
        state.bookingBrowserCollapsed = false;
        draw();
      });
      assert.equal(await page.locator('.queue-booking-card').first().isVisible(), true);
    }
    assert.deepEqual(errors, []);
    console.log('Small-screen queue navigation passed at 1440, 1080, 960, 768, 540 and 375 CSS pixels.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
