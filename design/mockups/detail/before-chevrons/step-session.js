
const fs=require('fs'),path=require('path'),vm=require('vm');
const dir=__dirname;
let pw;try{pw=require('playwright')}catch{pw=require('/home/box/.local/lib/node_modules/playwright')}
const prev=fs.readFileSync(path.join(dir,'../tasks-v9/detail.js'),'utf8');
const ctx={require,__dirname:dir};vm.createContext(ctx);
vm.runInContext(prev.slice(0,prev.indexOf('function task(s)'))+'\nthis.api={icon,shellFrame,pw,css};',ctx);
const {icon,shellFrame,css}=ctx.api;

function svg(body,size=18,width=2.6){
 return '<svg width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="'+width+'" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+body+'</svg>';
}
function statusIcon(type){
 const size=type==='running'?20:18;
 let body='';
 if(type==='done')body='<circle cx="9" cy="9" r="9" style="fill:var(--status-done)"/><path d="M5.1 9.1l2.6 2.6 5.3-5.5" stroke-width="2.2" style="stroke:var(--status-on-fill)"/>';
 if(type==='running')body='<circle cx="10" cy="10" r="8.25" stroke-width="2.5" style="stroke:var(--status-track)"/><path d="M10 1.75A8.25 8.25 0 0 1 17.87 12.84" stroke-width="3" style="stroke:var(--status-running)"/>';
 return '<svg class="status-icon status-'+type+'" width="'+size+'" height="'+size+'" viewBox="0 0 '+size+' '+size+'" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+body+'</svg>';
}
const I={
 terminal:svg('<rect x="2" y="3" width="20" height="18" rx="4" fill="currentColor" stroke="none"/><path d="m6.5 8.5 3.5 3.5-3.5 3.5M13 15h4" stroke="var(--bg)" stroke-width="2.3"/>',19),
 edit:svg('<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" fill="currentColor" stroke="none"/><path d="m9 15 1-3 5-5 2 2-5 5z" fill="var(--bg)" stroke="var(--bg)" stroke-width="1"/>',19),
 commit:svg('<circle cx="12" cy="12" r="5" fill="currentColor"/><path d="M2 12h5m10 0h5"/>',19,3),
 image:svg('<rect x="3" y="3" width="18" height="18" rx="4" fill="currentColor" stroke="none"/><circle cx="8.5" cy="8.5" r="2" fill="var(--bg)" stroke="none"/><path d="m6 17 4.5-5 3 3 2-2 3 4z" fill="var(--bg)" stroke="none"/>',19),
 file:svg('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" fill="currentColor" stroke="none"/><path d="M14 2v6h6M8 13h8m-8 4h8" stroke="var(--bg)" stroke-width="1.7"/>',19),
 laptop:svg('<rect x="4" y="4" width="16" height="12" rx="2"/><path d="M2 20h20"/>',17,2.4),
 cloud:svg('<path d="M7 19h11a4 4 0 0 0 .5-8A6.5 6.5 0 0 0 6 9.5 4.8 4.8 0 0 0 7 19z" fill="currentColor" stroke="none"/>',17),
 copy:svg('<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h3"/>',18,2.2),
 right:svg('<path d="m9 5 7 7-7 7"/>',16,2.6),
 close:svg('<path d="M6 6l12 12M18 6 6 18"/>',24,2.4),
 download:svg('<path d="M12 3v12m-5-5 5 5 5-5M4 20h16"/>',22,2.2)
};
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');

const artDir=path.join(dir,'step-session-assets');
fs.mkdirSync(artDir,{recursive:true});


