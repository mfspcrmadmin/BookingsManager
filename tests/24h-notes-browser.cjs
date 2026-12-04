const { chromium } = require(process.env.PLAYWRIGHT_MODULE || '../../24hManager/node_modules/playwright');
const fs = require('node:fs');
const assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'msedge' });
  try {
    const page = await browser.newPage();
    await page.setContent('<!doctype html><body><button id="open">Open notes</button></body>');
    await page.addScriptTag({ content: `
      let uuid = 0; crypto.randomUUID = () => 'test-note-' + (++uuid);
      const MODULES = { bookings: 'Deals' };
      function escapeHtml(v) { return String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
      function simplifyErrorMessage(v) { return v; }
      let record = { id: '123', Modified_Time: 'v1', h_Notes: '' };
      let writes = 0;
      async function crmGetRecord() { return { ...record }; }
      async function crmUpdateRecord(module, payload, options) {
        if (options.trigger.length) throw Error('Unexpected workflows');
        writes++; record = { ...record, ...payload }; return { code: 'SUCCESS' };
      }
    ` });
    for (const file of ['communication-note-editor.js', 'booking-communication.js']) {
      await page.addScriptTag({ content: fs.readFileSync('app/js/' + file, 'utf8').replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, '') });
    }
    await page.evaluate(() => {
      const state = { selectedBooking: { id: '123' }, currentUserId: '42', currentUserName: 'Anna', bookings: [] };
      document.querySelector('#open').onclick = () => openBookingCommunicationEditor(state, 'h_Notes', () => {});
    });
    await page.locator('#open').click();
    await page.getByRole('textbox', { name: 'New note', exact: true }).fill('Shared 24h note');
    await page.getByRole('button', { name: 'Add note', exact: true }).click();
    await page.getByRole('button', { name: 'Pin note to top', exact: true }).click();
    await page.getByRole('button', { name: 'Unpin note', exact: true }).waitFor();
    assert.equal(await page.evaluate(() => JSON.parse(record.h_Notes).notes[0].pinned), true);
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.getByRole('textbox', { name: 'Edit note', exact: true }).fill('Updated note');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    assert.equal(await page.evaluate(() => JSON.parse(record.h_Notes).notes.length), 1);
    await page.getByRole('button', { name: 'Confirm delete', exact: true }).click();
    await page.getByText('No notes yet.', { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => writes), 4);
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await page.locator('dialog').waitFor({ state: 'detached' });
    assert.equal(await page.locator('#open').evaluate(node => node === document.activeElement), true);
    console.log('24h notes browser: add, pin, edit, confirm delete, focus passed. No artifacts generated.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
