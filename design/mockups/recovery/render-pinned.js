
const fs=require('fs'),path=require('path');
let pw;try{pw=require('playwright')}catch{pw=require('/home/box/.local/lib/node_modules/playwright')}
const {ids}=require('./pinned');
module.exports=async()=>{
 const b=await pw.chromium.launch();
 try{
 for(const id of ids){
  const desktop=id.endsWith('desktop');
  const p=await b.newPage({viewport:desktop?{width:1440,height:900}:{width:390,height:844},deviceScaleFactor:desktop?1:2});
  p.on('pageerror',e=>{throw e});
  await p.goto('file://'+path.join(__dirname,'retry.html')+'?s='+id);
  await p.evaluate(()=>document.fonts.ready);
  await p.waitForTimeout(150);
  const info=await p.evaluate(()=>{
   const f=document.querySelector('.visible'),m=f.querySelector('main'),s=f.querySelector('.pinned-wrap'),c=f.querySelector('.r-composer-wrap');
   const rect=e=>{const r=e.getBoundingClientRect();return [Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height)]};
   const mr=m.getBoundingClientRect();
   return {cls:f.className,main:rect(m),strip:rect(s),composer:rect(c),footer:rect(f.querySelector('footer')),scroll:m.scrollTop,max:m.scrollHeight-m.clientHeight,
    visible:[...m.children].filter(e=>{const r=e.getBoundingClientRect();return r.bottom>mr.top&&r.top<mr.bottom}).map(e=>{const r=e.getBoundingClientRect();return (r.top<mr.top-.5?'[top clipped] ':'')+(r.bottom>mr.bottom+.5?'[bottom clipped] ':'')+e.textContent.slice(0,65)})};
  });
  console.log(id,JSON.stringify(info));
  await p.locator('#'+id).screenshot({path:path.join(__dirname,id+'.png')});

  if(id==='pinned-strip-single-mobile'||id==='pinned-strip-multi-mobile'){
   await p.locator('.visible .pinned-strip').click();
   if(id==='pinned-strip-multi-mobile'){
    if(!await p.locator('.visible .pinned-sheet').isVisible())throw Error('Sheet did not open');
    await p.locator('.visible .pinned-row[data-pinned-jump="plan"]').click();
   }
   await p.waitForTimeout(850);
   console.log(await p.evaluate(()=>{
    const f=document.querySelector('.visible'),c=f.querySelector('.pinned-highlight'),m=f.querySelector('main');
    if(!c)throw Error('No highlighted card');
    const a=c.getBoundingClientRect(),r=m.getBoundingClientRect();
    if(a.top<r.top||a.bottom>r.bottom)throw Error('Card not fully visible');
    return {highlighted:c.dataset.decision,visible:true,sheetHidden:f.querySelector('.pinned-sheet-layer').hidden};
   }));
   await p.waitForTimeout(1600);
   console.log('highlight cleared',await p.locator('.visible .pinned-highlight').count()===0);
   await p.locator('.visible .pinned-strip').click();
   if(id==='pinned-strip-multi-mobile')await p.locator('.visible .pinned-row[data-pinned-jump="github"]').click();
   await p.waitForTimeout(800);
   await p.locator('.visible [data-decision="github"] [data-pinned-edit]').click();
   console.log('reply',await p.locator('.visible .reply-context').textContent());
   await p.locator('.visible [data-decision="github"] [data-pinned-approve]').click();
   console.log('after first approval',await p.locator('.visible .pinned-wrap').innerText(),await p.locator('.visible .pinned-wrap').isVisible());
   if(id==='pinned-strip-multi-mobile'){
    await p.locator('.visible .pinned-strip').click();
    await p.waitForTimeout(800);
    await p.locator('.visible [data-decision="plan"] [data-pinned-approve]').click();
   }
   if(await p.locator('.visible .pinned-wrap').isVisible())throw Error('Strip remains');
   console.log('strip hidden after all approvals');
   if(id==='pinned-strip-single-mobile')await p.locator('#'+id).screenshot({path:'/tmp/pinned-none.png'});
  }
  await p.close();
 }
 }finally{await b.close()}
};
