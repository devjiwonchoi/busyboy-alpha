const fs=require('fs'),path=require('path'),vm=require('vm');
const dir=__dirname;
let pw;try{pw=require('playwright')}catch{pw=require('/home/box/.local/lib/node_modules/playwright')}
const prev=fs.readFileSync(path.join(dir,'../tasks-v9/detail.js'),'utf8');
const ctx={require,__dirname:dir};vm.createContext(ctx);
vm.runInContext(prev.slice(0,prev.indexOf('function task(s)'))+'\nthis.api={icon,shellFrame,pw,css};',ctx);
const {shellFrame,css}=ctx.api;
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const svg=(body,size=18,width=2.4)=>'<svg width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="'+width+'" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+body+'</svg>';
function icon(type){
 let b='';
 if(type==='passed')b='<circle cx="12" cy="12" r="12" style="fill:var(--status-done)"/><path d="M6.8 12.1l3.5 3.5 7.1-7.3" stroke-width="2.8" style="stroke:var(--status-on-fill)"/>';
 if(type==='failed')b='<circle cx="12" cy="12" r="12" style="fill:var(--status-failed)"/><path d="M8.4 8.4l7.2 7.2m0-7.2l-7.2 7.2" stroke-width="2.8" style="stroke:var(--status-on-fill)"/>';
 if(type==='human')b='<circle cx="12" cy="12" r="10.6" stroke-width="2.8" style="stroke:var(--status-pending)"/>';
 if(type==='running')b='<circle cx="12" cy="12" r="10" stroke-width="3" style="stroke:var(--status-track)"/><path d="M12 2a10 10 0 0 1 9.7 12.4" stroke-width="3.5" style="stroke:var(--status-running)"/>';
 return '<svg class="'+(type==='running'?'ev-spin':'')+'" width="36" height="36" viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+b+'</svg>';
}
const right=svg('<path d="m9 5 7 7-7 7"/>',16,2.4);
const down=svg('<path d="m6 9 6 6 6-6"/>',14,2.5);
const expand=svg('<path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/>',16,2.3);
const terminal=svg('<rect x="2" y="3" width="20" height="18" rx="4" fill="currentColor" stroke="none"/><path d="m6.5 8.5 3.5 3.5-3.5 3.5M13 15h4" stroke="var(--bg)" stroke-width="2.3"/>',20);
const close=svg('<path d="M6 6l12 12M18 6 6 18"/>',24,2.4);

function wideFixture(kind){
 const source=fs.readFileSync(path.join(dir,'step-session.js'),'utf8');
 const c={};vm.createContext(c);
 vm.runInContext(source.slice(source.indexOf('function appPage('),source.indexOf('const assets='))+'\nthis.appPage=appPage;',c);
 let h=c.appPage(kind);
 if(kind==='docs')h=h.replace('npm ci','pnpm install').replace('npm run dev','pnpm dev');
 return h.replace('</style>','body{height:300px}.browser{height:32px}.layout{height:268px}aside{padding-top:18px}aside div+div{margin-top:15px}.content{padding:18px 28px}h1{font-size:32px;line-height:1.05;margin-bottom:15px}.composer{padding:10px 14px;margin-bottom:14px;font-size:18px}.item{height:32px;font-size:19px}pre{padding:10px 16px;line-height:1.35}.content>div[style]{height:10px!important}</style>');
}

