// No screenshots, saved PDFs or Zoho calls. Validate rendering and PDF bytes in memory.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || '../../24hManager/node_modules/playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spawnSync } = require('node:child_process');
const root = path.resolve('app');
const server = http.createServer((req, res) => {
  if (req.url === '/') { res.setHeader('content-type', 'text/html'); return res.end('<!doctype html><link rel="stylesheet" href="/styles/widget.css"><link rel="stylesheet" href="/styles/trip-breakdown.css"><button id="open">Trip breakdown</button><script type="module">import {openTripBreakdown} from "/js/trip-breakdown.js"; window.state={selectedBookingId:"B",bookingWorkspaceRequestId:1,selectedBooking:{id:"B"}}; window.fixture={booking:{id:"B",Currency:"EUR",Deal_Name:"Felipe & Eliza — Málaga journey",MFSP_Reference:"MFSP-TEST",Sales_Price_inc_Taxes:120,Arrival_Date:"2027-07-31",Departure_Date:"2027-08-05",Travellers_Number:24},services:[{id:"1",Booking:{id:"B"},Status_EZUS:"Confirmed",Total_Sales_Price:100,Product_Description:"Private guided visit",Service_Date:"2027-08-01"},{id:"2",Booking:{id:"B"},Status_EZUS:"Cancelled with Charges",Total_Sales_Price:20,Product_Description:"Cancelled airport transfer"},{id:"3",Booking:{id:"B"},Status_EZUS:"Cancelled",Total_Sales_Price:999,Product_Description:"DO NOT EXPORT"},{id:"4",Booking:{id:"B"},Status_EZUS:"Optional",Total_Sales_Price:null,Product_Description:"Optional experience"}],steps:[],fail:false}; document.getElementById("open").onclick=()=>openTripBreakdown({state,trigger:document.getElementById("open")}); window.ready=true;</script>'); }
  if (req.url === '/js/api.js') { res.setHeader('content-type', 'text/javascript'); return res.end('export async function crmGetRecord(){if(window.fixture.fail)throw new Error("CRM unavailable");return structuredClone(window.fixture.booking)}'); }
  if (req.url === '/js/data.js') { res.setHeader('content-type', 'text/javascript'); return res.end('export async function loadBookingServicesForBooking(){if(window.fixture.fail)throw new Error("CRM unavailable");return structuredClone(window.fixture.services)} export async function loadBookingStepsForBooking(){return structuredClone(window.fixture.steps)}'); }
  const file = path.resolve(root, '.' + decodeURIComponent(req.url.split('?')[0]));
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) { res.statusCode = 404; return res.end(); }
  res.setHeader('content-type', file.endsWith('.js') ? 'text/javascript' : file.endsWith('.css') ? 'text/css' : 'application/octet-stream');
  fs.createReadStream(file).pipe(res);
});
(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, acceptDownloads: true });
    const errors = [], writes = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('request', r => { if (!['GET', 'HEAD'].includes(r.method())) writes.push(r.url()); });
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.ready);
    await page.locator('#open').click();
    const dialog = page.getByRole('dialog'), download = page.getByRole('button', { name: 'Download PDF', exact: true });
    await page.getByText('Private guided visit', { exact: true }).waitFor();
    assert.equal(await dialog.getByText('DO NOT EXPORT').count(), 0);
    assert.equal(await dialog.locator('tbody tr').count(), 3);
    assert.equal((await dialog.locator('.breakdown-total').innerText()).replace(/\u00a0/g, ' '), 'Total trip price\nEUR 120.00');
    assert.equal(await download.isDisabled(), true);
    await dialog.locator('[data-confirm-charge]').check();
    assert.equal(await download.isEnabled(), true);
    // Download-time reread must refresh the review rather than export stale prices.
    await page.evaluate(() => { fixture.services[0].Total_Sales_Price = 110; fixture.booking.Sales_Price_inc_Taxes = 130; });
    await download.click();
    await page.getByText('Booking details or prices changed. Review the refreshed breakdown before downloading.').waitFor();
    assert.equal(await dialog.locator('[data-confirm-charge]').isChecked(), false);
    assert.equal(await download.isDisabled(), true);
    await dialog.locator('[data-confirm-charge]').check();
    const downloaded = page.waitForEvent('download');
    await download.click();
    assert.equal((await downloaded).suggestedFilename(), 'Trip breakdown - MFSP-TEST.pdf');
    await page.getByText('PDF downloaded. No document was saved to CRM or WorkDrive.').waitFor();
    // Native dialog traps focus, supports Escape and restores the original trigger.
    await page.keyboard.press('Escape');
    assert.equal(await dialog.count(), 0);
    assert.equal(await page.locator('#open').evaluate(el => el === document.activeElement), true);
    for (const width of [390, 280]) {
      await page.setViewportSize({ width, height: 700 }); await page.locator('#open').click();
      await page.getByText('Private guided visit', { exact: true }).waitFor();
      const bounds = await dialog.boundingBox(); assert.ok(bounds.width <= width && bounds.x >= 0);
      assert.equal(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true);
      const focused = await page.evaluate(() => document.activeElement.closest('dialog') !== null); assert.equal(focused, true);
      await page.keyboard.press('Escape');
    }
    await page.evaluate(() => { fixture.fail = true; }); await page.locator('#open').click();
    await page.getByText('CRM unavailable', { exact: true }).waitFor();
    assert.equal(await download.isDisabled(), true);
    assert.equal(await dialog.locator('[aria-busy="true"]').count(), 0);
    await page.evaluate(() => { fixture.fail = false; }); await page.getByRole('button', { name: 'Refresh prices' }).click();
    await page.getByText('Private guided visit', { exact: true }).waitFor();
    await page.evaluate(() => { state.selectedBookingId = 'C'; });
    await dialog.waitFor({ state: 'detached' });
    // Exercise long descriptions and many pages without saving any preview file.
    const pdf = await page.evaluate(async () => {
      const { buildTripBreakdown } = await import('/js/trip-breakdown-model.js');
      const { createTripBreakdownPdf } = await import('/js/trip-breakdown-pdf.js');
      const services = Array.from({ length: 95 }, (_, i) => ({ id: 'S' + i, Booking: { id: 'B' }, Currency: 'EUR', Total_Sales_Price: 100, Status_EZUS: 'Confirmed', Product_Description: i === 1 ? 'Extremely long experience '.repeat(240) : 'Experience ' + i + ': Málaga & Alhambra', Service_Date: '2027-08-01', Quantity: 2, Distribution: 'Deluxe suite, breakfast included' }));
      const model = buildTripBreakdown({ ...fixture.booking, Deal_Name: 'A thoughtfully crafted journey '.repeat(18), Sales_Price_inc_Taxes: 9500 }, services);
      const doc = await createTripBreakdownPdf(model);
      const bytes = doc.output('arraybuffer'); let binary = ''; const array = new Uint8Array(bytes);
      for (let i = 0; i < array.length; i += 8192) binary += String.fromCharCode(...array.subarray(i, i + 8192));
      return { data: btoa(binary), pages: doc.getNumberOfPages() };
    });
    assert.ok(pdf.pages > 5);
    const parsed = spawnSync('python', ['-c', 'import sys,pymupdf,json; d=pymupdf.open(stream=sys.stdin.buffer.read(),filetype="pdf"); text="".join(p.get_text() for p in d); bad=[(i,b[:4]) for i,p in enumerate(d) for b in p.get_text("blocks") if b[0]<10*72/25.4 or b[1]<0 or b[2]>200*72/25.4 or b[3]>294*72/25.4]; print(json.dumps({"pages":len(d),"bad":bad,"total":"9,500.00" in text,"last":"Experience 94" in text,"accents":"Málaga" in text}))'], { input: Buffer.from(pdf.data, 'base64'), maxBuffer: 1024 * 1024 });
    assert.equal(parsed.status, 0, parsed.stderr.toString());
    const report = JSON.parse(parsed.stdout.toString()); assert.deepEqual(report.bad, []); assert.ok(report.total && report.last && report.accents);
    assert.deepEqual(errors, []); assert.deepEqual(writes, []);
    console.log('Passed: preview, exclusions, cancellation review, fresh prices, download, mobile dialog, focus, errors, booking switch and ' + report.pages + '-page PDF text/bounds validation. No previews saved.');
  } finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
})().catch(error => { console.error(error); server.close(); process.exitCode = 1; });
