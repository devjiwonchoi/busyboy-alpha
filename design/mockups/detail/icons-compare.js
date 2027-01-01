const fs=require('fs'),path=require('path');
const dir=__dirname;
let pw;
try{pw=require('playwright');}catch{pw=require('/home/box/.local/lib/node_modules/playwright');}
(async()=>{
 const b=await pw.chromium.launch();
 const panels=[];
 for(const dark of [false,true]){
  for(const old of [true,false]){
   const p=await b.newPage({viewport:{width:420,height:844},deviceScaleFactor:2});
   const source=old?'/tmp/v12-thin/detail.html':path.join(dir,'detail.html');
   await p.goto('file://'+source);
   await p.evaluate(({dark,old})=>{
    const run=document.getElementById('task-detail-mobile-running');
    const stall=document.getElementById('task-detail-mobile-stalled-step');
    const fail=document.getElementById('task-detail-mobile-stalled');
    const get=(f,sel)=>{const e=f.querySelector(sel);if(!e)throw new Error(sel);return e.cloneNode(true);};
    const steps=[
     [get(run,'.plan li.done'),'Done'],
     [get(run,'.plan li.current'),'In progress'],
     [get(run,'.plan li.todo'),'Pending'],
     [get(stall,'.plan li.stopped'),'Stalled']
    ];
    steps.forEach(([e,label])=>{e.children[1].textContent=label;const m=e.querySelector('.plan-meta');if(m&&label!=='Done'&&label!=='Stalled')m.remove();});
    const checks=[get(fail,'.check.verified'),get(fail,'.check.failed'),get(run,'.check.pending')];
    checks.forEach((e,i)=>{
      e.querySelector('.check-text').textContent=['Passed','Failed','Not yet verified'][i];
      const ev=e.querySelector('.evidence');if(ev)ev.remove();
    });
    const board=document.createElement('article');
    board.id='panel';
    board.className='frame detail mobile'+(dark?' dark':'');
    board.innerHTML='<h3 class="cmp-title">'+(old?'Before — thin icons':'After — bold icons')+'</h3><div class="cmp-theme">'+(dark?'Dark':'Light')+'</div><main class="main task-main"><section class="contract plan"><h2>Steps</h2><ol></ol></section><section class="contract"><h2>End state</h2><ul class="criteria"></ul></section></main>';
    steps.forEach(([e])=>board.querySelector('.plan ol').append(e));
    checks.forEach(e=>board.querySelector('.criteria').append(e));
    document.body.replaceChildren(board);
   },{dark,old});
   await p.addStyleTag({content:'html,body{margin:0} #panel.frame{display:flex;width:420px;height:auto;padding:28px 32px 30px;border:0;border-radius:0} #panel .cmp-title{font-size:23px;line-height:30px;font-weight:700;color:var(--text)} #panel .cmp-theme{font-size:14px;color:var(--muted);margin-top:3px} #panel.detail.detail .task-main{padding:0!important;width:100%!important;display:block} #panel.detail.detail .task-main .contract{margin:22px 0 0!important;padding:0!important;border:0!important} #panel.detail.detail .criteria.criteria{gap:0!important;margin:0} #panel.detail .plan ol{margin:0!important} #panel.detail .plan li,#panel.detail .criteria li{min-height:38px;font-size:16px;margin:0!important}'});
   await p.evaluate(()=>document.fonts.ready);
   panels.push((await p.locator('#panel').screenshot()).toString('base64'));
   await p.close();
  }
 }
 const p=await b.newPage({viewport:{width:900,height:1000},deviceScaleFactor:2});
 await p.setContent('<body style="margin:0"><div id="all" style="display:grid;grid-template-columns:420px 420px;gap:12px;padding:14px;background:#deded8;width:max-content">'+panels.map(x=>'<img style="display:block;width:420px" src="data:image/png;base64,'+x+'">').join('')+'</div></body>');
 await p.evaluate(()=>Promise.all([...document.images].map(i=>i.decode())));
 await p.locator('#all').screenshot({path:path.join(dir,'icons-compare.png')});
 await b.close();
})().catch(e=>{console.error(e);process.exit(1)});
