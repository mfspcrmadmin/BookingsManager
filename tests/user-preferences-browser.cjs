const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
(async () => {
 const browser = await chromium.launch({channel:'msedge',headless:true});
 try {
  const page = await browser.newPage({viewport:{width:1440,height:900}});
  await page.route('**/*', route => {
   const url = new URL(route.request().url());
   if(url.hostname!=='preferences.test') return route.abort();
   const file=path.resolve('app','.'+url.pathname);
   if(!file.startsWith(path.resolve('app')+path.sep)||!fs.existsSync(file)) return route.abort();
   let body=fs.readFileSync(file);
   if(file.endsWith('widget.html')) body=Buffer.from(body.toString().replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,''));
   return route.fulfill({contentType:file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html',body});
  });
  async function load(user) {
   await page.goto('http://preferences.test/widget.html');
   await page.evaluate(async user=>{
    const {configureUserPreferences}=await import('./js/user-preferences.js');
    window.configurePrefs=user=>configureUserPreferences(document.querySelector('#booking-browser-panel'),{currentUserId:user});
    configurePrefs(user);
   },user);
  }
  await load('alice');
  await page.locator('#queue-user-preferences summary').click();
  await page.locator('[data-background="mint"]').click();
  assert.equal(await page.locator('body').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(234, 243, 237)');
  assert.equal(await page.locator('[data-background="mint"]').getAttribute('aria-pressed'),'true');
  await load('alice');
  assert.equal(await page.locator('body').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(234, 243, 237)');
  await page.evaluate(()=>configurePrefs('bob'));
  assert.equal(await page.locator('body').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(245, 247, 246)');
  await page.locator('#queue-user-preferences summary').click();
  await page.locator('[data-background="blue"]').click();
  await page.evaluate(()=>configurePrefs('alice'));
  assert.equal(await page.locator('[data-background="mint"]').getAttribute('aria-pressed'),'true');
  await page.locator('[data-background-reset]').click();
  assert.equal(await page.evaluate(()=>localStorage.getItem('bookingsManager.appearance.id:alice')),null);
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('bookingsManager.appearance.id:bob')).background),'blue');
  await page.locator('[data-background-custom]').fill('#c4d6e8');
  assert.equal(await page.locator('body').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(196, 214, 232)');
  await load('alice');
  await page.locator('#queue-user-preferences summary').click();
  assert.equal(await page.locator('[data-background-custom]').inputValue(),'#c4d6e8');
  assert.equal(await page.locator('body').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(196, 214, 232)');
  await page.locator('[data-background-reset]').click();
  for(const width of [1440,375]) {
   await page.setViewportSize({width,height:900});
   const r=await page.locator('#queue-user-preferences').evaluate(el=>({right:el.getBoundingClientRect().right,bottom:el.getBoundingClientRect().bottom,viewport:innerWidth,overflow:el.scrollWidth>el.clientWidth}));
   assert.ok(r.right<=r.viewport&&!r.overflow,JSON.stringify(r));
   assert.ok(r.bottom<=900,JSON.stringify(r));
  }
  await page.evaluate(()=>document.querySelector('#booking-browser-panel').classList.add('is-collapsed'));
  assert.equal(await page.locator('#queue-user-preferences').isVisible(),false);
  console.log('Passed: immediate background, reload persistence, separate users, reset, compact footer and collapsed queue.');
 } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