const shots={
 home:{src:'step-session-assets/evidence-home.png',name:'local-app.png',caption:'The app running on localhost:3000'},
 docs:{src:'step-session-assets/evidence-docs.png',name:'setup-guide.png',caption:'Preview of the updated setup guide'},
 failed:{src:'step-session-assets/evidence-failed.png',name:'local-app-error.png',caption:'localhost:3000 refused the connection'},
 summary:{src:'step-session-assets/evidence-summary.png',name:'daily-summary.png',caption:'Daily summary delivered to the test channel'},
 missing:{src:'step-session-assets/evidence-missing.png',name:'daily-summary-missing.png',caption:'Daily summary missing one open task'}
};
const data={
 passed:{
  state:'passed',title:'It should run the app locally.',time:'12:41',
  how:'Ran <code>pnpm dev</code>, opened localhost:3000, and saw the home page.',shot:'home',
  output:[['ok','✓ starts dev server'],['ok','✓ serves localhost:3000'],['ok','✓ shows home page'],['ok','✓ creates a task'],['ok','✓ saves a task'],['dim',''],['text','Tests: 12 passed']]
 },
 failed:{
  state:'failed',title:'It should run the app locally.',time:'12:41',
  failure:'The home page didn’t load.',
  how:'Ran <code>pnpm dev</code>, then opened localhost:3000.',shot:'failed',
  output:[['dim','$ pnpm dev'],['text','Starting development server…'],['bad','Error: port 3000 is in use'],['bad','Process exited with code 1'],['dim','GET http://localhost:3000'],['bad','ERR_CONNECTION_REFUSED']]
 },
 human:{
  state:'human',title:'It should be easy to follow.',howTitle:'How to check',
  steps:['Read the updated setup guide.','See if a new contributor could follow it.'],shot:'docs'
 },
 'human-approved':{
  state:'passed',title:'It should be easy to follow.',time:'12:45',
  how:'You reviewed the updated setup guide and approved it.',shot:'docs'
 },
 summary:{
  state:'passed',title:'It should send a daily summary.',time:'12:41',
  how:'Triggered the daily summary and checked the test channel.',shot:'summary',
  output:[['ok','✓ builds daily summary'],['ok','✓ sends to test channel'],['ok','✓ sends only once a day'],['text','Tests: 3 passed'],['dim','Exit code 0']]
 },
 missing:{
  state:'failed',title:'It should list all open tasks.',time:'12:41',
  failure:'The summary left out one open task.',
  how:'Compared the delivered summary with the three open tasks.',shot:'missing',
  output:[['ok','✓ lists “Write setup guide”'],['ok','✓ lists “Update tests”'],['bad','× missing “Review pull request”'],['bad','Tests: 1 failed, 2 passed'],['dim','Expected: 3 open tasks'],['dim','Received: 2 open tasks'],['dim','Exit code 1']]
 }
};
const screens=[
 {id:'evidence-mobile-passed',kind:'passed'},
 {id:'evidence-mobile-failed',kind:'failed'},
 {id:'evidence-mobile-humancheck',kind:'human'},
 {id:'evidence-mobile-passed-dark',kind:'passed',dark:true},
 {id:'evidence-desktop',kind:'passed',desktop:true},
 {id:'evidence-desktop-human-approved',kind:'human-approved',desktop:true},
 {id:'evidence-mobile-human-approved',kind:'human-approved'},
 {id:'evidence-mobile-summary',kind:'summary'},
 {id:'evidence-mobile-missing',kind:'missing'}
];
function page(s){
 const d=data[s.kind],a=s.desktop&&(d.shot==='home'||d.shot==='docs')?{...shots[d.shot],src:'step-session-assets/'+d.shot+'.png'}:shots[d.shot];
 const label=d.state==='passed'?'Passed':d.state==='failed'?'Failed':'Not checked yet';
 let content='<header class="ev-header"><h1>'+esc(d.title)+'</h1><div class="ev-result" role="status"><span class="ev-status">'+icon(d.state)+'</span><span class="ev-result-label">'+label+'</span>'+(d.time?'<span class="ev-result-time">· '+d.time+'</span>':'')+'</div>'+(d.failure?'<p class="ev-failure">'+esc(d.failure)+'</p>':'')+'</header>';
 content+='<section><h2>'+(d.howTitle||'How it was checked')+'</h2>'+(d.steps?'<div class="ev-steps">'+d.steps.map(t=>'<p class="ev-text">'+t+'</p>').join('')+'</div>':'<p class="ev-text">'+d.how+'</p>')+'</section>';
 content+='<section class="ev-evidence"><h2>'+(d.shot==='docs'&&d.state==='human'?'Ready for review':'Evidence')+'</h2><div class="ev-items"><button type="button" class="ev-shot" aria-label="Open screenshot fullscreen"><img src="'+a.src+'" alt="'+esc(a.caption)+'"><span class="ev-expand">'+expand+'</span></button>';
 content=content.replace('<h2>Ready for review</h2>','<h2>Evidence</h2>');
 if(d.output){
   const body=d.output.map(([t,v])=>'<span class="'+(t==='ok'?'ev-ok':t==='bad'?'ev-bad':t==='dim'?'ev-dim':'')+'">'+esc(v)+'</span>').join('\n');
   content+='<button type="button" class="ev-output" aria-expanded="false" aria-controls="'+s.id+'-output"><pre id="'+s.id+'-output">'+body+'</pre><span class="ev-more"><span class="ev-more-open">Show all</span>'+down+'</span></button>';
 }
 content+='</div></section>';
 if(d.state==='human')content+='<form class="ev-edit" hidden><label for="'+s.id+'-changes">What should change?</label><textarea id="'+s.id+'-changes" required placeholder="Describe the changes…"></textarea><button class="primary ev-edit-submit" type="submit">Send changes</button></form>';
 const session=s.desktop?'step-session-desktop':(s.kind==='summary'||s.kind==='missing')?'step-session-mobile-cloud':'step-session-mobile-local';
 content+='<a class="ev-session-link" href="step-session.html?s='+session+'"><span>'+terminal+'Open the session that checked this</span><span class="ev-chev">'+right+'</span></a>';
 let out=shellFrame(s,'',content).replace('<h1></h1>','').replace('<main class="main">','<main class="main task-main redesigned ev-main'+((d.state==='failed')?' ev-reduced':'')+'">');
 out=out.replace('class="frame detail','class="frame detail ev-frame ev-'+d.state);
 out=out.replaceAll('<span>1:35</span>','<span>12:45</span>');
 const back=s.desktop?'task-detail-desktop':(s.kind==='summary'||s.kind==='missing')?'task-detail-mobile-stalled':s.kind==='human'?'task-detail-mobile-humancheck':'task-detail-mobile-needsyou';
 out=out.replace('<a class="back" href="#" aria-label="Back to Tasks">','<a class="back" href="detail.html?s='+back+'" aria-label="Back to task">');
 let action='';
 if(d.state==='failed')action='<div class="detail-action"><div class="detail-action-inner"><button type="button" class="primary ev-retry">Retry check</button></div></div>';
 if(d.state==='human')action='<div class="detail-action"><div class="detail-action-inner decision-actions"><button type="button" class="secondary ev-edit-button">Edit</button><a class="primary ev-approve" href="evidence.html?s=evidence-mobile-human-approved">Approve</a></div></div>';
 out=out.replace('<footer class="bottom">',action+'<footer class="bottom">');
 let status='';
 if(!s.desktop){
   const start=out.indexOf('<div class="statusbar">'),end=out.indexOf('<header class="top">');
   status=out.slice(start,end).replace('<div class="statusbar">','<div class="statusbar" style="background:#111;color:#fff">');
 }
 const viewer='<div class="ev-viewer" hidden role="dialog" aria-modal="true" aria-label="'+a.name+'">'+status+'<header class="viewer-top"><a href="#" class="ev-close" aria-label="Close">'+close+'</a><div class="viewer-name">'+a.name+'</div><a href="'+a.src+'" download="'+a.name+'" aria-label="Download">'+svg('<path d="M12 3v12m-5-5 5 5 5-5M4 20h16"/>',22,2.2)+'</a></header><div class="viewer-stage"><img src="'+a.src+'" alt="'+esc(a.caption)+'"></div><p class="ev-viewer-caption">'+a.caption+'</p><span class="ev-viewer-mark">example data</span></div>';
 return out.replace('</article>',viewer+'</article>');
}

