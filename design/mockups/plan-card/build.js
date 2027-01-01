const fs=require('fs'),path=require('path');
let pw;try{pw=require('playwright');}catch(e){pw=require('/home/box/.local/lib/node_modules/playwright');}
const dir=__dirname,src=path.join(dir,'../tasks-v12');
const screens=[
 {id:'plan-card-mobile'},
 {id:'plan-card-mobile-pressed',pressed:true},
 {id:'plan-card-mobile-long',long:true},
 {id:'plan-card-mobile-dark',dark:true},
 {id:'plan-card-desktop',desktop:true}
];
const css=fs.readFileSync(path.join(dir,'plan-card.css'),'utf8');

(async()=>{
 const b=await pw.chromium.launch();
 const p=await b.newPage({viewport:{width:390,height:844},deviceScaleFactor:2});
 await p.goto('file://'+path.join(src,'align.html'));
 const data=await p.evaluate(({screens})=>{
   const originalCss=document.querySelector('style').textContent;
   const mobile=document.getElementById('task-detail-mobile-align');
   const desktop=document.getElementById('task-detail-desktop-align');
   const chat=document.getElementById('chat-card');
   const shared={
     mobile:[...mobile.querySelectorAll(':scope>main>.contract')].map(e=>e.outerHTML).join(''),
     desktop:[...desktop.querySelectorAll(':scope>main>.contract')].map(e=>e.outerHTML).join('')
   };
   const longBox=document.createElement('div');
   longBox.innerHTML=shared.mobile;
   const checks=longBox.querySelector('.criteria');
   const steps=longBox.querySelector('.plan ol');
   const checkTemplate=checks.firstElementChild.cloneNode(true);
   const stepTemplate=steps.firstElementChild.cloneNode(true);
   checks.replaceChildren(...[
     'It should run the app locally.',
     'It should be easy to follow.',
     'It should explain how to run tests.',
     'It should work on Windows and macOS.'
   ].map(t=>{const e=checkTemplate.cloneNode(true);e.querySelector('.check-text>span').textContent=t;return e;}));
   steps.replaceChildren(...[
     'Check existing instructions',
     'List required tools',
     'Document installation',
     'Document running the app',
     'Document running tests',
     'Add troubleshooting guidance',
     'Verify setup on a clean machine',
     'Open a pull request'
   ].map(t=>{const e=stepTemplate.cloneNode(true);e.lastElementChild.textContent=t;return e;}));
   shared.long=longBox.innerHTML;

   const templates=Object.entries(shared).map(([k,v])=>'<template id="shared-contract-'+k+'">'+v+'</template>').join('');
   const frames=[];
   for(const d of [mobile,desktop]){
     const c=d.cloneNode(true);c.classList.remove('visible');
     const contracts=[...c.querySelectorAll(':scope>main>.contract')];
     const kind=d===desktop?'desktop':'mobile';
     contracts[0].outerHTML='<!--shared-detail-'+kind+'-->';
     contracts.slice(1).forEach(e=>e.remove());
     frames.push(c.outerHTML);
   }
   for(const s of screens){
     const c=chat.cloneNode(true);
     c.id=s.id;
     c.className='frame chat plan-chat '+(s.desktop?'desktop':'mobile')+(s.dark?' dark':'');
     if(s.desktop){c.querySelector('.statusbar')?.remove();c.querySelector('.home')?.remove();}
     const kind=s.long?'long':s.desktop?'desktop':'mobile';
     if(s.long)c.querySelector('.user-message').textContent='Write a complete setup and testing guide for new contributors.';
     const target=s.desktop?'task-detail-desktop-align':'task-detail-mobile-align';
     c.querySelector('.chat-card').outerHTML=
       '<div class="chat-card plan-card'+(s.pressed?' is-pressed':'')+'">'+
       '<a class="plan-body" href="plan-card.html?s='+target+'" aria-label="Open task details: Write local setup guide">'+
       '<div class="plan-title"><h2>Start: Write local setup guide</h2><span class="plan-chevron" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m9 5 7 7-7 7"/></svg></span></div>'+
       '<div class="detail '+(s.desktop?'desktop':'mobile')+' contract-context"><div class="task-main redesigned contract-shared" data-shared-contract="'+kind+'"></div></div>'+
       '</a><div class="card-actions"><button class="secondary">Edit</button><button class="card-approve">Approve</button></div></div>';
     frames.push(c.outerHTML);
   }
   return {originalCss,templates,frames:frames.join('')};
 },{screens});

 const hydrate=[
 "for(const el of document.querySelectorAll('[data-shared-contract]')){el.append(document.getElementById('shared-contract-'+el.dataset.sharedContract).content.cloneNode(true));}",
 "for(const kind of ['mobile','desktop']){const id=kind==='desktop'?'task-detail-desktop-align':'task-detail-mobile-align';const m=document.getElementById(id).querySelector('main');const walker=document.createTreeWalker(m,NodeFilter.SHOW_COMMENT);while(walker.nextNode()){const n=walker.currentNode;if(n.nodeValue==='shared-detail-'+kind){n.replaceWith(document.getElementById('shared-contract-'+kind).content.cloneNode(true));break;}}}",
 "const q=new URLSearchParams(location.search).get('s');if(q){document.body.classList.add('capture');document.getElementById(q).classList.add('visible')}"
 ].join('\n');
 let html='<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>BusyBoy — plan approval card — example data</title><style>'+data.originalCss+'</style><link rel="stylesheet" href="plan-card.css"><link rel="stylesheet" href="plan-card-long.css"><body>'+data.templates+data.frames+'<script>'+hydrate+'</scr'+'ipt></body></html>';
 fs.writeFileSync(path.join(dir,'plan-card.html'),html);
 fs.writeFileSync(path.join(dir,'plan-card-long.css'),'');
 await p.close();

 for(const s of screens){
   const page=await b.newPage({viewport:{width:s.desktop?1440:390,height:s.desktop?900:844},deviceScaleFactor:s.desktop?1:2});
   await page.goto('file://'+path.join(dir,'plan-card.html')+'?s='+s.id);
   await page.evaluate(()=>document.fonts.ready);
   if(s.long){
     const h=await page.evaluate(()=>{
       const f=document.querySelector('.frame.visible'),m=f.querySelector('main');
       const first=m.firstElementChild.getBoundingClientRect();
       const top=m.getBoundingClientRect().top+parseFloat(getComputedStyle(m).paddingTop);
       const extra=Math.max(m.scrollHeight-m.clientHeight,top-first.top);
       return Math.ceil(f.getBoundingClientRect().height+Math.max(0,extra));
     });
     fs.writeFileSync(path.join(dir,'plan-card-long.css'),'#plan-card-mobile-long.frame{height:'+h+'px}\n');
     await page.setViewportSize({width:390,height:h});
     await page.reload();
     await page.evaluate(()=>document.fonts.ready);
   }
   const info=await page.evaluate(()=>{
     const f=document.querySelector('.frame.visible'),m=f.querySelector('main');
     const rect=e=>{const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(v=>Math.round(v*10)/10)};
     const issues=[];
     for(const e of f.querySelectorAll('.chat-card,.chat-card *,.user-message,.composer')){
       if(e instanceof HTMLElement && e.clientWidth>0 && e.scrollWidth>e.clientWidth+1)issues.push('overflow '+e.className+': '+e.textContent.slice(0,80));
     }
     const card=f.querySelector('.chat-card');
     for(const e of f.querySelectorAll('.contract h2,.intention p,.check-text>span,.plan li>span:not(.plan-mark),.plan-title h2')){
       const r=document.createRange();r.selectNodeContents(e);
       const cr=card.getBoundingClientRect();
       for(const t of r.getClientRects())if(t.left<cr.left||t.right>cr.right||t.top<cr.top||t.bottom>cr.bottom)issues.push('text outside '+e.textContent);
     }
     const user=f.querySelector('.user-message').getBoundingClientRect();
     if(user.top<m.getBoundingClientRect().top)issues.push('user message clipped');
     if(card.getBoundingClientRect().bottom>f.querySelector('.composer-wrap').getBoundingClientRect().top)issues.push('card overlaps composer');
     return {frame:rect(f),main:rect(m),scroll:m.scrollHeight,client:m.clientHeight,user:rect(f.querySelector('.user-message')),card:rect(card),shared:rect(f.querySelector('.contract-shared')),issues};
   });
   await page.locator('#'+s.id).screenshot({path:path.join(dir,s.id+'.png')});
   console.log(s.id,JSON.stringify(info));
   await page.close();
 }
 await b.close();
})().catch(e=>{console.error(e);process.exit(1)});
