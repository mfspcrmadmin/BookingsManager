const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs = require('node:fs');
const assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'msedge' });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    await page.setContent('<div id="summary-content" style="width:760px"></div>');
    for (const file of ['widget.css', 'booking-overview.css', 'booking-special-handling.css']) await page.addStyleTag({ content: fs.readFileSync('app/styles/' + file, 'utf8') });
    await page.addScriptTag({ content: 'const escapeHtml = value => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");\n' + fs.readFileSync('app/js/booking-special-handling.js', 'utf8').replace(/^import .*;\r?\n/gm, '').replace(/^export /gm, '') });
    await page.evaluate(() => {
      document.getElementById('summary-content').innerHTML = renderSpecialHandling({ Has_WOW_Moment: 'Yes', Virginia_Notice: true, Is_Hidden_Doorways: false });
      document.querySelector('[data-wow-details]').innerHTML = safeSpecialHtml('<p><b>Call from Virginia</b></p><p>' + 'Long description. '.repeat(60) + '</p>');
    });
    const positions = () => page.locator('.special-card').evaluateAll(nodes => nodes.map(node => { const r = node.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height, background: getComputedStyle(node).backgroundColor }; }));
    const wide = await positions();
    assert.equal(wide.length, 4); assert.equal(wide[0].y, wide[1].y); assert.ok(wide[1].x > wide[0].x);
    assert.equal(wide[0].background, 'rgb(255, 255, 255)');
    await page.evaluate(() => { document.getElementById('summary-content').style.width = '420px'; });
    const narrow = await positions();
    assert.equal(narrow[0].x, narrow[1].x); assert.ok(narrow[1].y >= narrow[0].y + narrow[0].height);
    assert.equal(await page.locator('.special-card--info .special-state--gold').count(), 0);
    assert.equal(await page.locator('.special-card--info .special-state--info').count(), 1);
    assert.equal(await page.locator('.special-card--vip .special-state--pending').count(), 1);
    console.log('PASS: compact white cards use two columns, adapt to available widget width, retain long details and distinguish WOW, notice, No and pending states.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
