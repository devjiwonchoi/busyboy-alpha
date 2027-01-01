const fs=require('fs'),path=require('path'),vm=require('vm');
const dir=__dirname;
const prev=fs.readFileSync(path.join(dir,'../tasks-v9/detail.js'),'utf8');
const ctx={require,__dirname:dir};
vm.createContext(ctx);
vm.runInContext(prev.slice(0,prev.indexOf('function task(s)'))+'\nthis.api={icon,shellFrame,pw,css};',ctx);
const {icon,shellFrame,pw,css}=ctx.api;
const guide={
 title:'Write local setup guide',
 intention:'Help new contributors run the project locally.',
 priority:'P1',
 criteria:['It should run the app locally.','It should be easy to follow.'],
 plan:['Check existing instructions','Document installation','Document running the app','Verify setup on a clean machine','Open a pull request'],
 request:'Write a local development guide for example/busyboy, including installation, running the app, and running tests.'
};
const notify={
 title:'Send daily task summary',
 intention:'Keep the team informed about completed and open work.',
 priority:'P2',
 criteria:['It should send a daily summary.','It should list all open tasks.'],
 plan:['Choose the summary format','Collect completed and open tasks','Build the daily sender','Verify delivery to the test channel','Enable the daily summary'],
 request:'Implement a daily task summary for example/busyboy and send it to the team.'
};
const screens=[
 {id:'task-detail-mobile-needsyou',kind:'review'},
 {id:'task-detail-mobile-running',kind:'running'},
 {id:'task-detail-mobile-stalled',kind:'stalled'},
 {id:'task-detail-mobile-stalled-step',kind:'stalled-step'},
 {id:'task-detail-mobile-humancheck',kind:'humancheck'},
 {id:'task-detail-desktop',kind:'review',desktop:true}
];
function make(s){
 const data=s.kind==='stalled'?notify:guide;
 const review=s.kind==='review',stalled=s.kind==='stalled';
 const human=s.kind==='humancheck';
 const current=review?3:1;
 const done=review?5:stalled?3:2;
 const lifecycle=human?2:current;
 const idle=s.kind==='stalled-step'||stalled;
 const durations=['2m','4m','3m','5m','1m'];
 function statusIcon(type){
  const size=type==='running'?20:18;
  let body='';
  if(type==='done')body='<circle cx="9" cy="9" r="9" style="fill:var(--status-done)"/><path d="M5.1 9.1l2.6 2.6 5.3-5.5" stroke-width="2.2" style="stroke:var(--status-on-fill)"/>';
  if(type==='failed')body='<circle cx="9" cy="9" r="9" style="fill:var(--status-failed)"/><path d="M6.3 6.3l5.4 5.4m0-5.4l-5.4 5.4" stroke-width="2.2" style="stroke:var(--status-on-fill)"/>';
  if(type==='stalled')body='<circle cx="9" cy="9" r="9" style="fill:var(--status-stalled)"/><rect x="5.8" y="5.3" width="2.3" height="7.4" rx="1.15" style="fill:var(--status-on-fill)"/><rect x="9.9" y="5.3" width="2.3" height="7.4" rx="1.15" style="fill:var(--status-on-fill)"/>';
  if(type==='pending')body='<circle cx="9" cy="9" r="8" stroke-width="2" style="stroke:var(--status-pending)"/>';
  if(type==='running')body='<circle cx="10" cy="10" r="8.25" stroke-width="2.5" style="stroke:var(--status-track)"/><path d="M10 1.75A8.25 8.25 0 0 1 17.87 12.84" stroke-width="3" style="stroke:var(--status-running)"/>';
  return '<svg class="status-icon status-'+type+'" width="'+size+'" height="'+size+'" viewBox="0 0 '+size+' '+size+'" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+body+'</svg>';
 }
 const plan=data.plan.map((n,i)=>{
  const cls=human?(i<4?'done':i===4?'current':'todo'):i<done?'done':i===done?'current':'todo';
  const stopped=idle&&cls==='current';
  const mark=statusIcon(cls==='done'?'done':stopped?(stalled?'failed':'stalled'):cls==='current'?'running':'pending');
  let target='step-session-mobile-cloud';
 if(!stalled){
   if(i===2)target=(human||review)?'step-session-mobile-running':'step-session-mobile-running';
   if(i===3)target=s.desktop?'step-session-desktop':'step-session-mobile-local';
 }
 const rowInner='<span class="plan-mark'+(cls==='current'&&!stopped?' spinning':'')+'" role="img" aria-label="'+(stopped?'stalled':cls==='current'?'in progress':cls)+'">'+mark+'</span><span>'+n+'</span>';
 const chevron='<span class="row-chevron" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 5 7 7-7 7"/></svg></span>';
 return '<li class="'+cls+(stopped?' stopped':'')+'"'+(cls==='current'?' aria-current="step"':'')+'>'+(cls==='todo'?rowInner:'<a class="tap-row step-session-link" href="step-session.html?s='+target+'">'+rowInner+chevron+'</a>')+'</li>';
 }).join('');
 const pr='https://github.com/example/busyboy/pull/82';
 const result=review?'<section class="contract result-section"><h2>Result</h2><a class="result" href="'+pr+'"><span class="pr">PR #82</span><span class="sep">·</span><span class="diff"><span class="plus">+120</span><span class="minus">−14</span></span><span class="sep">·</span><span class="checks">checks passing</span><span class="external">'+icon('external',16)+'</span></a></section>':'';
 const activity=data.plan.slice(0,done).map(n=>'Completed: '+n).join('\n')+(stalled?'\nStopped while building the daily sender.':'');
 const planDone=human?4:done;
 const verifying=current===0?0:(review?2:1);
 const endStates=stalled?['verified','failed']:(review?['verified','verified']:(s.kind==='align'||(!s.kind)?['pending','pending']:['verified','pending']));
 const svg=(body,size=18)=>'<svg width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+body+'</svg>';
 const criteriaHtml=data.criteria.map((c,i)=>{
  const st=endStates[i];
  const isHuman=i===1&&!stalled;
  const mark=statusIcon(st==='verified'?'done':st==='failed'?'failed':'pending');
  const inner='<span class="check-mark" role="img" aria-label="' + st + '">'+mark+'</span><span class="check-text"><span>'+c+'</span></span>';
 const evidenceChevron='<span class="row-chevron" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 5 7 7-7 7"/></svg></span>';
 const evidenceTarget=stalled?(i===0?'evidence-mobile-summary':'evidence-mobile-missing'):i===0?(s.desktop?'evidence-desktop':'evidence-mobile-passed'):st==='pending'?'evidence-mobile-humancheck':(s.desktop?'evidence-desktop-human-approved':'evidence-mobile-human-approved');
 return '<li class="check '+st+'">'+(st==='pending'&&!(human&&i===1)?inner:'<a class="tap-row check-row-link" href="evidence.html?s='+evidenceTarget+'">'+inner+evidenceChevron+'</a>')+'</li>';
 }).join('');
 const verifiedCount=endStates.filter(x=>x==='verified').length;
 const isAlign=s.kind==='align'||!s.kind;
 const phase=idle?(stalled?'failed':'stalled'):'active';
 const fill=isAlign?20:planDone===5?80:human?70:45;
 const names=['Align','Iterate','Moniterate','Ready','Retro'];
 const steps=names.map((n,i)=>{
   const cls=i<lifecycle?'complete':i===lifecycle?'current':'pending';
   const type=i<lifecycle?'done':i>lifecycle?'pending':stalled?'failed':idle?'stalled':'running';
   return '<li class="'+cls+(i===lifecycle?' tone-'+phase:'')+'"'+(i===lifecycle?' aria-current="step"':'')+'><span class="loop-icon" role="img" aria-label="'+type+'">'+statusIcon(type)+'</span><span class="loop-label">'+n+'</span></li>';
 }).join('');
 if(current===3&&verifiedCount!==endStates.length)throw new Error('Ready requires all checks');
 let state='Running',stateIcon='running',stateTone='active';
 if(review){state='Needs you';stateIcon='running';stateTone='waiting';}
 if(human){state='Needs you';stateIcon='running';stateTone='waiting';}
 if(isAlign){state='Awaiting approval';stateIcon='pending';stateTone='waiting';}
 if(idle){state=stalled?'Failed':'Stalled';stateIcon=stalled?'failed':'stalled';stateTone=stalled?'failed':'stalled';}
 const header='<header class="task-header"><h1>'+data.title+'</h1><section class="step-section"><ol class="steps" aria-label="Progress">'+steps+'</ol></section></header>';
 const content=header+
 '<section class="contract intention"><h2>Intention</h2><p>'+data.intention+'</p></section>'+
 '<section class="contract"><h2>End state</h2><ul class="criteria">'+criteriaHtml+'</ul></section>'+
 '<section class="contract plan"><h2>Steps</h2><ol>'+plan+'</ol></section>'+
 result+
 '<div class="more"><details><summary>More'+icon('down',16)+'</summary><div class="inside"><h3>Activity</h3>'+activity+'<h3>Original request</h3>'+data.request+'</div></details></div>';
 let out=shellFrame(s,'',content);
 const originalTitle='<h1></h1>';
 if(!out.includes(originalTitle))throw new Error('Missing original title');
 out=out.replace(originalTitle,'');
 out=out.replace('<main class="main">','<main class="main task-main redesigned">');
 if(review||stalled||human){
  const action='<a class="primary" href="'+(review?pr:human?'evidence.html?s=evidence-mobile-humancheck':'#retry')+'">'+(review?'Review PR':human?'Verify: Easy to follow':'Retry')+'</a>';
  out=out.replace('<footer class="bottom">','<div class="detail-action"><div class="detail-action-inner">'+action+'</div></div><footer class="bottom">');
 }
 return out;
}

