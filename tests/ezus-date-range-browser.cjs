// Run with PLAYWRIGHT_MODULE pointing to an installed Playwright package. Uses only mocked CRM data.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const root = require('node:path').resolve(__dirname, '../app') + '/';
(async () => {
 const browser = await chromium.launch({channel:'msedge',headless:true});
 try {
  for (const [locale, timezoneId] of [['es-ES', 'Europe/Madrid'], ['en-US', 'America/Los_Angeles'], ['en-GB', 'Europe/London']]) {
  const page = await browser.newPage({locale, timezoneId, viewport:{width:1100,height:1000}});
  const css = [...fs.readFileSync(root+'widget.html','utf8').matchAll(/href="\.\/styles\/([^\"]+\.css)"/g)].map(m=>fs.readFileSync(root+'styles/'+m[1],'utf8')).join('\n');
  await page.setContent('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+css+'</style></head><body></body></html>');
  await page.evaluate(()=>{
   window.getLookupName=value=>value?.name||'';
   window.crmGetRecord=async()=>({id:'123',Deal_Name:'Autumn in Spain',Account_Name:{id:'2',name:'Client'},Contact_Name:{id:'3',name:'Contact'},Arrival_Date:'2026-10-01',Departure_Date:'2026-10-10'});
  });
  for(const file of ['booking-dates.js','ezus-date-range.js','create-ezus-dialog.js']) await page.addScriptTag({content:fs.readFileSync(root+'js/'+file,'utf8').replace(/^import .*;\r?\n/gm,'').replace(/^export /gm,'')});
  await page.evaluate(()=>openCreateEzusDialog({bookingId:'123',isCurrent:()=>true,onContinue:async values=>{
   window.submittedDates = {arrival: values.Arrival_Date, departure: values.Departure_Date};
   return {booking: {Ezus_Project_ID: 'mock-project', MFSP_Reference: 'MFSP123'}};
  }}));
  await page.locator('[data-date-calendar="arrival"]').click();
  await page.locator('[data-day="2026-10-12"]').click();
  assert.equal(await page.locator('[name="Arrival_Date"]').inputValue(),'12/10/2026');
  assert.equal(await page.locator('[name="Departure_Date"]').inputValue(),'');
  await page.locator('[data-date-calendar="departure"]').click();
  assert.equal(await page.locator('[data-range-mode="departure"]').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('[data-day="2026-10-11"]').isDisabled(),true);
  assert.equal(await page.locator('[data-day="2026-11-20"]').isDisabled(),false);
  assert.equal(await page.locator('[data-day="2026-11-21"]').isDisabled(),true);
  await page.locator('[data-day="2026-10-20"]').hover();
  assert.equal(await page.locator('.is-between').count(),7);
  await page.locator('[data-day="2026-10-20"]').click();
  assert.equal(await page.locator('[name="Departure_Date"]').inputValue(),'20/10/2026');
  assert.equal(await page.locator('.is-between').count(),7);
  assert.match(await page.locator('[data-range-instruction]').innerText(),/9 days/);
  if (process.env.SCREENSHOT_DIR) await page.screenshot({path:process.env.SCREENSHOT_DIR+'/ezus-range-desktop.png'});
  await page.locator('[data-day="2026-10-20"]').press('ArrowRight');
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('[name="Departure_Date"]').inputValue(),'21/10/2026');
  await page.locator('[data-range-mode="arrival"]').click();
  await page.locator('[data-day="2026-10-30"]').click();
  await page.locator('[data-date-calendar="departure"]').click();
  await page.locator('[data-day="2026-11-05"]').click();
  assert.equal(await page.locator('[name="Departure_Date"]').inputValue(),'05/11/2026');
  await page.setViewportSize({width:375,height:850});
  await page.locator('.ezus-range-panel').scrollIntoViewIfNeeded();
  assert.ok(await page.locator('dialog').evaluate(el=>el.scrollWidth<=el.clientWidth));
  if (process.env.SCREENSHOT_DIR) await page.screenshot({path:process.env.SCREENSHOT_DIR+'/ezus-range-mobile.png'});
  await page.locator('[data-day="2026-11-05"]').press('Escape');
  assert.equal(await page.locator('.ezus-range-panel').isVisible(),false);
  assert.equal(await page.locator('dialog').count(),1);
  await page.locator('[data-confirm-dates]').click();
  await page.locator('button[type="submit"]').click();
  assert.deepEqual(await page.evaluate(()=>window.submittedDates), {arrival:'2026-10-30', departure:'2026-11-05'});
  await page.locator('[data-result-title]').filter({hasText:'Successfully created'}).waitFor();
  await page.locator('[data-dialog-dismiss]').click();
  await page.locator('dialog').waitFor({state:'detached'});
  // Missing CRM arrival must not leave a stale warning after entering it.
  await page.evaluate(() => {
   window.crmGetRecord = async () => ({id:'123', Deal_Name:'Trip', Account_Name:{id:'2',name:'Client'}, Contact_Name:{id:'3',name:'Contact'}, Arrival_Date:null, Departure_Date:'2027-06-04'});
   window.submittedDates = null;
   openCreateEzusDialog({bookingId:'123', isCurrent:()=>true, onContinue:async values=>{
    window.submittedDates = {arrival:values.Arrival_Date, departure:values.Departure_Date};
    return {booking:{MFSP_Reference:'MFSP123', Ezus_Project_ID:'mock-project'}};
   }});
  });
  await page.locator('[data-error]:visible').waitFor();
  assert.match(await page.locator('[data-error]').innerText(), /Enter the arrival date/);
  assert.equal(await page.locator('button[type="submit"]').isDisabled(), true);
  await page.locator('[name="Arrival_Date"]').fill('27052027');
  await page.locator('[data-date-calendar="arrival"]').click();
  await page.locator('[data-day="2027-05-27"]').click();
  await page.locator('[data-day="2027-06-04"]').click();
  assert.equal(await page.locator('button[type="submit"]').isDisabled(), true);
  assert.equal(await page.locator('[data-error]').isVisible(), false);
  assert.equal(await page.locator('[name="Arrival_Date"]').getAttribute('aria-invalid'), null);
  await page.locator('[data-confirm-dates]').click();
  await page.locator('button[type="submit"]').click();
  await page.locator('[data-result-title]').filter({hasText:'Successfully created'}).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.submittedDates), {arrival:'2027-05-27', departure:'2027-06-04'});
  await page.locator('[data-dialog-dismiss]').click();
  await page.locator('dialog').waitFor({state:'detached'});
  await page.evaluate(() => {
   const stored = {id:'123', Deal_Name:'My Own Request/ April 26', Account_Name:{id:'2',name:'Client'}, Contact_Name:{id:'3',name:'Contact'}, Arrival_Date:'2026-04-22', Departure_Date:'2027-04-12'};
   window.dateOperations = [];
   window.crmGetRecord = async (module, id) => {
    if (module === 'Accounts') return {id:'2'};
    if (module === 'Contacts') return {id:'3',Account_Name:{id:'2'}};
    window.dateOperations.push({kind:'read',arrival:stored.Arrival_Date,departure:stored.Departure_Date});
    return {...stored};
   };
   window.crmUpdateRecord = async (module, data) => {
    Object.assign(stored, data);
    window.dateOperations.push({kind:'save',arrival:data.Arrival_Date,departure:data.Departure_Date});
    return {code:'SUCCESS'};
   };
   openCreateEzusDialog({bookingId:'123', isCurrent:()=>true, onContinue:async values=>{
    const saved = await saveEzusBookingDetails('123', values, ()=>{});
    window.submittedDates = {arrival:saved.Arrival_Date, departure:saved.Departure_Date};
    window.dateOperations.push({kind:'create',...window.submittedDates});
    return {booking:{MFSP_Reference:'MFSP123', Ezus_Project_ID:'mock-project'}};
   }});
  });
  await page.locator('fieldset:not([disabled])').waitFor();
  assert.match(await page.locator('[data-error]').innerText(), /up to 40 days/);
  assert.equal(await page.locator('.ezus-field-error').count(), 0);
  const invalidDate = page.locator('[name="Departure_Date"]');
  assert.equal(await invalidDate.getAttribute('aria-invalid'), 'true');
  assert.equal(await invalidDate.getAttribute('aria-describedby'), 'ezus-form-error');
  await invalidDate.focus();
  await page.waitForFunction(() => getComputedStyle(document.querySelector('[name="Departure_Date"]')).borderTopColor === 'rgb(180, 35, 24)');
  assert.deepEqual(await invalidDate.evaluate(el => ({border:getComputedStyle(el).borderTopColor,outline:getComputedStyle(el).outlineColor})), {border:'rgb(180, 35, 24)',outline:'rgb(180, 35, 24)'});

  await page.locator('[name="Arrival_Date"]').fill('');
  await page.locator('[name="Arrival_Date"]').pressSequentially('09042027');
  assert.equal(await page.locator('[data-error]').isVisible(), false);
  assert.equal(await page.locator('[name="Departure_Date"]').getAttribute('aria-invalid'), null);
  await page.locator('[name="Departure_Date"]').fill('');
  await page.locator('[name="Departure_Date"]').pressSequentially('12042027');
  assert.equal(await page.locator('[name="Arrival_Date"]').inputValue(), '09/04/2027');
  assert.equal(await page.locator('[name="Departure_Date"]').inputValue(), '12/04/2027');
  await page.locator('[data-date-calendar="arrival"]').click();
  assert.equal(await page.locator('[data-day="2027-04-09"]').getAttribute('aria-pressed'), 'true');
  await page.locator('[data-day="2027-04-10"]').click();
  assert.equal(await page.locator('[name="Departure_Date"]').inputValue(), '12/04/2027');
  assert.equal(await page.locator('[data-range-mode="departure"]').getAttribute('aria-pressed'), 'true');
  await page.locator('[data-range-mode="arrival"]').click();
  await page.locator('[data-day="2027-04-09"]').click();
  await page.locator('[data-date-calendar="departure"]').click();
  await page.locator('[data-day="2027-04-11"]').click();
  assert.equal(await page.locator('[name="Arrival_Date"]').inputValue(), '09/04/2027');
  await page.locator('[data-day="2027-04-12"]').click();
  await page.locator('[data-confirm-dates]').click();
  await page.locator('button[type="submit"]').click();
  await page.locator('[data-result-title]').filter({hasText:'Successfully created'}).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.submittedDates), {arrival:'2027-04-09', departure:'2027-04-12'});
  assert.deepEqual(await page.evaluate(()=>window.dateOperations.map(op=>op.kind)), ['read','save','read','create']);
  for (const op of await page.evaluate(()=>window.dateOperations.slice(1))) assert.deepEqual({arrival:op.arrival,departure:op.departure}, {arrival:'2027-04-09',departure:'2027-04-12'});
  await page.close();
  console.log('Verified calendar and ISO submission for ' + locale + ' / ' + timezoneId);
  }
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
