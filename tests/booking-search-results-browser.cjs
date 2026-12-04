const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs = require('node:fs');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'msedge' });
  try {
    const page = await browser.newPage();
    const html = fs.readFileSync('app/widget.html', 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, '').replace(/<link\b[^>]*>/g, '');
    await page.setContent(html, { waitUntil: 'domcontentloaded' });
    for (const file of ['widget.css', 'booking-shell.css', 'interface-system.css']) {
      await page.addStyleTag({ content: fs.readFileSync('app/styles/' + file, 'utf8') });
    }
    const source = fs.readFileSync('app/js/render.js', 'utf8').replace(/\r\n/g, '\n');
    const start = source.indexOf('export function renderSearchResults(');
    const render = source.slice(start, source.indexOf('\n}', start) + 2).replace('export ', '');
    await page.addScriptTag({ content: `const escapeHtml = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
      const getLookupName = value => value?.name || ''; const getBookingStageValue = value => value.Stage;
      const formatDate = value => value; ${render}` });
    await page.evaluate(() => {
      document.getElementById('booking-main-shell').classList.remove('is-empty-workspace');
      document.getElementById('manage-booking-panel').hidden = false;
      window.elements = { searchResultsCard: document.getElementById('search-results-card'), searchResultsCount: document.getElementById('search-results-count'), searchResultsBody: document.getElementById('search-results-body') };
      window.showMatches = () => renderSearchResults({ elements, records: Array.from({ length: 20 }, (_, i) => ({ id: 'match-' + i, MFSP_Reference: 'REF-' + i, Deal_Name: 'Matching booking ' + i, Stage: 'Quotation', Arrival_Date: '2026-12-01' })), onBookingSelected: match => { window.chosen = match.id; } });
    });
    for (const width of [1400, 900, 600]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => showMatches());
      const positions = await page.evaluate(() => {
        const box = selector => { const r = document.querySelector(selector).getBoundingClientRect(); return { top: r.top, bottom: r.bottom, height: r.height }; };
        return { active: box('.booking-active-booking-area'), results: box('#search-results-card'), tabs: box('.booking-workspace-section'), panel: box('#manage-booking-panel'), display: getComputedStyle(elements.searchResultsCard).display };
      });
      assert.notEqual(positions.display, 'none');
      assert.ok(positions.results.height > 100, JSON.stringify({ width, positions }));
      assert.ok(positions.results.top >= positions.active.bottom - 1, JSON.stringify({ width, positions }));
      assert.ok(positions.tabs.top >= positions.results.bottom - 1, JSON.stringify({ width, positions }));
      assert.ok(positions.panel.top >= positions.tabs.bottom - 1, JSON.stringify({ width, positions }));
      await page.locator('[data-booking-id="match-0"] td').first().click({ timeout: 5000 });
      assert.equal(await page.evaluate(() => window.chosen), 'match-0');
      await page.evaluate(() => { elements.searchResultsCard.hidden = true; });
      assert.equal(await page.locator('#search-results-card').isVisible(), false);
    }
    console.log('PASS: search results remain visible, ordered and selectable with an open booking at 1400, 900 and 600px.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