const extra='';
fs.writeFileSync(path.join(dir,'detail.html'),'<!doctype html><html lang="en"><meta charset="utf-8"><title>BusyBoy v12 — example data</title><style>'+css+fs.readFileSync(path.join(dir,'contract.css'),'utf8')+'</style><body>'+screens.map(make).join('')+
'<script>const q=new URLSearchParams(location.search).get("s");if(q){document.body.classList.add("capture");document.getElementById(q).classList.add("visible")}</scr'+'ipt></body></html>');
fs.writeFileSync(path.join(dir,'detail.html'),fs.readFileSync(path.join(dir,'detail.html'),'utf8').replace('</body>',()=>'<script>'+fs.readFileSync(path.join(dir,'row-navigation.js'),'utf8')+'</scr'+'ipt></body>'));
(async()=>{
 const b=await pw.chromium.launch();
 for(const s of screens){
  const p=await b.newPage({viewport:{width:s.desktop?1440:390,height:s.desktop?900:844},deviceScaleFactor:s.desktop?1:2});
  await p.goto('file://'+path.join(dir,'detail.html')+'?s='+s.id);
  await p.evaluate(()=>document.fonts.ready);
  const info=await p.evaluate(()=>{
   const f=document.querySelector('.visible'),m=f.querySelector('main');
   const end=f.querySelector('.detail-action')||f.querySelector('footer');
   const issues=[];
   for(const e of m.querySelectorAll('h1,.criteria li,.plan li,.result')){
    const r=document.createRange();r.selectNodeContents(e);
    const t=e.getBoundingClientRect();
    if(e.scrollWidth>e.clientWidth+2)issues.push('overflow '+e.textContent);
    if(e.matches('.plan li,.criteria li,.result')&&r.getClientRects().length>1&&e.matches('.plan li,.criteria li')){
      const tops=new Set([...r.getClientRects()].filter(x=>x.height<30).map(x=>Math.round(x.top)));
      if(tops.size>2)issues.push('wrapped '+e.textContent);
    }
    if(t.bottom>end.getBoundingClientRect().top)issues.push('outside '+e.textContent);
   }
   return {issues,scroll:m.scrollHeight,client:m.clientHeight,primary:[...f.querySelectorAll('.primary')].map(e=>e.textContent),text:m.innerText};
  });
  console.log(s.id,JSON.stringify(info));
  await p.locator('#'+s.id).screenshot({path:path.join(dir,s.id+'.png')});
  await p.close();
 }
 await b.close();
})().catch(e=>{console.error(e);process.exit(1)});