function appPage(kind){
 const base='<!doctype html><meta charset="utf-8"><style>*{box-sizing:border-box;margin:0;padding:0}body{width:600px;height:400px;overflow:hidden;font:16px Inter,sans-serif;background:#fff;color:#191919}.browser{height:38px;background:#eeeee9;display:flex;align-items:center;gap:7px;padding:0 15px}.dot{width:10px;height:10px;border-radius:50%;background:#c8c8c0}.url{margin-left:12px;background:#fff;border-radius:6px;padding:4px 14px;width:300px;font-size:13px;color:#555}.layout{display:flex;height:362px}aside{width:145px;background:#f4f4ef;padding:25px 18px;font-weight:700;font-size:22px;color:#3154d5}aside div+div{font-size:16px;color:#555;font-weight:500;margin-top:23px}.content{flex:1;padding:28px 30px}h1{font-size:34px;line-height:1.12;letter-spacing:-.035em;margin-bottom:23px}.composer{background:#f1f1ed;border-radius:12px;padding:13px 14px;display:flex;align-items:center;justify-content:space-between;font-size:18px;color:#555;margin-bottom:23px}.send{width:28px;height:28px;border-radius:50%;background:#3154d5;color:#fff;display:flex;align-items:center;justify-content:center}.item{display:flex;align-items:center;gap:12px;height:43px;font-size:20px}.ok{display:inline-flex;align-items:center;justify-content:center;width:23px;height:23px;flex:none;border-radius:50%;background:#287344;color:white;font-size:14px;font-weight:800}pre{font:21px/1.6 "JetBrains Mono",monospace;background:#181818;color:#eee;padding:20px 22px;border-radius:12px}.green{color:#8bd4a5}.flow{display:flex;align-items:center;gap:10px;margin-top:65px}.node{flex:1;text-align:center;padding:22px 5px;border-radius:12px;background:#fff;font-size:20px;font-weight:650;color:#191919}.dark{background:#182650;color:#fff}.dark aside{background:#101c3d;color:#fff}.dark .composer{background:#fff;color:#191919}.dark .aside{}</style>';
 const item=(t)=>'<div class="item"><span class="ok">✓</span>'+t+'</div>';
 let body='';
 if(kind==='home')body='<h1>What should we<br>work on today?</h1><div class="composer">Describe a task…<span class="send">↑</span></div>'+item('Local server running')+item('Ready for your first task');
 if(kind==='tasks')body='<h1>Tasks</h1>'+item('Try local setup')+item('Write local setup guide')+item('Document installation')+item('Document running the app')+item('Verify setup');
 if(kind==='video')body='<h1>Your first task<br>is ready.</h1><div class="composer">Try local setup<span class="send">✓</span></div>'+item('Task created')+item('Task saved');
 if(kind==='docs')body='<h1>Run BusyBoy locally</h1><pre>npm ci\nnpm run dev</pre><div style="height:20px"></div>'+item('Open localhost:3000');
 if(kind==='terminal')body='<h1>Tests passed</h1><pre><span class="green">✓ starts dev server\n✓ serves localhost:3000\n✓ creates a task\n\n12 passed</span></pre>';
 if(kind==='diagram')return base+'<body style="background:#edf0fc;padding:55px 30px"><div style="font-size:18px;color:#3154d5;font-weight:700;margin-bottom:12px">BusyBoy</div><h1>Local development</h1><div class="flow"><div class="node">npm ci</div><div>→</div><div class="node" style="background:#3154d5;color:white;font-size:18px">npm run dev</div><div>→</div><div class="node" style="font-size:18px">localhost:3000</div></div></body>';
 return base+'<body class="'+(kind==='video'?'dark':'')+'"><div class="browser"><i class="dot"></i><i class="dot"></i><i class="dot"></i><span class="url">localhost:3000'+(kind==='docs'?'/docs':'')+'</span></div><div class="layout"><aside><div>BusyBoy</div><div style="color:'+(kind==='video'?'#dce2ff':'#555')+'">Chat</div><div>Tasks</div></aside><div class="content">'+body+'</div></div></body>';
}

const assets={
 home:{type:'image',name:'local-app.png',caption:'The app running on localhost:3000'},
 tasks:{type:'image',name:'task-created.png',caption:'A task created and saved locally'},
 video:{type:'video',name:'setup-walkthrough.mp4',caption:'Recording of the local setup'},
 terminal:{type:'image',name:'test-results.png',caption:'All 12 tests passed'},
 docs:{type:'image',name:'setup-guide.png',caption:'Preview of the updated setup guide'},
 diagram:{type:'image',name:'setup-flow.png',caption:'Diagram of the local development flow'}
};
const files={
 report:{name:'setup-report.md',size:'4 KB',body:'# Local setup verification\n\nRan on MacBook with a fresh clone.\n\n- npm ci: completed\n- npm run dev: ready on http://localhost:3000\n- npm test: 12 passed\n'},
 log:{name:'install-log.txt',size:'8 KB',body:'npm ci\nAdded 412 packages in 18s\nExit code 0\n'},
 diff:{name:'docs-preview.md',size:'3 KB',body:'# Run BusyBoy locally\n\n1. Run npm ci\n2. Run npm run dev\n3. Open http://localhost:3000\n'}
};

