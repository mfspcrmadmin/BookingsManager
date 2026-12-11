const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
(async () => {
 const browser = await chromium.launch({channel:'msedge', headless:true});
 try {
  const page = await browser.newPage();
  await page.route('**/*', route => {
   const url = new URL(route.request().url());
   if (url.hostname !== 'layout.test') return route.abort();
   const file = path.resolve('app', '.' + url.pathname);
   if (!file.startsWith(path.resolve('app') + path.sep) || !fs.existsSync(file)) return route.abort();
   let body = fs.readFileSync(file);
   if (file.endsWith('widget.html')) body = Buffer.from(body.toString().replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, ''));
   return route.fulfill({contentType:file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'text/html', body});
  });
  await page.goto('http://layout.test/widget.html');
  await page.evaluate(async () => {
   const {elements} = await import('./js/dom.js');
   const {state} = await import('./js/state.js');
   const {renderBookingWorkspace} = await import('./js/booking-shell.js');
   Object.assign(state, {initialized:true, activeTab:'services', bookingBrowserLoading:false, bookingBlueprint:null, selectedBookingId:'one', selectedBooking:{id:'one', Deal_Name:'IT Test - Angela', MFSP_Reference:'TEST2026-003', Stage:'Testing', Arrival_Date:'2026-09-15', Departure_Date:'2026-10-06', Travellers_Number:2, Owner:{id:'owner',name:'Angela Cervantes'}}});
   window.layoutState = state;
   window.drawLayout = () => renderBookingWorkspace(elements,state);
   drawLayout();
  });
  for (const width of [1816,1440,1280,1080,768,375]) {
   await page.setViewportSize({width,height:900});
   for (const collapsed of [false,true]) {
    await page.evaluate(collapsed=>{layoutState.bookingRailCollapsed=collapsed;drawLayout();},collapsed);
    // Wait for the column transition to settle before measuring.
    await page.waitForTimeout(300);
    const r = await page.evaluate(()=>{
     const box=s=>{const r=document.querySelector(s).getBoundingClientRect();return {x:r.x,y:r.y,bottom:r.bottom,width:r.width};};
     return {hero:box('.booking-active-booking-area'),tabs:box('.booking-workspace-section'),panel:box('#manage-services-panel'),search:box('#summary-search-shell .search-inline'),status:box('.booking-status-rail'),overflow:document.documentElement.scrollWidth>innerWidth};
    });
    assert.ok(r.tabs.y>=r.hero.bottom-1, JSON.stringify({width,collapsed,r}));
    assert.ok(r.panel.y>=r.tabs.bottom-1, JSON.stringify({width,collapsed,r}));
    assert.equal(r.overflow,false, 'horizontal overflow at '+width);
    if(width>1080&&collapsed) {
     const toggle = await page.locator('#booking-rail-toggle').boundingBox();
     assert.ok(Math.abs(toggle.y-r.search.y)<2, 'Quick actions must align with search: '+JSON.stringify({toggle,search:r.search}));
    }
    if(width>1080&&!collapsed) {
     assert.ok(Math.abs(r.search.x-r.status.x)<2);
     assert.ok(Math.abs(r.search.width-r.status.width)<2, JSON.stringify(r));
     assert.ok(r.status.y>=r.search.bottom);
    }
   }
  }
  await page.evaluate(()=>{layoutState.selectedBooking=null;layoutState.selectedBookingId='';layoutState.bookingRailCollapsed=false;drawLayout();});
  for(const width of [1440,375]) {
   await page.setViewportSize({width,height:900});
   assert.equal(await page.locator('#booking-search').isVisible(),true);
   assert.equal(await page.locator('.workspace-empty-state-copy strong').isVisible(),true);
   const cardHeight = await page.locator('#booking-main-shell').evaluate(el=>el.getBoundingClientRect().height);
   assert.ok(cardHeight < 400, 'Welcome card must remain compact: '+cardHeight);
   assert.equal(await page.locator('.booking-status-rail').isVisible(),false);
   const r=await page.evaluate(()=>({welcome:document.querySelector('.workspace-empty-state').getBoundingClientRect().bottom,search:document.querySelector('#summary-search-shell').getBoundingClientRect().y,overflow:document.documentElement.scrollWidth>innerWidth}));
   assert.ok(r.search>=r.welcome-1&&r.search-r.welcome<60,JSON.stringify(r));
   assert.equal(r.overflow,false);
  }
  await page.setViewportSize({width:1440,height:900});
  await page.evaluate(()=>{layoutState.bookingWorkspaceLoadingLabel='Loading';layoutState.bookingWorkspaceLoadingContext={reference:'MFSP123',name:'Next booking'};drawLayout();});
  assert.equal(await page.locator('[data-rail-loading]').isVisible(),true);
  assert.equal(await page.locator('.booking-status-rail').isVisible(),false);
  const loadingBounds=await page.locator('.booking-loading-header').boundingBox();
  const searchBounds=await page.locator('#summary-search-shell').boundingBox();
  assert.ok(searchBounds.x>loadingBounds.x+loadingBounds.width);
  await page.evaluate(()=>{layoutState.bookingRailCollapsed=true;drawLayout();});
  assert.equal(await page.locator('[data-rail-loading]').isVisible(),false);
  await page.evaluate(()=>{layoutState.bookingRailCollapsed=false;layoutState.selectedBooking={id:'two',Deal_Name:'Next booking'};layoutState.selectedBookingId='two';drawLayout();});
  assert.equal(await page.locator('[data-rail-loading]').isVisible(),false);
  const finalBounds=await page.locator('.booking-active-booking-area').boundingBox();
  assert.ok(Math.abs(finalBounds.width-loadingBounds.width)<2,'Loading must reserve the final centre width');
  console.log('Passed: real booking header, tabs and Services do not overlap at six widths, expanded/collapsed rail, and compact empty state.');
 } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});