function client(){
 const q=new URLSearchParams(location.search).get('s');
 if(q){
   const f=document.getElementById(q);
   if(f){document.body.classList.add('capture');f.classList.add('visible');}
 }
 let origin=null;
 try{origin=sessionStorage.getItem('busyboy-evidence-origin');}catch(_){}
 document.querySelectorAll('.ev-frame').forEach(f=>{
   const back=f.querySelector('.back');
   if(origin)back.href=origin;
   const viewer=f.querySelector('.ev-viewer'),shot=f.querySelector('.ev-shot'),cl=f.querySelector('.ev-close');
   function hide(){viewer.hidden=true;shot.focus();}
   shot.addEventListener('click',()=>{viewer.hidden=false;cl.focus();});
   cl.addEventListener('click',e=>{e.preventDefault();hide();});
   document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!viewer.hidden)hide();});
   f.querySelectorAll('.ev-output').forEach(b=>b.addEventListener('click',()=>{
     const open=b.getAttribute('aria-expanded')!=='true';
     b.setAttribute('aria-expanded',String(open));
     b.querySelector('.ev-more-open').textContent=open?'Show less':'Show all';
   }));
   f.querySelector('.ev-session-link').addEventListener('click',()=>{
     try{
       sessionStorage.setItem('busyboy-session-from-evidence',location.href);
       sessionStorage.setItem('busyboy-open-kind','session');
       sessionStorage.removeItem('busyboy-session-return');
     }catch(_){}
   });
   const retry=f.querySelector('.ev-retry');
   if(retry)retry.addEventListener('click',()=>{
     f.querySelector('.ev-status').innerHTML=window.evidenceRunningIcon;
     f.querySelector('.ev-result-label').textContent='Checking again…';
     f.querySelector('.ev-result-time')?.remove();
     f.querySelector('.ev-failure')?.remove();
     f.classList.remove('ev-failed');
     f.querySelector('.detail-action').hidden=true;
   });
   const edit=f.querySelector('.ev-edit-button'),form=f.querySelector('.ev-edit');
   if(edit){
     edit.addEventListener('click',()=>{
       form.hidden=!form.hidden;
       if(!form.hidden){form.scrollIntoView({block:'nearest'});form.querySelector('textarea').focus();}
     });
     form.addEventListener('submit',e=>{
       e.preventDefault();
       f.querySelector('.ev-result-label').textContent='Changes requested';
       form.hidden=true;
       f.querySelector('.detail-action').hidden=true;
     });
   }
 });
}