function viewerUrl(key,group){return 'step-session.html?s=viewer-'+group+'&amp;a='+key;}
function thumb(key,group,selected=false){
 const a=assets[key];
 return '<a class="thumb'+(selected?' selected':'')+'" href="'+viewerUrl(key,group)+'" aria-label="Open '+a.name+'" title="'+a.name+'"><img src="step-session-assets/'+key+'.png" alt="'+esc(a.caption)+'">'+(a.type==='video'?'<span class="play"><svg viewBox="0 0 32 32"><circle cx="16" cy="16" r="16" fill="rgba(0,0,0,.65)"/><path d="M13 10l10 6-10 6z" fill="#fff"/></svg></span><span class="video-time">0:24</span>':'')+'</a>';
}
function say(t){return '<p class="thread-message">'+esc(t)+'</p>';}
function cmd(c,summary,output,running=false){
 return '<details class="cmd"><summary><div class="thread-line"><span class="ti">'+I.terminal+'</span><code class="thread-text">'+esc(c)+'</code><span class="chev">'+I.right+'</span></div><div class="cmd-output"><svg width="12" height="12" viewBox="0 0 18 18" fill="none"><path d="M4 9.5l3.2 3.2L14 5.5" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg><span>'+esc(summary)+'</span></div></summary><pre>'+esc(output)+'</pre></details>';
}
function edits(list){
 return '<div class="edits">'+list.map((e,i)=>'<a class="edit-row'+(i===0?' first':'')+'" href="#commit">'+(i===0?'<span class="ti">'+I.edit+'</span>':'')+'<code>'+esc(e[0])+'</code><span class="diff-mini"><span class="plus">+'+e[1]+'</span><span class="minus">−'+e[2]+'</span></span></a>').join('')+'</div>';
}
function media(keys,group){
 return '<div class="thread-media"><span class="ti">'+I.image+'</span><div class="media-list">'+keys.map(k=>thumb(k,group)).join('')+'</div></div>';
}
function file(k){
 const f=files[k];
 const ext=k==='log'?'txt':'md';
 return '<a class="file-row" href="step-session-assets/'+f.name+'"><span class="ti">'+I.file+'</span><span class="file-name">'+f.name+'</span><span class="file-size">'+f.size+'</span></a>';
}
function commit(sha,msg){
 return '<div class="thread-line commit" id="commit"><span class="ti">'+I.commit+'</span><a href="https://github.com/example/busyboy/commit/'+sha+'"><code>'+sha+'</code></a><span class="commit-message">'+esc(msg)+'</span></div>';
}
const data={
 local:{
  title:'Verify setup on a clean machine',local:true,where:'Ran on MacBook · Claude Code',
  time:'Started 01:18 · 5 min',session:'8f3a2c91-6b4e',
  media:['home','tasks','video','terminal'],file:'report'
 },
 cloud:{
  title:'Document installation',local:false,where:'Ran in cloud sandbox · Codex',
  time:'Started 01:06 · 4 min',
  media:['docs','diagram','video','terminal'],file:'log'
 },
 running:{
  title:'Document running the app',local:true,running:true,where:'Ran on MacBook · Claude Code',
  time:'Started 01:32 · 3 min so far',session:'3c7d9e20-a815',
  media:['docs','home','video','tasks'],file:'diff'
 }
};
data.running.where='Running on MacBook · Claude Code';

