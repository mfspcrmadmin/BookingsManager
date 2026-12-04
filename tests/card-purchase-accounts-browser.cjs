const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs = require('node:fs');
const assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'msedge' });
  try {
    const page = await browser.newPage({ viewport: { width: 420, height: 700 } });
    await page.setContent('<form><label><span>Card Payment Account</span><select id="card-purchase-payment-account" required></select><small id="card-purchase-account-status"></small></label><button>Save</button></form>');
    await page.addStyleTag({ content: fs.readFileSync('app/styles/service-status-dropdown.css', 'utf8') });
    await page.addScriptTag({ content: fs.readFileSync('app/js/service-status-dropdown.js', 'utf8').replace(/^export /gm, '') });
    await page.addScriptTag({ content: `const state = { currentUserId: 'laura' }; const elements = {cardPurchasePaymentAccount: document.querySelector('select'), cardPurchaseAccountStatus: document.querySelector('small')}; const normalizeComparableText = v => String(v || '').toLowerCase(); const escapeHtml = v => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');` });
    await page.addScriptTag({ content: fs.readFileSync('app/js/dialogs-controller.js', 'utf8').replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, '') });
    await page.evaluate(() => renderPaymentAccountSelect({ options: [
      {value: 'one', label: 'TARJETA *9770', cardHolderId: 'laura', cardHolderName: 'Laura Gutiérrez'},
      {value: 'two', label: 'TARJETA *9770', cardHolderId: 'paloma', cardHolderName: 'Paloma García-Mares'}
    ] }));
    const trigger = page.locator('#card-purchase-payment-account-trigger');
    await trigger.waitFor();
    assert.match(await trigger.innerText(), /TARJETA \*9770 · Laura Gutiérrez/);
    await trigger.click();
    const search = page.getByRole('combobox', { name: 'Search card or cardholder' });
    await search.fill('garcia');
    assert.equal(await page.getByRole('option').count(), 1);
    await page.getByRole('option', { name: 'TARJETA *9770 · Paloma García-Mares' }).click();
    assert.equal(await page.locator('select').inputValue(), 'two');
    await trigger.press('Enter');
    await search.fill('no such card');
    assert.equal(await page.getByRole('option').count(), 0);
    assert.equal(await page.getByRole('status').innerText(), 'No cards found');
    await search.press('Enter');
    assert.equal(await page.locator('select').inputValue(), 'two');
    await search.fill('9770');
    assert.equal(await page.getByRole('option').count(), 2);
    await search.press('ArrowDown');
    await search.press('Enter');
    assert.equal(await page.locator('select').inputValue(), 'two');
    await trigger.press('Enter');
    await page.getByRole('option', { name: 'Not set', exact: true }).click();
    assert.equal(await page.locator('select').inputValue(), '');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    assert.equal(await trigger.getAttribute('aria-expanded'), 'true');
    assert.equal(await search.evaluate(el => document.activeElement === el), true);
    await search.press('Escape');
    assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
    assert.equal(await page.locator('.card-account-menu').evaluate(el => el.closest('label')), null);
    assert.equal(await trigger.evaluate(el => document.activeElement === el), true);
    await trigger.click();
    await search.fill('laura');
    await search.press('Tab');
    assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
    assert.equal(await page.getByRole('button', { name: 'Save', exact: true }).evaluate(el => document.activeElement === el), true);
    // Other app dropdowns retain their existing keyboard behavior without a search field.
    await page.evaluate(() => {
      const select = document.createElement('select'); select.id = 'field-payment-status';
      select.innerHTML = '<option value="pending">Pending</option><option value="paid">Paid</option>';
      document.body.append(select); syncServiceStatusDropdown(select);
    });
    const status = page.locator('#field-payment-status-trigger');
    await status.click();
    await status.press('ArrowDown');
    await status.press('Enter');
    assert.equal(await page.locator('#field-payment-status').inputValue(), 'paid');
    console.log('Card account dropdown: labels, pointer, keyboard, required validation and focus passed.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
