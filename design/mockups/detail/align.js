const fs=require('fs'),path=require('path'),vm=require('vm');
const dir=__dirname;
const src=fs.readFileSync(path.join(dir,'detail.js'),'utf8');
const ctx={require,__dirname:dir};vm.createContext(ctx);
const alignSrc=src.slice(0,src.indexOf("const extra=''"));
vm.runInContext(alignSrc+'\nthis.api={icon,shellFrame,pw,css,guide};',ctx);
let {icon,shellFrame,pw,css,guide}=ctx.api;
function align(s){
 let code=alignSrc;
 code=code.replace('const current=review?3:1;','const current=0;');
 code=code.replace('const done=review?5:stalled?3:2;','const done=0;');
 code=code.replace("(review?'review':stalled?'failed':'')","'review'");
 code=code.replace("i<done?'done':i===done?'current':'todo'","'todo'");
 code=code.replace("const activity=data.plan.slice(0,done).map(n=>'Completed: '+n).join('\\n')+(stalled?'\\nStopped while building the daily sender.':'');","const activity='Plan proposed for approval.';");
 const c={require,__dirname:dir};vm.createContext(c);
 c.screen=s;
 vm.runInContext(code+'\nthis.out=make(screen);',c);
 let out=c.out;
 out=out.replace('<footer class="bottom">','<div class="detail-action"><div class="detail-action-inner decision-actions"><button class="secondary">Edit</button><a class="primary" href="detail.html?s=task-detail-mobile-running">Approve</a></div></div><footer class="bottom">');
 out=out.replace('<a class="back" href="#"','<a class="back" href="align.html?s=chat-card"');
 return out;
}
const plus='<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';
const up='<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5m-6 6 6-6 6 6"/></svg>';
let chat=shellFrame({id:'chat-card'},'', 
 '<div class="user-message">Write a local setup guide for new contributors.</div>'+
 '<div class="chat-card"><h2>Start: Write local setup guide</h2>'+
 '<div class="card-summary"><span>Steps 5 · End state 2</span><a class="view-plan" href="align.html?s=task-detail-mobile-align">View plan'+icon('down',13)+'</a></div>'+
 '<div class="card-actions"><button class="secondary">Edit</button><button class="card-approve">Approve</button></div></div>');
chat=chat.replace('<main class="main"><h1></h1>','<main class="main chat-main">');
chat=chat.replace(/<a class="back"[\s\S]*?<\/a>/,'<div class="blank"></div><div class="brand">BusyBoy</div>');
chat=chat.replace('class="frame detail mobile"','class="frame chat mobile"');
chat=chat.replace('<button aria-label="Chat"','<button class="active" aria-current="page" aria-label="Chat"');
chat=chat.replace('<button class="active" aria-label="Tasks" aria-current="page"','<button aria-label="Tasks"');
chat=chat.replace('<footer class="bottom">','<div class="composer-wrap"><div class="composer">'+plus+'<span>Message BusyBoy…</span><button aria-label="Send">'+up+'</button></div></div><footer class="bottom">');

const extraCss='.decision-actions{display:grid!important;grid-template-columns:1fr 1fr;gap:10px}'+
'.secondary{display:flex;align-items:center;justify-content:center;height:48px;border:1px solid #dcdcd5;border-radius:11px;background:#fff;color:var(--text);font-size:16px;font-weight:600;width:100%}'+
'.desktop.detail .detail-action .decision-actions .primary,.detail .detail-action .decision-actions .primary{width:100%;height:48px;margin:0}'+
'.chat .main{padding-top:20px}'+
'.chat-main{justify-content:flex-end;padding-bottom:18px}'+
'.user-message{align-self:flex-end;max-width:82%;background:var(--nav);padding:11px 15px;border-radius:18px 18px 5px 18px;font-size:16px;line-height:1.4;margin-bottom:18px}'+
'.chat-card{border:1px solid #e3e3dc;border-radius:16px;padding:16px}'+
'.chat-card h2{font-size:17px;font-weight:650;line-height:1.35;letter-spacing:-.02em;white-space:nowrap}'+
'.card-summary{display:flex;justify-content:space-between;align-items:center;gap:6px;margin-top:8px;font-size:12px;color:var(--muted);white-space:nowrap}'+
'.view-plan{display:inline-flex;align-items:center;gap:2px;color:var(--blue);font-size:13px;font-weight:550;flex:none}'+
'.card-actions{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:16px}'+
'.card-actions>button{height:40px;font-size:15px;border-radius:10px}'+
'.card-approve{background:var(--blue);color:#fff;font-weight:600}'+
'.composer-wrap{padding:8px 16px 12px;flex:none}'+
'.composer{height:48px;border:1px solid #e3e3dc;border-radius:26px;display:flex;align-items:center;gap:10px;padding:0 6px 0 12px;color:var(--muted);font-size:16px}'+
'.composer span{flex:1}.composer button{width:35px;height:35px;border-radius:50%;background:#191919;color:#fff;display:flex;align-items:center;justify-content:center}';