function thread(g){
 if(g==='local')return [
  say('Following the guide on a fresh clone.'),
  cmd('npm ci && npm run dev','Ready on http://localhost:3000','Added 412 packages in 18s\n> busyboy@0.1.0 dev\n> next dev\n\nReady in 1.2s\nLocal: http://localhost:3000'),
  cmd('npm test','12 tests passed · exit 0','PASS installs dependencies\nPASS starts dev server\nPASS serves localhost:3000\nPASS creates a task\nPASS saves a task\n\nTests: 12 passed, 12 total'),
  edits([['README.md',4,2]]),
  media(['home','video'],g),
  file('report'),
  say('The app runs locally. Creating a task worked, too.'),
  commit('a81f3d2','Clarify local setup instructions')
 ].join('');
 if(g==='cloud')return [
  say('Checking installation in a clean environment.'),
  cmd('npm ci','412 packages installed · exit 0','Added 412 packages in 18s\nAudited 413 packages\nFound 0 vulnerabilities'),
  edits([['README.md',18,4],['CONTRIBUTING.md',12,3]]),
  media(['docs','diagram'],g),
  file('log'),
  cmd('npm run docs:check','All documentation links are valid','Checking README.md\nChecking CONTRIBUTING.md\nChecked 24 links\n0 errors'),
  say('Installation docs are ready.'),
  commit('6c2e91b','Document project installation')
 ].join('');
 return [
  say('Checking the development server.'),
  cmd('npm run dev','Ready on http://localhost:3000','> busyboy@0.1.0 dev\n> next dev\n\nReady in 1.2s\nLocal: http://localhost:3000'),
  edits([['README.md',14,3],['docs/development.md',9,1]]),
  media(['docs','home','video'],g),
  file('diff'),
  commit('b42d807','Document running the app'),
  say('Now checking the updated guide.'),
   '<div class="live" role="status"><span class="ti">'+statusIcon('running')+'</span><span>Working…</span></div>'
 ].join('');
}
function gallery(g){
 const d=data[g],f=files[d.file];
 return '<section class="artifacts"><div class="artifacts-heading"><h2>Artifacts</h2><a class="heading-file" href="step-session-assets/'+f.name+'">'+I.file+'<span>'+f.name+'</span><span class="file-size">'+f.size+'</span></a></div><div class="artifact-strip">'+d.media.map(k=>thumb(k,g)).join('')+'</div></section>';
}
function session(s){
 const d=data[s.group];
 let header='<header class="session-header"><h1><span class="session-title-icon" role="img" aria-label="'+(d.running?'In progress':'Done')+'">'+statusIcon(d.running?'running':'done')+'</span><span>'+d.title+'</span></h1><div class="session-meta"><div class="session-location">'+d.where+'</div><div class="session-time">'+d.time+'</div></div>';
 if(d.local){
  const resume='claude --resume '+d.session;
  header+='<div class="session-resume"><button class="resume" data-copy="'+resume+'" aria-label="Copy resume command"><code>'+resume+'</code><span class="resume-copy">'+I.copy+'<span>Copy</span></span></button></div>';
 }
 header+='</header>';
 const content=header+'<section class="session-thread" aria-label="Session">'+thread(s.group)+'</section>'+gallery(s.group);
 let out=shellFrame(s,'',content).replace('<h1></h1>','').replace('<main class="main">','<main class="main task-main redesigned session-main">');
 const back=d.running?'task-detail-mobile-running':'task-detail-mobile-needsyou';
 out=out.replace('<a class="back" href="#" aria-label="Back to Tasks">','<a class="back" href="step-session.html?s=flow-'+(d.running?'running':'done')+'" aria-label="Back to task">');
 return out;
}
function viewer(g){
 const d=data[g],key=d.media[0],a=assets[key],f=files[d.file];
 const back=g==='local'?'step-session-mobile-local':g==='cloud'?'step-session-mobile-cloud':'step-session-mobile-running';
 return '<article id="viewer-'+g+'" class="frame detail mobile viewer-frame"><div class="statusbar"></div><header class="viewer-top"><a href="step-session.html?s='+back+'" aria-label="Close">'+I.close+'</a><div class="viewer-name">'+a.name+'</div><a href="step-session-assets/'+key+'.png" download aria-label="Download">'+I.download+'</a></header><div class="viewer-stage"><div class="viewer-full"><img src="step-session-assets/'+key+'.png" alt="'+esc(a.caption)+'"><p class="viewer-caption">'+a.caption+'</p></div></div><div class="viewer-bottom"><div class="viewer-gallery-title">Artifacts</div><div class="viewer-strip">'+d.media.map((k,i)=>'<div class="viewer-item">'+thumb(k,g,i===0)+'<span>'+assets[k].name+'</span></div>').join('')+'</div><a class="viewer-file" href="step-session-assets/'+f.name+'">'+I.file+'<span>'+f.name+'</span><span class="file-size">'+f.size+'</span></a></div><div class="viewer-home"><div></div></div></article>';
}
const screens=[
 {id:'step-session-mobile-local',group:'local'},
 {id:'step-session-mobile-cloud',group:'cloud'},
 {id:'step-session-mobile-running',group:'running'},
 {id:'step-session-mobile-running-dark',group:'running',dark:true},
 {id:'step-session-desktop',group:'local',desktop:true}
];

