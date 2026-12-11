const fs = require('node:fs');
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const read = file => fs.readFileSync('app/' + file, 'utf8');
const script = file => read('js/' + file).replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, '');
(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'msedge' });
  try {
    for (const width of [1280, 520, 320]) {
      const page = await browser.newPage({ viewport: { width, height: 800 } });
      await page.setContent('<main><button>Workspace action</button></main>');
      for (const file of ['widget.css', 'booking-shell.css', 'interface-system.css']) await page.addStyleTag({ content: read('styles/' + file) });
      await page.addScriptTag({ content: script('app-feedback.js') });
      await page.evaluate(() => {
        configureEditingRecovery(() => 'booking-123');
        dispatchEvent(new CustomEvent('record-edit-lock-blocked', { detail: {
          module: 'Deals', id: '123', holder: 'Teo Márquez', checkAvailability: () => new Promise(resolve => { window.finishCheck = resolve; })
        } }));
        showFeedback('This record is already open for editing in another session.', 'error');
      });
      const metrics = await page.locator('#app-feedback-dialog').evaluate(dialog => {
        const check = dialog.querySelector('[data-editing-check]'), close = dialog.querySelector('[data-feedback-close]');
        const box = dialog.getBoundingClientRect(), checkBox = check.getBoundingClientRect(), closeBox = close.getBoundingClientRect();
        return { x: box.x, right: box.right, scroll: dialog.scrollWidth, client: dialog.clientWidth,
          buttonPosition: getComputedStyle(check).position, buttonScroll: check.scrollWidth, buttonClient: check.clientWidth,
          checkTop: checkBox.top, closeBottom: closeBox.bottom };
      });
      assert.ok(metrics.x >= 0 && metrics.right <= width, JSON.stringify(metrics));
      assert.ok(metrics.scroll <= metrics.client + 1, JSON.stringify(metrics));
      assert.equal(metrics.buttonPosition, 'static');
      assert.ok(metrics.buttonScroll <= metrics.buttonClient + 1);
      assert.ok(metrics.checkTop >= metrics.closeBottom);
      await page.locator('[data-editing-check]').click();
      assert.equal(await page.locator('[data-editing-check]').isDisabled(), true);
      await page.evaluate(() => window.finishCheck({ available: false, holder: 'Teo Márquez' }));
      await page.waitForFunction(() => !document.querySelector('[data-editing-check]').disabled);
      await page.locator('[data-feedback-close]').click();
      assert.equal(await page.locator('#app-feedback-dialog').isVisible(), false);
      await page.close();
    }
    const page = await browser.newPage({ viewport: { width: 900, height: 850 } });
    await page.setContent('<main></main>');
    for (const file of ['widget.css', 'booking-shell.css', 'interface-system.css']) await page.addStyleTag({ content: read('styles/' + file) });
    await page.addScriptTag({ content: `
      const booking = { id: '123', Deal_Name: 'Test booking', Account_Name: { id: '1', name: 'Agency' }, Contact_Name: { id: '2', name: 'Contact' }, Arrival_Date: null, Departure_Date: '2027-05-06', Travellers_Number: 2 };
      window.continues = 0; window.saves = 0;
      const getLookupName = row => row.name;
      const initializeEzusDateRange = () => () => {};
      const crmGetRecord = async (module, id) => module === 'Deals' ? booking : module === 'Accounts' ? { id: '1' } : { id: '2', Account_Name: { id: '1' } };
      const crmUpdateRecord = async () => { window.saves++; return { code: 'SUCCESS' }; };
      ${script('booking-dates.js')}
      ${script('create-ezus-dialog.js')}
      openCreateEzusDialog({ bookingId: '123', isCurrent: () => true, onContinue: async data => { window.continues++; return saveEzusBookingDetails('123', data, () => {}); } });
    ` });
    await page.waitForFunction(() => !document.querySelector('[data-confirm-dates]').disabled);
    assert.equal(await page.locator('.create-ezus-dialog [type=submit]').isDisabled(), true);
    await page.locator('[data-confirm-dates]').click();
    assert.equal(await page.evaluate(() => window.continues), 0);
    assert.equal(await page.evaluate(() => window.saves), 0);
    assert.match(await page.locator('[data-error]').innerText(), /Enter the arrival date/);
    await page.locator('[name=Arrival_Date]').fill('2027-04-27');
    await page.locator('[data-confirm-dates]').click();
    await page.locator('.create-ezus-dialog [type=submit]').click();
    await page.waitForFunction(() => window.saves === 1 && !document.querySelector('.create-ezus-dialog fieldset').hidden);
    assert.equal(await page.locator('[name=Arrival_Date]').getAttribute('aria-invalid'), 'true');
    assert.equal(await page.locator('.create-ezus-dialog [type=submit]').isEnabled(), false);
    assert.equal(await page.locator('[data-error-title]').innerText(), 'CRM did not retain the dates');
    assert.doesNotMatch(await page.locator('[data-error]').innerText(), /YYYY-MM-DD|Pending operations/);
    await page.close();
    console.log('Passed: recovery buttons fit at 1280/520/320px; missing and unpersisted dates keep creation in the editable form. No screenshots or preview files generated.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