const screens=[{id:'task-detail-mobile-align'},{id:'task-detail-desktop-align',desktop:true},{id:'chat-card'}];
fs.writeFileSync(path.join(dir,'align.html'),'<!doctype html><html lang="en"><meta charset="utf-8"><title>BusyBoy v12 — example data</title><style>'+css+fs.readFileSync(path.join(dir,'contract.css'),'utf8')+extraCss+'</style><body>'+align(screens[0])+align(screens[1])+chat+
'<script>const q=new URLSearchParams(location.search).get("s");if(q){document.body.classList.add("capture");document.getElementById(q).classList.add("visible")}</scr'+'ipt></body></html>');
fs.writeFileSync(path.join(dir,'align.html'),fs.readFileSync(path.join(dir,'align.html'),'utf8').replace('</body>',()=>'<script>'+fs.readFileSync(path.join(dir,'row-navigation.js'),'utf8')+'</scr'+'ipt></body>'));
(async()=>{
 const b=await pw.chromium.launch();
 for(const s of screens){
  const p=await b.newPage({viewport:{width:s.desktop?1440:390,height:s.desktop?900:844},deviceScaleFactor:s.desktop?1:2});
  await p.goto('file://'+path.join(dir,'align.html')+'?s='+s.id);
  await p.evaluate(()=>document.fonts.ready);
  console.log(s.id,JSON.stringify(await p.evaluate(()=>{
   const f=document.querySelector('.visible'),m=f.querySelector('main');
   return {text:m.innerText,scroll:m.scrollHeight,client:m.clientHeight,current:[...f.querySelectorAll('.steps .current')].map(x=>x.textContent),todo:f.querySelectorAll('.plan li.todo').length,
   overflows:[...f.querySelectorAll('.chat-card,.chat-card *,main h1,.decision-actions *')].filter(e=>e.scrollWidth>e.clientWidth+2&&e.clientWidth>0).map(e=>e.className+': '+e.textContent)};
  })));
  await p.locator('#'+s.id).screenshot({path:path.join(dir,s.id+'.png')});
  if(s.id==='chat-card'){
   await p.locator('.visible .view-plan').click();
   await p.waitForURL(/task-detail-mobile-align/);
   console.log('View plan opens:',await p.locator('.visible h1').innerText());
  }
  await p.close();
 }
 const p=await b.newPage({viewport:{width:1400,height:1100},deviceScaleFactor:2});
 const img=n=>'data:image/png;base64,'+fs.readFileSync(path.join(dir,n)).toString('base64');
 const board='<body style="margin:0"><div id="board" style="padding:36px 42px 42px;background:#eeeee9;font-family:Inter,sans-serif;color:#191919">'+
 '<div style="display:grid;grid-template-columns:1fr 112px 1fr;align-items:start;max-width:1020px;margin:auto">'+
 '<div><div class="label">Chat</div><img src="'+img('chat-card.png')+'"></div>'+
 '<div style="align-self:end;margin-bottom:175px;text-align:center;color:#3154d5"><div style="font-size:13px;font-weight:600;margin-bottom:8px">View plan</div><svg width="104" height="28" viewBox="0 0 104 28" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 14h78m-10-9 10 9-10 9"/></svg></div>'+
 '<div><div class="label">Same task page · Align</div><img src="'+img('task-detail-mobile-align.png')+'"></div></div></div>'+
 '<style>img{display:block;width:100%;border:1px solid #c9c9c2;border-radius:12px}.label{font-size:20px;font-weight:650;margin-bottom:16px}</style></body>';
 await p.goto('file://'+path.join(dir,'align.html'));
 await p.setContent(board);
 await p.evaluate(()=>document.fonts.ready);
 // Place the arrow beside the View plan link.
 await p.evaluate(()=>{
  const grid=document.querySelector('#board>div');
  const images=grid.querySelectorAll('img');
  images[0].decode();images[1].decode();
 });
 await p.close();
 await b.close();
})().catch(e=>{console.error(e);process.exit(1)});