function updateGenerators(){
 const p=path.join(dir,'detail.js');
 let s=fs.readFileSync(p,'utf8');
 const lines=s.split('\n');
 const idx=lines.findIndex(l=>l.includes("return '<li class=\"check '+st+'\">"));
 if(idx<0)throw new Error('Could not update detail.js');
 if(!lines[idx].includes('evidence.html?s=')){
   const changed=lines[idx]
    .replace("st==='pending'?inner","st==='pending'&&!(human&&i===1)?inner")
    .replace("step-session.html?s=viewer-local&amp;a='+(i===0?'home':'tasks')+'","evidence.html?s='+evidenceTarget+'");
   lines.splice(idx,1," const evidenceTarget=stalled?(i===0?'evidence-mobile-summary':'evidence-mobile-missing'):i===0?(s.desktop?'evidence-desktop':'evidence-mobile-passed'):st==='pending'?'evidence-mobile-humancheck':(s.desktop?'evidence-desktop-human-approved':'evidence-mobile-human-approved');",changed);
 }
 s=lines.join('\n').replace("human?'https://github.com/example/busyboy/blob/main/README.md'","human?'evidence.html?s=evidence-mobile-humancheck'");
 fs.writeFileSync(p,s);
}

async function updateLinks(browser){
 updateGenerators();
 const navPath=path.join(dir,'row-navigation.js');
 const oldNav=fs.readFileSync(path.join(dir,'before-evidence','row-navigation.js'),'utf8');
 const extra=[
 "document.addEventListener('click',function(e){",
 " try{",
 "  const row=[...[e.target.closest('a')]].find(a=>a&&(a.matches('.check-row-link,.ev-human-entry')||(a.getAttribute('href')||'').startsWith('evidence.html')));",
 "  if(row)sessionStorage.setItem('busyboy-evidence-origin',location.href);",
 "  if(e.target.closest('.plan a.tap-row'))sessionStorage.removeItem('busyboy-session-from-evidence');",
 " }catch(_){}",
 "});",
 "try{",
 " const fromEvidence=sessionStorage.getItem('busyboy-session-from-evidence');",
 " if(fromEvidence){",
 "  document.querySelectorAll('.session-main').forEach(function(m){",
 "   const a=m.closest('.frame').querySelector('.back');",
 "   if(a)a.href=fromEvidence;",
 "  });",
 "  document.querySelectorAll('.viewer-frame').forEach(function(f){",
 "   const c=f.querySelector('.viewer-top a');",
 "   if(c&&sessionStorage.getItem('busyboy-open-kind')==='session')c.href=sessionStorage.getItem('busyboy-session-return')||fromEvidence;",
 "  });",
 " }",
 "}catch(_){}"
 ].join('\n');
 const nav=oldNav+'\n'+extra+'\n';
 fs.writeFileSync(navPath,nav);

 for(const name of ['detail.html','align.html','step-session.html']){
   const file=path.join(dir,name);
   let html=fs.readFileSync(file,'utf8');
   const p=await browser.newPage();
   await p.setContent(html,{waitUntil:'domcontentloaded'});
   const replacements=await p.evaluate(()=>{
     const out=[];
     document.querySelectorAll('article.frame').forEach(f=>{
       const title=f.querySelector('h1')?.textContent||'';
       const human=f.id==='task-detail-mobile-humancheck'||f.id==='flow-humancheck';
       const desktop=f.classList.contains('desktop');
       const stalled=title==='Send daily task summary';
       f.querySelectorAll('.criteria > li.check').forEach((li,i)=>{
         const pending=li.classList.contains('pending');
         if(pending&&!(human&&i===1))return;
         const target=stalled?(i===0?'evidence-mobile-summary':'evidence-mobile-missing'):i===0?(desktop?'evidence-desktop':'evidence-mobile-passed'):pending?'evidence-mobile-humancheck':(desktop?'evidence-desktop-human-approved':'evidence-mobile-human-approved');
         const clone=li.cloneNode(true);
         let a=clone.querySelector('a');
         if(!a){
           a=document.createElement('a');a.className='tap-row check-row-link';
           while(clone.firstChild)a.appendChild(clone.firstChild);
           a.insertAdjacentHTML('beforeend','<span class="row-chevron" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 5 7 7-7 7"/></svg></span>');
           clone.appendChild(a);
         }
         a.setAttribute('href','evidence.html?s='+target);
         out.push({id:f.id,i,html:clone.outerHTML});
       });
     });
     return out;
   });
   for(const r of replacements){
     const start=html.indexOf('<article id="'+r.id+'"');
     if(start<0)throw new Error('Missing frame '+r.id);
     const end=html.indexOf('</article>',start);
     let frame=html.slice(start,end);
     const matches=[...frame.matchAll(/<li class="check [^"]*">[\s\S]*?<\/li>/g)];
     const m=matches[r.i];
     if(!m)throw new Error('Missing row '+r.id);
     frame=frame.slice(0,m.index)+r.html+frame.slice(m.index+m[0].length);
     html=html.slice(0,start)+frame+html.slice(end);
   }
   html=html.replaceAll('<a class="primary" href="https://github.com/example/busyboy/blob/main/README.md">Verify: Easy to follow</a>','<a class="primary ev-human-entry" href="evidence.html?s=evidence-mobile-humancheck">Verify: Easy to follow</a>');
   if(html.includes('<script>'+oldNav+'<\/script>'))html=html.replace('<script>'+oldNav+'<\/script>',()=>'<script>'+nav+'<\/script>');
   else if(!html.includes('<script>'+nav+'<\/script>'))throw new Error('Missing navigation script in '+name);
   fs.writeFileSync(file,html);
   await p.close();
 }
}

function fixture(kind){
 const st='<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box;margin:0;padding:0}body{width:600px;height:300px;overflow:hidden;font:18px Inter,sans-serif;background:#fff;color:#191919}.browser{height:38px;background:#eeeee9;display:flex;align-items:center;gap:7px;padding:0 15px}.dot{width:10px;height:10px;border-radius:50%;background:#c8c8c0}.url{margin-left:12px;background:#fff;border-radius:6px;padding:4px 14px;width:300px;font-size:13px;color:#555}.content{padding:36px 40px}h1{font-size:34px;line-height:1.12;letter-spacing:-.035em;margin-bottom:18px}p{color:#555;font-size:20px;line-height:28px}.row{display:flex;align-items:center;gap:12px;height:36px;font-size:21px;font-weight:500}.channel{color:#555;font-size:17px;margin-bottom:12px}</style>';
 if(kind==='failed')return st+'<div class="browser"><i class="dot"></i><i class="dot"></i><i class="dot"></i><span class="url">localhost:3000</span></div><div class="content" style="padding-top:30px"><svg width="40" height="40" viewBox="0 0 24 24"><circle cx="12" cy="12" r="12" fill="#cc3737"/><path d="m8.4 8.4 7.2 7.2m0-7.2-7.2 7.2" stroke="#fff" stroke-width="2.8" stroke-linecap="round"/></svg><h1 style="margin-top:14px">localhost refused to connect.</h1><p><code style="font-size:18px">ERR_CONNECTION_REFUSED</code></p></div>';
 return st+'<div class="content" style="padding-top:18px"><div class="channel"># test-channel</div><h1>Daily task summary</h1><div class="row" style="height:35px;color:#555;font-size:18px">Open tasks</div><div class="row"><span>•</span>Write setup guide</div><div class="row"><span>•</span>Update tests</div>'+(kind==='missing'?'':'<div class="row"><span>•</span>Review pull request</div>')+'</div>';
}

(async()=>{
 const b=await pw.chromium.launch();
 const ap=await b.newPage({viewport:{width:600,height:300},deviceScaleFactor:2});
 for(const k of ['home','docs']){await ap.setContent(wideFixture(k));await ap.evaluate(()=>document.fonts.ready);await ap.screenshot({path:path.join(dir,'step-session-assets','evidence-'+k+'.png')});}
 for(const k of ['failed','summary','missing']){
   await ap.setContent(fixture(k));await ap.evaluate(()=>document.fonts.ready);
   await ap.screenshot({path:path.join(dir,'step-session-assets','evidence-'+k+'.png')});
 }
 await ap.close();
 const allCSS=css+fs.readFileSync(path.join(dir,'contract.css'),'utf8')+fs.readFileSync(path.join(dir,'step-session.css'),'utf8')+fs.readFileSync(path.join(dir,'evidence.css'),'utf8');
 fs.writeFileSync(path.join(dir,'evidence.html'),'<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>BusyBoy — End state evidence</title><style>'+allCSS+'</style><body>'+screens.map(page).join('')+'<script>window.evidenceRunningIcon='+JSON.stringify(icon('running'))+';('+client.toString()+')();</scr'+'ipt></body></html>');
 await updateLinks(b);
 for(const s of screens){
   const p=await b.newPage({viewport:{width:s.desktop?1440:390,height:s.desktop?900:844},deviceScaleFactor:s.desktop?1:2});
   p.on('pageerror',e=>console.error('pageerror',s.id,e.message));
   await p.goto('file://'+path.join(dir,'evidence.html')+'?s='+s.id);
   await p.evaluate('document.fonts.ready.then(()=>Promise.all([...document.images].map(i=>i.decode().catch(()=>{}))))');
   const info=await p.evaluate(()=>{
     const f=document.querySelector('.visible'),m=f.querySelector('main');
     const end=(f.querySelector('.detail-action')||f.querySelector('footer')).getBoundingClientRect().top;
     const children=[...m.children].filter(e=>!e.hidden).map(e=>{const r=e.getBoundingClientRect();return [e.className||e.tagName,Math.round(r.top),Math.round(r.bottom)].join(':')});
     return {scroll:m.scrollHeight,client:m.clientHeight,end:Math.round(end),children};
   });
   console.log(s.id,JSON.stringify(info));
   if(['evidence-mobile-passed','evidence-mobile-failed','evidence-mobile-humancheck','evidence-mobile-passed-dark','evidence-desktop'].includes(s.id))await p.locator('#'+s.id).screenshot({path:path.join(dir,s.id+'.png')});
   await p.close();
 }
 const p=await b.newPage({viewport:{width:390,height:844},deviceScaleFactor:2});
 await p.goto('file://'+path.join(dir,'detail.html')+'?s=task-detail-mobile-humancheck');
 await p.evaluate(()=>document.fonts.ready);
 await p.locator('#task-detail-mobile-humancheck').screenshot({path:path.join(dir,'task-detail-mobile-humancheck.png')});
 await b.close();
})().catch(e=>{console.error(e);process.exit(1)});
