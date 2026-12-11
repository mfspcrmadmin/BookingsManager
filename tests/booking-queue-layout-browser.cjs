const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'msedge' });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.hostname !== 'queue.test') return route.abort();
      const file = path.resolve('app', '.' + url.pathname);
      if (!file.startsWith(path.resolve('app') + path.sep) || !fs.existsSync(file)) return route.abort();
      let body = fs.readFileSync(file);
      if (file.endsWith('widget.html')) body = Buffer.from(body.toString().replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, ''));
      return route.fulfill({ contentType: file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'text/html', body });
    });
    await page.goto('http://queue.test/widget.html');
    await page.evaluate(async () => {
      window.ZOHO = { CRM: { API: { searchRecord: async () => ({ data: [] }) } } };
      const { elements } = await import('./js/dom.js');
      const { renderBookingBrowser } = await import('./js/booking-shell.js');
      const { bindQueueFilters } = await import('./js/booking-queue-filters.js');
      const { initQueueDropdowns } = await import('./js/queue-dropdowns.js');
      window.queueState = { initialized: true, currentUserId: 'owner', currentUserRelationshipProfile: 'Administrator',
        bookingBrowserWide: false, bookingBrowserCollapsed: false, bookingBrowserFiltersApplied: true,
        bookingBrowserOwnerId: 'owner', bookingBrowserPendingOwnerId: 'owner', bookingBrowserSearchField: 'booking_owner',
        bookingBrowserStages: ['Request Qualified'], bookingBrowserPendingStages: ['Request Qualified'], bookingBrowserStageOptions: ['Request Qualified'],
        bookingBrowserOwnerOptions: [{ value: 'owner', label: '\u00c1ngela' }], bookingBrowserHasMore: true,
        selectedBookingId: '1', bookings: Array.from({ length: 20 }, (_, i) => ({ id: String(i + 1), Deal_Name: i ? 'Booking ' + i : 'IT Test · Angela', MFSP_Reference: 'TEST2026-' + i,
          Arrival_Date: '2026-09-15', Departure_Date: '2026-10-06', Travelers_Number: 2, Stage: 'Request Qualified', Owner: { id: 'owner', name: 'Ángela' } })) };
      window.drawQueue = () => renderBookingBrowser({ elements, state: queueState, onBookingSelected: b => { window.chosen = b.id; }, onLoadDeskTicket: async () => null });
      queueState.bookingBrowserStageOptions.push('Testing');
      queueState.bookingBrowserStages.push('Testing');
      queueState.bookingBrowserPendingStages.push('Testing');
      queueState.bookings[0].Stage = 'Testing';
      window.filterCalls = [];
      bindQueueFilters(elements, queueState, async options => {
        filterCalls.push(options);
        if (!options.refresh) {
          queueState.bookingBrowserOwnerId = queueState.bookingBrowserPendingOwnerId;
          queueState.bookingBrowserStages = [...queueState.bookingBrowserPendingStages];
          queueState.bookingBrowserSearchField = queueState.bookingBrowserPendingSearchField || queueState.bookingBrowserSearchField;
        }
        queueState.bookingBrowserMfsp = options.query === undefined ? elements.bookingBrowserMfsp.value : options.query;
        if (options.closeFilters) queueState.bookingBrowserFiltersOpen = false;
        drawQueue();
      });
      elements.bookingBrowserOwner.addEventListener('change', () => { queueState.bookingBrowserPendingOwnerId = elements.bookingBrowserOwner.value; drawQueue(); });
      elements.bookingBrowserSearchBy.addEventListener('change', () => { queueState.bookingBrowserPendingSearchField = elements.bookingBrowserSearchBy.value; drawQueue(); });
      elements.bookingBrowserStagesToggle.addEventListener('click', () => { queueState.bookingBrowserStagesMenuOpen = !queueState.bookingBrowserStagesMenuOpen; drawQueue(); });
      elements.bookingBrowserStagesMenu.addEventListener('change', () => {
        queueState.bookingBrowserPendingStages = [...elements.bookingBrowserStagesMenu.querySelectorAll('[data-stage-filter]:checked')].map(n => n.value); drawQueue();
      });
      drawQueue(); initQueueDropdowns();
    });
    await page.locator('.queue-booking-card').first().waitFor();
    assert.equal(await page.locator('.queue-booking-card').count(), 20);
    assert.equal(await page.locator('#booking-queue-table').isVisible(), false);
    assert.equal(await page.locator('.queue-secondary-filters').getAttribute('open'), null);
    assert.match(await page.locator('#booking-browser-count').textContent(), /20 bookings loaded.*More available/);
    assert.equal(await page.locator('.queue-booking-card.is-selected').count(), 1);
    const checkCompact = async () => {
      const box = await page.locator('.booking-browser-results-scroll').evaluate(el => ({ width: el.clientWidth, content: el.scrollWidth, height: el.clientHeight, total: el.scrollHeight }));
      assert.ok(box.content <= box.width + 1, JSON.stringify(box));
      assert.ok(box.height > 100 && box.total > box.height, JSON.stringify(box));
    };
    await checkCompact();
    const searchBox = await page.locator('.queue-primary-search').evaluate(el => {
      const input = el.querySelector('input').getBoundingClientRect();
      const icon = el.querySelector('[type=submit]').getBoundingClientRect();
      return { inputHeight: input.height, integrated: icon.left >= input.left && icon.right <= input.right };
    });
    assert.deepEqual(searchBox, {inputHeight:36, integrated:true});
    assert.equal(await page.locator('.queue-primary-search [type=submit] svg').count(), 1);
    assert.equal(await page.locator('[data-queue-clear-search]').isVisible(), false);
    assert.match(await page.locator('[data-queue-filters-label]').textContent(), /Filters.*1/);
    assert.equal(await page.locator('.queue-filter-chip').count(), 1);
    assert.match(await page.locator('.queue-filter-chip').textContent(), /Owner:/);
    assert.equal(await page.locator('.queue-card-owner').count(), 0);
    assert.match(await page.locator('.queue-booking-card[data-browser-booking-id="1"] .queue-sync-notice').textContent(), /Sync pending/);
    const selectedStyle = await page.locator('.queue-booking-card.is-selected').evaluate(el => ({background:getComputedStyle(el).backgroundColor, line:getComputedStyle(el).borderLeftWidth}));
    const normalStyle = await page.locator('.queue-booking-card:not(.is-selected)').first().evaluate(el => getComputedStyle(el).backgroundColor);
    assert.equal(selectedStyle.line, '3px'); assert.notEqual(selectedStyle.background, normalStyle);
    const type = await page.locator('.queue-card-title strong').first().evaluate(el => ({size:getComputedStyle(el).fontSize, weight:getComputedStyle(el).fontWeight, family:getComputedStyle(el).fontFamily}));
    assert.equal(type.size, '14px'); assert.equal(type.weight, '600'); assert.match(type.family, /Segoe UI/);
    const textControls = page.locator('#queue-text-size-controls');
    assert.equal(await textControls.isVisible(), true);
    await textControls.locator('[data-queue-text=increase]').click();
    assert.equal(await textControls.locator('output').textContent(), '14 px');
    assert.equal(await page.locator('.queue-card-title strong').first().evaluate(el => getComputedStyle(el).fontSize), '15px');
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('bookingsManager.bookingQueue.id:owner')).textSize), 14);
    await textControls.locator('[data-queue-text=decrease]').click();
    assert.equal(await textControls.locator('output').textContent(), '13 px');

    await page.locator('.queue-secondary-filters summary').click();
    await page.locator('#booking-browser-owner-trigger').waitFor({state:'visible'});
    assert.equal(await page.locator('#booking-browser-owner-trigger').isVisible(), true);
    assert.equal((await page.locator('#booking-browser-load').textContent()).trim(), 'Apply filters');
    await page.locator('#booking-browser-owner-trigger').click();
    await page.getByRole('combobox', {name:'Search users'}).fill('missing-user');
    assert.equal(await page.getByText('No users found', {exact:true}).isVisible(), true);
    await page.keyboard.press('Escape');
    await page.locator('#booking-browser-stages-toggle').click();
    await page.locator('#booking-browser-stages-menu:popover-open').waitFor();
    assert.match(await page.locator('#booking-browser-stages-menu').textContent(), /Request Qualified/);
    await page.keyboard.press('Escape');
    const filterHeight = await page.locator('.booking-browser-filters').evaluate(el => el.getBoundingClientRect().height);
    assert.ok(filterHeight < 270, 'Open filters remain compact: ' + filterHeight);
    await page.locator('.queue-secondary-filters summary').click();
    await page.locator('#booking-browser-mfsp').fill('TEST2026');
    assert.equal(await page.locator('[data-queue-clear-search]').isVisible(), true);
    await page.locator('#booking-browser-mfsp').press('Enter');
    assert.deepEqual(await page.evaluate(() => filterCalls.at(-1)), {refresh:true, query:'TEST2026'});
    await page.locator('[data-queue-clear-search]').click();
    assert.equal(await page.locator('#booking-browser-mfsp').inputValue(), '');
    assert.equal(await page.locator('[data-queue-clear-search]').isVisible(), false);
    await page.locator('[data-queue-reset-filters]').click();
    assert.equal(await page.locator('.queue-filter-chip').count(), 0);
    assert.equal(await page.locator('[data-queue-filters-label]').textContent(), 'Filters');
    assert.equal(await page.locator('[data-queue-reset-filters]').isVisible(), false);
    await page.evaluate(() => { queueState.bookingBrowserOwnerId = 'owner'; queueState.bookingBrowserPendingOwnerId = 'owner'; drawQueue(); });
    await page.locator('.queue-booking-card').first().focus(); await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => chosen), await page.locator('.queue-booking-card').first().getAttribute('data-browser-booking-id'));
    assert.doesNotMatch(await page.locator('#booking-queue-compact').textContent(), /0 open/);
    await page.evaluate(() => { const el = document.querySelector('.booking-browser-results-scroll'); el.scrollTop = 300; queueState.bookings.push({ ...queueState.bookings[0], id:'21' }); drawQueue(); });
    assert.equal(await page.locator('.booking-browser-results-scroll').evaluate(el => el.scrollTop), 300);
    for (const width of [320, 340, 360]) {
      await page.evaluate(width => document.querySelector('#booking-hub-shell').style.setProperty('--queue-sidebar-width', width + 'px'), width);
      await page.waitForFunction(width => Math.round(document.querySelector('#booking-browser-panel').getBoundingClientRect().width) === width, width);
      await checkCompact();
    }
    await page.setViewportSize({ width: 1100, height: 900 });
    await checkCompact();
    assert.equal(Math.round((await page.locator('#booking-browser-panel').boundingBox()).width), 360);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(() => { queueState.bookingBrowserWide = true; drawQueue(); });
    assert.equal(await page.locator('#booking-queue-table').isVisible(), true);
    for (const width of [1440, 1830]) {
      await page.setViewportSize({width, height:900});
      const filterGeometry = await page.locator('.booking-browser-filters').evaluate(el => {
        const box = selector => el.querySelector(selector).getBoundingClientRect();
        const search = box('.queue-primary-search'), fields = box('.queue-filter-fields'), apply = box('#booking-browser-load'), owner = box('#booking-browser-owner-trigger');
        return {height:el.getBoundingClientRect().height, fullRow:Math.abs(search.left-fields.left)<1, below:fields.top>=search.bottom, aligned:Math.abs(apply.top-owner.top)<2, buttonWidth:apply.width};
      });
      assert.ok(filterGeometry.fullRow && filterGeometry.below && filterGeometry.aligned && filterGeometry.buttonWidth<200 && filterGeometry.height<160, JSON.stringify(filterGeometry));
    }
    await page.setViewportSize({width:1440, height:900});
    await page.locator('.queue-secondary-filters summary').click();
    await page.locator('#queue-filter-fields').waitFor({state:'hidden'});
    await page.evaluate(() => drawQueue());
    assert.equal(await page.locator('#queue-filter-fields').isVisible(), false);
    await page.locator('.queue-secondary-filters summary').click();
    await page.locator('#queue-filter-fields').waitFor({state:'visible'});

    assert.equal(await page.locator('#booking-queue-compact').isVisible(), false);
    assert.equal(await page.locator('.queue-primary-search input').isVisible(), true);
    assert.equal(await page.locator('#booking-browser-owner-trigger').isVisible(), true);
    assert.equal(await page.locator('#booking-queue-table [data-queue-column=mfsp]').count(), 0);
    assert.equal(await page.locator('#booking-queue-table [data-queue-column=departure]').count(), 0);
    assert.match(await page.locator('#booking-queue-table [data-browser-booking-id="1"] [data-queue-column=booking]').textContent(), /IT Test.*TEST2026/);
    assert.match(await page.locator('#booking-queue-table [data-queue-column=arrival]').first().textContent(), /Sept.*Oct/);
    assert.equal(await page.locator('#booking-queue-table [data-queue-column=booking]').first().evaluate(el => getComputedStyle(el).position), 'sticky');
    assert.equal(await page.locator('#booking-queue-table [data-service-column-key]').evaluateAll(nodes => nodes.map(n => n.dataset.serviceColumnKey).join(',')), 'booking,tasks,arrival,stage,travelers,agency,sync');
    const tableType = await page.locator('.queue-booking-name').first().evaluate(el => ({size:getComputedStyle(el).fontSize, family:getComputedStyle(el).fontFamily}));
    assert.equal(tableType.size, '14px'); assert.match(tableType.family, /Segoe UI/);
    assert.match(await page.locator('#booking-queue-table [data-browser-booking-id="1"] .queue-sync-notice').textContent(), /Sync pending/);
    assert.equal(await page.locator('#queue-text-size-controls').isVisible(), true);
    await page.locator('[data-queue-text=increase]').click();
    assert.equal(await page.locator('.queue-booking-name').first().evaluate(el => getComputedStyle(el).fontSize), '15px');
    await page.evaluate(() => {queueState.bookingBrowserWide=false; drawQueue();});
    assert.equal(await page.locator('.queue-card-title strong').first().evaluate(el => getComputedStyle(el).fontSize), '15px');
    await page.locator('[data-queue-text=reset]').click();
    assert.equal(await page.locator('.queue-card-title strong').first().evaluate(el => getComputedStyle(el).fontSize), '14px');
    await page.evaluate(() => {queueState.bookingBrowserWide=true; drawQueue();});
    await page.locator('[data-queue-columns]').click();
    await page.locator('#queue-columns-dialog').waitFor();
    assert.equal(await page.locator('#queue-columns-dialog [data-size]').count(), 3);
    await page.locator('#queue-columns-dialog [data-size="1"]').click();
    assert.equal(await page.locator('#queue-columns-dialog output').textContent(), '14 px');
    await page.locator('[data-queue-close]').click();
    await page.evaluate(() => { queueState.bookingBrowserWide = false; drawQueue(); });
    await checkCompact();
    for (const wide of [false, true]) {
      await page.evaluate(wide => { window.savedRows = queueState.bookings; queueState.bookingBrowserWide = wide; queueState.bookings = savedRows.slice(0, 2); queueState.bookingBrowserHasMore = true; drawQueue(); }, wide);
      assert.equal(await page.locator('[data-queue-more]').count(), 0, 'No more button with fewer than twenty rows');
      if (!wide) {
        const rightGap = await page.locator('#booking-browser-panel').evaluate(panel => panel.getBoundingClientRect().right - panel.querySelector('.queue-booking-card').getBoundingClientRect().right);
        assert.ok(rightGap <= 18, 'Cards use the available width with a small right margin: ' + rightGap);
      }

      await page.evaluate(() => { queueState.bookings = savedRows.slice(0, 20); queueState.bookingBrowserHasMore = false; drawQueue(); });
      assert.equal(await page.locator('[data-queue-more]').count(), 0, 'No more button when CRM has no further results');
      await page.evaluate(() => { queueState.bookingBrowserHasMore = true; drawQueue(); });
      assert.equal(await page.locator('[data-queue-more]').count(), 1);
      await page.evaluate(() => { queueState.bookings = savedRows; });
    }
    await page.evaluate(() => { queueState.bookingBrowserWide = false; queueState.bookingBrowserCollapsed = true; drawQueue(); });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    for (const width of [1440, 1100]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForFunction(() => {
        const hub = document.querySelector('#booking-hub-shell').getBoundingClientRect();
        const main = document.querySelector('#booking-main-shell').getBoundingClientRect();
        return Math.abs(main.right - hub.right) < 1 && main.width > hub.width - 80;
      });
      const margin = await page.locator('#booking-main-shell').evaluate(el => innerWidth - el.getBoundingClientRect().right);
      assert.ok(margin >= 8 && margin <= 24, 'A small outer margin remains: ' + margin);
      assert.equal(await page.locator('#booking-browser-rail-toggle').isVisible(), true);
    }
    assert.deepEqual(errors, []);
    console.log('PASS: compact/wide queue, 320–360px without horizontal overflow, keyboard selection, scroll preservation, grouped columns and text options; mocked CRM, no screenshots.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });

