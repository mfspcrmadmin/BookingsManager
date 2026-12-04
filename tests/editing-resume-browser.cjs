const fs = require('node:fs');
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'msedge' });
  try {
    const page = await browser.newPage();
    await page.setContent('<dialog class="communication-editor" data-edit-resource="Deals:1"><textarea aria-label="Notes">My unsaved text</textarea></dialog>');
    await page.addStyleTag({ content: fs.readFileSync('app/styles/widget.css', 'utf8') });
    await page.addScriptTag({ content: fs.readFileSync('app/js/app-feedback.js', 'utf8').replace(/^export /gm, '') });
    await page.evaluate(() => {
      document.querySelector('.communication-editor').showModal(); window.reconnections = 0;
      dispatchEvent(new CustomEvent('record-edit-lock-lost', { detail: { module: 'Deals', id: '1',
        checkAvailability: async () => ({ available: true }), resumeEditing: async () => { reconnections++; return { available: true, resumed: true }; } } }));
      showFeedback('This editor lost its editing lock.', 'error');
    });
    await page.getByRole('button', { name: 'Reconnect editing', exact: true }).click();
    assert.equal(await page.evaluate(() => reconnections), 1);
    assert.match(await page.locator('[data-editing-status]').textContent(), /continue in the same editor/);
    assert.equal(await page.getByRole('textbox', { name: 'Notes', exact: true }).inputValue(), 'My unsaved text');
    await page.locator('[data-feedback-close]').click();
    assert.equal(await page.locator('.communication-editor').evaluate(node => node.open), true);
    assert.equal(await page.getByRole('textbox', { name: 'Notes', exact: true }).inputValue(), 'My unsaved text');
    console.log('PASS: Reconnect editing restores the same open editor and retains unsaved text without a copy/reopen workflow.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
