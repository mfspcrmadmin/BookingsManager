const fs = require('node:fs');
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'msedge' });
  try {
    for (const width of [1000, 320]) {
      const page = await browser.newPage({ viewport: { width, height: 850 }, reducedMotion: 'reduce' });
      await page.setContent('<main></main>');
      for (const file of ['widget.css', 'booking-shell.css', 'interface-system.css']) await page.addStyleTag({ content: fs.readFileSync('app/styles/' + file, 'utf8') });
      await page.addScriptTag({ content: `
        const MODULES = { prepayments: 'Prepayments', prepaymentRequests: 'Prepayment_Requests', prepaymentRequestServices: 'Prepayment_Request_Services', prepaymentInvoiceAllocations: 'Prepayment_Invoice_Allocations', bookingServices: 'Booking_Services' };
        const payment = { id: '10', Name: 'Test prepayment', Amount: 7825.85, Currency: 'EUR', Due_Date: '2026-12-22', Prepayment_Request: { id: '20' } };
        const request = { id: '20', Booking: { id: '30' }, Name: 'Test request' };
        const state = { selectedBookingId: '30' };
        window.deletes = 0;
        const recordEditLocks = { beginMany: async () => {}, check: async () => {}, releaseMany: async () => {}, write: async (_, __, run) => run() };
        const getBookingPrepayment = async () => ({ payment, request });
        const crmGetFields = async module => {
          if (module === 'Prepayments') { await new Promise(resolve => { window.finishCheck = resolve; }); return [{ api_name: 'Vendor_Payment' }]; }
          return [{ api_name: 'Payment_Status', pick_list_values: [{ actual_value: 'To be paid' }] }];
        };
        const crmGetRecord = async (module, id) => module === 'Prepayments' ? payment : { id, Prepayment_Request: { id: '20' } };
        window.ZOHO = { CRM: { API: {
          coql: async ({select_query}) => ({ data: select_query.includes('Prepayment_Invoice_Allocations') ? [] : select_query.includes('Prepayment_Request_Services') ? [{ id: '50' }, { id: '51' }] : [{ id: '10' }] }),
          deleteRecord: async () => { window.deletes++; throw new Error('No deletion expected'); }
        } } };
        const escapeHtml = text => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
        ${fs.readFileSync('app/js/prepayment-management.js', 'utf8').replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, '')}
        openPrepaymentManagement({}, state, '10', true);
      ` });
      await page.locator('[type=submit]').click();
      await page.waitForFunction(() => typeof window.finishCheck === 'function');
      assert.equal(await page.locator('.prepayment-operation-spinner').isVisible(), true);
      assert.match(await page.locator('[data-feedback]').innerText(), /Checking relationships/);
      assert.equal(await page.locator('dialog').getAttribute('aria-busy'), 'true');
      assert.equal(await page.locator('[data-dismiss]').isDisabled(), true);
      const metrics = await page.locator('[data-feedback]').evaluate(node => {
        const dialog = node.closest('dialog'), spinner = node.querySelector('.prepayment-operation-spinner');
        return { scroll: dialog.scrollWidth, client: dialog.clientWidth, animation: getComputedStyle(spinner).animationName };
      });
      assert.ok(metrics.scroll <= metrics.client + 1, JSON.stringify(metrics));
      assert.equal(metrics.animation, 'none');
      await page.evaluate(() => window.finishCheck());
      await page.waitForFunction(() => document.querySelector('[data-feedback]').dataset.kind === 'error');
      assert.match(await page.locator('[data-feedback]').innerText(), /service relationship field is unavailable/);
      assert.equal(await page.locator('.prepayment-operation-spinner').count(), 0);
      assert.equal(await page.locator('[type=submit]').isEnabled(), true);
      assert.equal(await page.evaluate(() => window.deletes), 0);
      await page.locator('[data-cancel]').click();
      await page.close();
    }
    console.log('Passed: prepayment relationship spinner, blocked controls, accessible error, reduced motion and no deletion at desktop/mobile sizes. No screenshots generated.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
