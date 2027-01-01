const fs=require('fs'),path=require('path');
const dir=__dirname;
let pw;try{pw=require('playwright')}catch{pw=require('/home/box/.local/lib/node_modules/playwright')}
(async()=>{
const b=await pw.chromium.launch();const errors=[];
const ids=[['detail.html','task-detail-mobile-running'],['detail.html','task-detail-mobile-needsyou'],['detail.html','task-detail-mobile-humancheck'],['align.html','task-detail-mobile-align'],['detail.html','task-detail-mobile-stalled'],['detail.html','task-detail-mobile-stalled-step'],['detail.html','task-detail-desktop'],['step-session.html','flow-done'],['step-session.html','flow-running'],['step-session.html','flow-desktop'],['step-session.html','flow-humancheck'],['step-session.html','flow-stalled'],['step-session.html','flow-stalled-step'],['step-session.html','flow-align']];
const inspect="(()=>{\n const f=document.querySelector('.visible');\n const rows=[...f.querySelectorAll('.plan > ol > li,.criteria > li')];\n const issues=[];let links=0,pending=0;\n for(const li of rows){\n  const a=li.querySelector('a'),c=li.querySelector('.row-chevron');\n  const isPending=li.classList.contains('todo')||li.classList.contains('pending');\n  const humanReady=li.classList.contains('pending')&&['task-detail-mobile-humancheck','flow-humancheck'].includes(f.id);\n  if(isPending&&!humanReady){pending++;if(a||c)issues.push('pending is tappable '+li.textContent);}\n  else{\n   links++;\n   if(!a||!c){issues.push('missing link '+li.textContent);continue;}\n   const r=a.getBoundingClientRect(),m=f.querySelector('main').getBoundingClientRect();\n   for(const x of [r.left+2,r.left+r.width/2,r.right-2]){\n    const hit=document.elementFromPoint(x,r.top+r.height/2);\n    if(!hit||hit.closest('a')!==a)issues.push('hit area '+li.textContent+' '+x);\n   }\n   if(r.left<m.left||r.right>m.right)issues.push('outside main '+li.textContent);\n  }\n }\n return {links,pending,issues};\n})()";
for(const [html,id] of ids){
const desktop=id.includes('desktop');
const ctx=await b.newContext({viewport:{width:desktop?1440:390,height:desktop?900:844},deviceScaleFactor:desktop?1:2});
const p=await ctx.newPage();p.on('pageerror',e=>errors.push(id+': '+e.message));
await p.goto('file://'+path.join(dir,html)+'?s='+id);
console.log(html,id,JSON.stringify(await p.evaluate(inspect)));
if(html==='detail.html'&&id==='task-detail-mobile-needsyou'){
const row=p.locator('.visible .step-session-link').filter({hasText:'Verify setup on a clean machine'});
await p.evaluate('[...document.querySelectorAll(".visible .step-session-link")].find(e=>e.textContent.includes("Verify setup on a clean machine")).classList.add("is-pressed")');
await p.locator('.visible').screenshot({path:path.join(dir,'task-detail-mobile-pressed.png')});
fs.copyFileSync(path.join(dir,'task-detail-mobile-pressed.png'),'/tmp/step-flow-detail.png');
fs.writeFileSync('/tmp/step-flow-pos.json',JSON.stringify(await row.boundingBox()));
}
if(html==='step-session.html'&&id==='flow-done'){
const row=p.locator('.visible .check-row-link').first();
await p.evaluate('document.querySelector(".visible .check-row-link").classList.add("is-pressed")');
await p.locator('.visible').screenshot({path:'/tmp/endstate-flow-detail.png'});
fs.writeFileSync('/tmp/endstate-flow-pos.json',JSON.stringify(await row.boundingBox()));
}
await ctx.close();}
for(const [html,id] of [['detail.html','task-detail-mobile-needsyou'],['step-session.html','flow-done'],['detail.html','task-detail-mobile-running']]){
for(const kind of ['step','evidence']){
const ctx=await b.newContext({viewport:{width:390,height:844}});const p=await ctx.newPage();
p.on('pageerror',e=>errors.push(e.message));
const start='file://'+path.join(dir,html)+'?s='+id;await p.goto(start);
const row=kind==='step'?p.locator('.visible .step-session-link').filter({hasText:id.includes('running')?'Document running the app':'Verify setup on a clean machine'}):p.locator('.visible .check-row-link').first();
const box=await row.boundingBox();await p.mouse.move(box.x+box.width/2,box.y+box.height/2);
const hover=await p.evaluate('getComputedStyle(document.querySelector(".visible a.tap-row:hover")).backgroundColor');
await p.mouse.down();const pressed=await row.evaluate('e=>getComputedStyle(e).backgroundColor');await p.mouse.up();
await p.waitForURL(u=>u.href!==start);const dest=p.url();
const back=kind==='step'?p.locator('.visible .back'):p.locator('.visible .back').first();
await back.click();await p.waitForURL(start);
console.log('navigation',id,kind,{hover,pressed,dest:dest.split('/').pop(),returned:p.url()===start});
await ctx.close();}}
console.log('errors',errors);await b.close();
})().catch(e=>{console.error(e);process.exit(1)});