function extractFrame(html,id){
 const start=html.indexOf('<article id="'+id+'"');
 if(start<0)throw new Error('Missing '+id);
 return html.slice(start,html.indexOf('</article>',start)+10);
}
function linkedDetail(html,id,newId){
 let out=extractFrame(html,id).replace('id="'+id+'"','id="'+newId+'"');
 const map={
  'Document installation':'step-session-mobile-cloud',
  'Document running the app':'step-session-mobile-running',
  'Verify setup on a clean machine':'step-session-mobile-local'
 };
 const start=out.indexOf('<section class="contract plan">');
 const end=out.indexOf('</section>',start);
 let plan=out.slice(start,end);
 const parts=plan.split('<li ');
 for(let i=1;i<parts.length;i++){
   const openEnd=parts[i].indexOf('>');
   const close=parts[i].indexOf('</li>');
   const attrs=parts[i].slice(0,openEnd);
   const inner=parts[i].slice(openEnd+1,close);
   if(attrs.includes('todo'))continue;
   let target=map['Document installation'];
   for(const [name,dest] of Object.entries(map))if(inner.includes(name))target=dest;
   if(newId==='flow-desktop')target='step-session-desktop';
   parts[i]=parts[i].slice(0,openEnd+1)+'<a class="step-session-link" href="step-session.html?s='+target+'">'+inner+'</a>'+parts[i].slice(close);
 }
 plan=parts.join('<li ');
 out=out.slice(0,start)+plan+out.slice(end);
 let n=0;
 out=out.replace(/href="#evidence-[0-9]+"/g,()=>{
   n++;
   return 'href="step-session.html?s=viewer-local&amp;a='+(n===1?'home':'tasks')+'"';
 });
 return out;
}

const detail=fs.readFileSync(path.join(dir,'detail.html'),'utf8');
for(const f of Object.values(files))fs.writeFileSync(path.join(artDir,f.name),f.body);

const linkCSS='.detail.detail.detail .redesigned .plan li .step-session-link{display:flex;align-items:center;gap:12px;width:100%;height:100%;color:inherit;text-decoration:none;cursor:pointer}';
const scripts=[
"document.querySelectorAll('[data-copy]').forEach(b=>b.addEventListener('click',async()=>{",
" const text=b.dataset.copy;",
" try{await navigator.clipboard.writeText(text);}catch(e){const t=document.createElement('textarea');t.value=text;b.closest('.frame').appendChild(t);t.select();document.execCommand('copy');t.remove();}",
" b.querySelector('.resume-copy span').textContent='Copied';",
"}));",
"const params=new URLSearchParams(location.search);",
"const q=params.get('s');",
"if(q){document.body.classList.add('capture');document.getElementById(q).classList.add('visible');}",
"function displayArtifact(frame,key){",
" const a=window.mockAssets[key];if(!a)return;",
" frame.querySelector('.viewer-name').textContent=a.name;",
" const im=frame.querySelector('.viewer-stage img');im.src='step-session-assets/'+key+'.png';im.alt=a.caption;",
" frame.querySelector('.viewer-caption').textContent=a.caption;",
" const dl=frame.querySelector('[download]');dl.href=im.src;",
" frame.querySelectorAll('.viewer-strip .thumb').forEach(t=>t.classList.toggle('selected',t.getAttribute('href').endsWith('a='+key)));",
"}",
"const initial=params.get('a');",
"if(q&&initial)displayArtifact(document.getElementById(q),initial);",
"document.querySelectorAll('.viewer-strip .thumb').forEach(t=>t.addEventListener('click',e=>{",
" e.preventDefault();displayArtifact(t.closest('.frame'),t.getAttribute('href').split('a=')[1]);",
"}));"
].join(String.fromCharCode(10));

