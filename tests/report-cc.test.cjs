const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs = require('node:fs');

test('CC chips commit pasted recipients, deduplicate, remove and block invalid submissions', async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage();
    await page.route('http://cc.test/**', route => route.fulfill({ contentType: 'text/html', body: '<form><div class="change-request-form-grid"></div><button type="submit">Submit</button></form>' }));
    await page.goto('http://cc.test/');
    await page.addScriptTag({ content: fs.readFileSync('app/js/report-cc.js', 'utf8').replace(/^export /gm, '') + '\nmountReportCc(document.body); document.querySelector("form").addEventListener("submit", e => { e.preventDefault(); window.sent = document.querySelector("[name=additional_cc]").value; });' });
    const input = page.locator('input[type=text]');
    await input.fill('Alice@example.com; bob@example.com, ALICE@example.com');
    await input.press('Enter');
    assert.equal(await page.locator('.report-cc-tag').count(), 2);
    await page.getByRole('button', { name: 'Remove alice@example.com' }).click();
    assert.equal(await page.locator('.report-cc-tag').count(), 1);
    await input.fill('bad-address');
    await input.press('Enter');
    assert.equal(await input.evaluate(el => el.checkValidity()), false);
    assert.equal(await page.evaluate(() => window.sent), undefined);
    await input.fill('carol@example.com');
    await page.getByRole('button', { name: 'Submit', exact: true }).click();
    assert.equal(await page.evaluate(() => window.sent), 'bob@example.com,carol@example.com');
    assert.equal(await page.locator('.report-cc-tag').count(), 2);
  } finally { await browser.close(); }
});
