const fs = require('node:fs');
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
function extract(file, name) {
  const source = fs.readFileSync('app/js/' + file, 'utf8').replace(/\r\n/g, '\n');
  const start = source.search(new RegExp('^(?:export )?(?:async )?function ' + name + '\\(', 'm'));
  return source.slice(start, source.indexOf('\n}', start) + 2).replace(/^export /, '');
}
(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'msedge' });
  try {
    const page = await browser.newPage({ viewport: { width: 1300, height: 900 } });
    const html = fs.readFileSync('app/widget.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '').replace(/<link\b[^>]*>/g, '');
    await page.setContent(html, { waitUntil: 'domcontentloaded' });
    for (const name of ['widget.css', 'booking-shell.css', 'service-status-dropdown.css']) await page.addStyleTag({ content: fs.readFileSync('app/styles/' + name, 'utf8') });
    await page.addScriptTag({ content: fs.readFileSync('app/js/dom.js', 'utf8').replace(/^export /gm, '') });
    await page.addScriptTag({ content: fs.readFileSync('app/js/service-status-dropdown.js', 'utf8').replace(/^export /gm, '') });
    await page.addScriptTag({ content: `
      const service = { id: '1', Booking: { id: 'booking' }, Status_EZUS: 'Old', Service_Notes: '', Modified_Time: 'v1' };
      const state = { selectedBookingId: 'booking', selectedBooking: {id:'booking'}, selectedService: service, selectedServiceIds: {}, services:[service] };
      const MODULES = { bookingServices: 'Booking_Services' };
      const errors = [], writes = [];
      const setError = (_, message) => errors.push(message), setNotice = () => {}, clearFeedback = () => {};
      const renderServicesWorkspace = () => {}, renderServicePaymentStatus = () => {}, playServiceStatusSavedFeedback = () => {};
      const applyStatusSelectAppearance = select => syncServiceStatusDropdown(select);
      let finish;
      const crmUpdateRecord = async (module, payload, options) => { writes.push(options); return new Promise(resolve => { finish = resolve; }); };
      ${['setButtonsDisabled', 'showLoading', 'clearLoading'].map(name => extract('render.js', name)).join('\n')}
      ${extract('services-controller.js', 'onSaveService')}
      elements.manageServicesPanel.hidden = false; elements.servicePanel.hidden = false;
      elements.bookingMainShell.classList.remove('is-empty-workspace');
      document.getElementById('services-workspace').classList.add('details-open'); elements.serviceEmpty.hidden = true;
      elements.fieldStatusEzus.innerHTML = '<option>Old</option><option>Confirmed</option>';
      elements.fieldStatusEzus.value = 'Confirmed'; syncServiceStatusDropdown(elements.fieldStatusEzus);
      elements.serviceForm.addEventListener('submit', onSaveService);
      window.runSave = () => onSaveService({ preventDefault() {} });
      window.failSave = () => { const error = new Error('Save unconfirmed. Use Check save.'); error.resultUncertain = true; finish(Promise.reject(error)); };
      window.confirmSave = () => finish({ code: 'SUCCESS', status: 'success' });
    ` });
    await page.evaluate(() => { void runSave(); });
    assert.equal(await page.locator('#field-status-ezus-trigger').isDisabled(), true);
    await page.evaluate(() => failSave());
    await page.waitForFunction(() => !state.serviceStatusSaving);
    assert.equal(await page.locator('#save-service').isVisible(), true);
    assert.equal(await page.locator('#save-service').textContent(), 'Check save');
    assert.equal(await page.locator('#save-service').isEnabled(), true);
    assert.equal(await page.locator('#field-status-ezus-trigger').isDisabled(), true);
    await page.locator('#save-service').click();
    assert.equal(await page.evaluate(() => writes[1].reconcileOnly), true);
    await page.evaluate(() => confirmSave());
    await page.waitForFunction(() => !state.serviceStatusSaving);
    assert.equal(await page.locator('#save-service').isVisible(), false);
    assert.equal(await page.locator('#field-status-ezus-trigger').isEnabled(), true);
    console.log('PASS: stalled-save recovery keeps status locked, exposes an enabled Check save button and restores the controls after confirmation.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