const appPages=screens.map(session);
const first=appPages[0];
const statusOnly=first.slice(first.indexOf('<div class="statusbar">'),first.indexOf('<header class="top">'));
const viewers=Object.keys(data).map(g=>{
 const v=viewer(g);
 const a=v.indexOf('<div class="statusbar">'),z=v.indexOf('<header class="viewer-top">');
 return v.slice(0,a)+statusOnly+v.slice(z);
});
const flows=[
 linkedDetail(detail,'task-detail-mobile-needsyou','flow-done'),
 linkedDetail(detail,'task-detail-mobile-running','flow-running'),
 linkedDetail(detail,'task-detail-desktop','flow-desktop')
];
const allCSS=css+fs.readFileSync(path.join(dir,'contract.css'),'utf8')+fs.readFileSync(path.join(dir,'step-session.css'),'utf8')+linkCSS;
fs.writeFileSync(path.join(dir,'step-session.html'),'<!doctype html><html lang="en"><meta charset="utf-8"><title>BusyBoy — Step session</title><style>'+allCSS+'</style><body>'+appPages.join('')+viewers.join('')+flows.join('')+'<script>window.mockAssets='+JSON.stringify(assets)+';'+scripts+'</scr'+'ipt></body></html>');


(async()=>{
 const b=await pw.chromium.launch();
 const ap=await b.newPage({viewport:{width:600,height:400},deviceScaleFactor:2});
 for(const k of Object.keys(assets)){
   await ap.setContent(appPage(k));await ap.evaluate('document.fonts.ready');
   await ap.screenshot({path:path.join(artDir,k+'.png')});
 }
 await ap.close();
 const all=[...screens,{id:'viewer-local',out:'step-session-artifacts-mobile'},{id:'flow-done',out:''}];
 const inspect=[
 "(()=>{",
 "const f=document.querySelector('.visible'),m=f.querySelector('main');",
 "if(!m)return {viewer:true};",
 "const bottom=f.querySelector('footer').getBoundingClientRect().top;",
 "const issues=[];",
 "for(const e of m.querySelectorAll('*')){",
 " const r=e.getBoundingClientRect();if(!r.width||!r.height)continue;",
 " if(r.bottom>bottom+1)issues.push('below: '+e.className+' '+e.textContent.slice(0,60));",
 " if(e.scrollWidth>e.clientWidth+2 && getComputedStyle(e).overflowX!=='hidden')issues.push('wide: '+e.className+' '+e.textContent.slice(0,60));",
 "}",
 "const last=m.lastElementChild.getBoundingClientRect();",
 "return {scroll:m.scrollHeight,client:m.clientHeight,remaining:Math.round(bottom-last.bottom),issues:[...new Set(issues)].slice(0,12),sections:[...m.children].map(e=>Math.round(e.getBoundingClientRect().height)),links:f.querySelectorAll('.step-session-link').length,evidence:[...f.querySelectorAll('.check-row-link')].map(a=>a.getAttribute('href'))};",
 "})()"
 ].join(String.fromCharCode(10));
 for(const s of all){
  const p=await b.newPage({viewport:{width:s.desktop?1440:390,height:s.desktop?900:844},deviceScaleFactor:s.desktop?1:2});
  await p.goto('file://'+path.join(dir,'step-session.html')+'?s='+s.id);
  await p.evaluate('document.fonts.ready.then(()=>Promise.all([...document.images].map(i=>i.decode().catch(()=>{}))))');
  console.log(s.id,JSON.stringify(await p.evaluate(inspect)));
  if(s.out!=='')await p.locator('#'+s.id).screenshot({path:path.join(dir,(s.out||s.id)+'.png')});
  if(s.id==='flow-done'){
    const row=p.locator('#'+s.id+' .step-session-link').filter({hasText:'Verify setup on a clean machine'});
    fs.writeFileSync('/tmp/step-flow-pos.json',JSON.stringify(await row.boundingBox()));
    await p.locator('#'+s.id).screenshot({path:'/tmp/step-flow-detail.png'});
    await row.click();
    console.log('flow click',p.url());
    await p.goto('file://'+path.join(dir,'step-session.html')+'?s=flow-done');
    await p.locator('.visible .check-row-link').first().click();
    console.log('evidence click',p.url());
  }
  await p.close();
 }
 await b.close();
})().catch(e=>{console.error(e);process.exit(1)});
