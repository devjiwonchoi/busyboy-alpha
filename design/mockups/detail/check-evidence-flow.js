
const fs=require('fs'),path=require('path'),assert=require('assert');
const dir='/workspace/busyboy-mock-final/tasks-v12';
let pw;try{pw=require('playwright')}catch{pw=require('/home/box/.local/lib/node_modules/playwright')}
(async()=>{
 const b=await pw.chromium.launch(),errors=[];
 const url=s=>'file://'+path.join(dir,s);
 const cases=[
 ['detail.html?s=task-detail-mobile-needsyou',0,'It should run the app locally.','Passed'],
 ['detail.html?s=task-detail-mobile-needsyou',1,'It should be easy to follow.','Passed'],
 ['detail.html?s=task-detail-mobile-running',0,'It should run the app locally.','Passed'],
 ['detail.html?s=task-detail-mobile-stalled',0,'It should send a daily summary.','Passed'],
 ['detail.html?s=task-detail-mobile-stalled',1,'It should list all open tasks.','Failed'],
 ['detail.html?s=task-detail-mobile-humancheck',1,'It should be easy to follow.','Not checked yet'],
 ['detail.html?s=task-detail-desktop',0,'It should run the app locally.','Passed'],
 ['detail.html?s=task-detail-desktop',1,'It should be easy to follow.','Passed'],
 ['step-session.html?s=flow-done',0,'It should run the app locally.','Passed'],
 ['step-session.html?s=flow-stalled',1,'It should list all open tasks.','Failed'],
 ['step-session.html?s=flow-humancheck',1,'It should be easy to follow.','Not checked yet']
 ];
 for(const [start,i,title,status] of cases){
  const desktop=start.includes('desktop');
  const c=await b.newContext({viewport:{width:desktop?1440:390,height:desktop?900:844}});
  const p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));
  await p.goto(url(start));
  await p.locator('.visible .check-row-link').nth(i).click();
  await p.waitForURL(/evidence\.html/);
  const f=p.locator('.visible');
  assert.equal(await f.locator('h1').innerText(),title);
  assert((await f.locator('.ev-result').innerText()).includes(status));
  assert.equal(await f.locator('.artifacts,.viewer-strip,.artifact-strip').count(),0);
  await f.locator('.ev-shot').click();
  assert(await f.locator('.ev-viewer').isVisible());
  if(start==='detail.html?s=task-detail-mobile-needsyou'&&i===0)await f.screenshot({path:'/tmp/evidence-fullscreen.png'});
  await f.locator('.ev-close').click();
  assert(!(await f.locator('.ev-viewer').isVisible()));
  if(await f.locator('.ev-output').count()){
    const o=f.locator('.ev-output');
    const h1=await o.locator('pre').evaluate(e=>e.clientHeight);
    await o.click();
    const h2=await o.locator('pre').evaluate(e=>e.clientHeight);
    assert(h2>h1,JSON.stringify({start,i,h1,h2}));await o.click();
    assert.equal(await o.locator('pre').evaluate(e=>e.clientHeight),h1);
  }
  const evidence=p.url();
  await f.locator('.ev-session-link').click();
  await p.waitForURL(/step-session\.html\?s=step-session/);
  assert(await p.locator('.visible .session-main').count());
  await p.locator('.visible .back').click();
  await p.waitForURL(evidence);
  await p.locator('.visible .back').click();
  await p.waitForURL(url(start));
  await c.close();
 }
 let c=await b.newContext({viewport:{width:390,height:844}});let p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));
 await p.goto(url('detail.html?s=task-detail-mobile-humancheck'));
 await p.locator('.visible .detail-action .primary').click();await p.waitForURL(/evidence-mobile-humancheck/);
 assert.deepEqual(await p.locator('.visible .detail-action :is(button,a)').allInnerTexts(),['Edit','Approve']);
 await p.locator('.visible .ev-edit-button').click();assert(await p.locator('.visible .ev-edit').isVisible());
 await p.locator('.visible .ev-approve').click();await p.waitForURL(/evidence-mobile-human-approved/);
 await p.locator('.visible .back').click();await p.waitForURL(url('detail.html?s=task-detail-mobile-humancheck'));
 await p.goto(url('evidence.html?s=evidence-mobile-failed'));
 await p.locator('.visible .ev-retry').click();
 assert((await p.locator('.visible .ev-result').innerText()).includes('Checking again'));
 await p.goto(url('detail.html?s=task-detail-mobile-needsyou'));
 await p.locator('.visible .step-session-link').filter({hasText:'Verify setup on a clean machine'}).click();
 await p.waitForURL(/step-session-mobile-local/);
 await p.locator('.visible .back').click();await p.waitForURL(url('detail.html?s=task-detail-mobile-needsyou'));
 await b.close();
 console.log('All',cases.length,'evidence navigation cases and interactions passed.');
 console.log('errors',errors);
 if(errors.length)process.exit(1);
})().catch(e=>{console.error(e);process.exit(1)});
