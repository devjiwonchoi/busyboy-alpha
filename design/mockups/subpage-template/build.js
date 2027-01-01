const fs=require('fs'),path=require('path');
let pw;try{pw=require('playwright');}catch(e){pw=require('/home/box/.local/lib/node_modules/playwright');}
const dir=__dirname,src=path.join(dir,'../tasks-v12');
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const asset=n=>'../tasks-v12/step-session-assets/'+n;
const pageLink=id=>'index.html?s='+id;
const detailLink='../tasks-v12/detail.html?s=task-detail-mobile-running';

let uid=0;
const glyphs={
 terminal:['<rect x="1.5" y="2.5" width="21" height="19" rx="4"/>','<path d="m6.5 8.5 3.5 3.5-3.5 3.5M13 15.5h4.5" stroke-width="2.5"/>'],
 file:['<path d="M14 1.5H6A3 3 0 0 0 3 4.5v15a3 3 0 0 0 3 3h12a3 3 0 0 0 3-3V8.5z"/>','<path d="M14 2v6.5h6.5M8 13h8m-8 4h6" stroke-width="2"/>'],
 edit:['<path d="M14 1.5H6A3 3 0 0 0 3 4.5v15a3 3 0 0 0 3 3h12a3 3 0 0 0 3-3V8.5z"/>','<path d="m8 16 1-3.5 6-6 2.5 2.5-6 6z" fill="#000" stroke-width="1"/>'],
 image:['<rect x="1.5" y="2.5" width="21" height="19" rx="4"/>','<circle cx="8" cy="8.5" r="2" fill="#000" stroke="none"/><path d="m5.5 17 4.5-5 3 3 2.5-2.5 3.5 4.5z" fill="#000" stroke-width="1"/>'],
 commit:['<circle cx="12" cy="12" r="6.5"/><path d="M1 10.3h22v3.4H1z"/>','<circle cx="12" cy="12" r="2.7" fill="#000" stroke="none"/>'],
 done:['<circle cx="12" cy="12" r="11.5"/>','<path d="m6.8 12.1 3.5 3.5 7.1-7.3" stroke-width="2.8"/>'],
 failed:['<circle cx="12" cy="12" r="11.5"/>','<path d="m8.4 8.4 7.2 7.2m0-7.2-7.2 7.2" stroke-width="2.8"/>'],
 needs:['<circle cx="12" cy="12" r="11.5"/>','<circle cx="12" cy="8.5" r="3" fill="#000" stroke="none"/><path d="M6.5 18.2c.5-5 10.5-5 11 0z" fill="#000" stroke-width="1.5"/>'],
 copy:['<rect x="7" y="7" width="15" height="15" rx="3"/><path d="M4.5 2h10A2.5 2.5 0 0 1 17 4.5V5H7a2.7 2.7 0 0 0-2.7 2.7V17h-.3A2.5 2.5 0 0 1 1.5 14.5v-10A2.5 2.5 0 0 1 4.5 2z"/>',''],
 web:['<circle cx="12" cy="12" r="11"/>','<path d="M2 9h20M2 15h20M12 1c-5.5 6-5.5 16 0 22M12 1c5.5 6 5.5 16 0 22" stroke-width="1.8"/>'],
 summary:['<path d="M5 2h14a3.5 3.5 0 0 1 3.5 3.5v10A3.5 3.5 0 0 1 19 19h-7l-6 4v-4H5a3.5 3.5 0 0 1-3.5-3.5v-10A3.5 3.5 0 0 1 5 2z"/>','<path d="M7 8h10M7 13h7" stroke-width="2.2"/>']
};
let chevron='',spinner='';
function icon(name){
 if(name==='running')return spinner;
 const id='icon-mask-'+(++uid);
 const [shape,cut]=glyphs[name];
 return '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><defs><mask id="'+id+'" maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24"><rect width="24" height="24" fill="#fff"/><g fill="none" stroke="#000" stroke-linecap="round" stroke-linejoin="round">'+cut+'</g></mask></defs><g mask="url(#'+id+')">'+shape+'</g></svg>';
}

// The single row component used by every section on every subpage.
function row(name,text,o={}){
 const tone=o.tone||(['done','failed','needs'].includes(name)?name:'');
 const copy=o.copy;
 const interactive=Boolean(o.href||copy);
 const tag=copy?'button':o.href?'a':'div';
 const classes=['subpage-row',o.href?'tap-row':'',interactive?'interactive':'',o.pressed?'is-pressed':''].filter(Boolean).join(' ');
 let attrs='';
 if(copy)attrs=' type="button" data-copy="'+esc(copy)+'" aria-label="Copy resume command: '+esc(copy)+'"';
 else if(o.href)attrs=' href="'+esc(o.href)+'"';
 const right=copy
   ? '<span class="subpage-copy" aria-hidden="true">'+icon('copy')+'</span>'
   : o.href?'<span class="row-chevron" aria-hidden="true">'+chevron+'</span>':'';
 return '<li class="'+(name==='running'?'current':'todo')+'"><'+tag+' class="'+classes+'"'+attrs+'>'+
   '<span class="plan-mark'+(tone?' tone-'+tone:'')+(name==='running'?' spinning':'')+'">'+icon(name)+'</span>'+
   '<span class="subpage-text'+(o.error?' error':'')+'">'+esc(text)+'</span>'+right+
   '</'+tag+'></li>';

}

const localSession=pageLink('session-local-mobile');
const runningSession=pageLink('session-running-mobile');

function evidenceScreen(kind){
 const common={kind:'evidence',back:detailLink};
 if(kind==='passed')return {...common,id:'evidence-passed-mobile',
   title:'It should run the app locally.',status:'passed',statusWord:'Passed',time:'01:31',
   sections:[
    ['How it was checked',[
      row('terminal','Started the app with pnpm dev'),
      row('web','Opened localhost:3000'),
      row('done','Checked that the home page loaded')
    ]],
    ['Evidence',[
      row('image','Screenshot: local-app.png',{href:asset('evidence-home.png')}),
      row('file','Test log',{href:pageLink('content-test-log')}),
      row('done','Starts development server'),
      row('done','Serves localhost:3000'),
      row('done','Shows home page'),
      row('done','Creates and saves a task')
    ]],
    ['Session',[row('terminal','Verify setup on a clean machine',{href:localSession})]]
   ]};
 if(kind==='failed')return {...common,id:'evidence-failed-mobile',
   title:'It should run the app locally.',status:'failed',statusWord:'Failed',time:'01:31',
   action:'Retry check',
   sections:[
    ['How it was checked',[
      row('terminal','Started the app with pnpm dev'),
      row('web','Opened localhost:3000')
    ]],
    ['Evidence',[
      row('image','Screenshot: failed-start.png',{href:asset('evidence-failed.png')}),
      row('file','Server log',{href:pageLink('content-server-log')}),
      row('failed','The home page didn’t load.',{error:true}),
      row('failed','Error: port 3000 is in use',{error:true}),
      row('failed','GET localhost:3000: ERR_CONNECTION_REFUSED',{error:true}),
      row('failed','Process exited with code 1',{error:true})
    ]],
    ['Session',[row('terminal','Verify setup on a clean machine',{href:localSession})]]
   ]};
 return {...common,id:'evidence-humancheck-mobile',
   title:'It should be easy to follow.',status:'needs',statusWord:'Needs you',time:'Requested 01:33',
   action:'Verify',
   sections:[
    ['How it was checked',[
      row('file','Read the updated setup guide.'),
      row('needs','See if a new contributor can follow it.',{tone:''})
    ]],
    ['Evidence',[
      row('image','Screenshot: setup-guide.png',{href:asset('evidence-docs.png')}),
      row('file','Updated development guide',{href:asset('docs-preview.md')})
    ]],
    ['Session',[row('terminal','Verify setup on a clean machine',{href:localSession})]]
   ]};
}

function uniqueArtifacts(items){
 const seen=new Set();
 return items.filter(x=>{if(seen.has(x[1]))return false;seen.add(x[1]);return true;})
   .map(x=>row(x[0],x[1],{href:x[2]}));
}

function sessionScreen(running,dark=false){
 const command='claude --resume '+(running?'3c7d9e20-a815':'8f3a2c91-6b4e');
 const artifacts=running?[
   ['image','docs-running.png',asset('docs.png')],
   ['image','local-app.png',asset('home.png')],
   ['file','docs-preview.md',asset('docs-preview.md')]
 ]:[
   ['image','local-app.png',asset('evidence-home.png')],
   ['file','setup-report.md',asset('setup-report.md')]
 ];
 return {
   id:running?'session-running-mobile':dark?'session-local-dark-mobile':'session-local-mobile',
   kind:'session',dark,back:detailLink,
   title:running?'Document running the app':'Verify setup on a clean machine',
   status:running?'running':'done',statusWord:running?'Running':'Done',
   time:running?'01:32':'01:31',runner:'MacBook',agent:'Claude Code',
   sections:[
    ['Summary',[row(running?'running':'summary',running?'Updating the app startup guide.':'The app runs on a fresh clone.')]],
    ['Activity',running?[
      row('terminal','npm run dev',{href:pageLink('content-command-dev')}),
      row('edit','Edited README.md',{href:pageLink('content-file-readme')}),
      row('edit','Edited docs/development.md',{href:pageLink('content-file-development')}),
      row('commit','b42d807 · Document running the app',{href:pageLink('content-commit-running')}),
      row('running','Checking the updated guide')
    ]:[
      row('terminal','npm ci && npm run dev',{href:pageLink('content-command-start')}),
      row('terminal','npm test',{href:pageLink('content-command-test')}),
      row('edit','Edited README.md',{href:pageLink('content-file-readme')}),
      row('commit','a81f3d2 · Clarify local setup',{href:pageLink('content-commit-local')})
    ]],
    ['Artifacts',uniqueArtifacts(artifacts)],
    ['Resume',[row('terminal',command,{copy:command})]]
   ]
 };
}

// Content destinations use the same template and row component.
const contents={
 'content-test-log':['Test log','passed','Passed',[['done','Starts development server'],['done','Serves localhost:3000'],['done','Shows home page'],['done','Creates and saves a task']]],
 'content-server-log':['Server log','failed','Failed',[['terminal','pnpm dev'],['terminal','Starting development server…'],['failed','Error: port 3000 is in use'],['failed','Process exited with code 1']]],
 'content-command-dev':['npm run dev','done','Done',[['summary','Ready on http://localhost:3000']]],
 'content-command-start':['npm ci && npm run dev','done','Done',[['done','Added 412 packages'],['done','Ready on http://localhost:3000']]],
 'content-command-test':['npm test','done','Done',[['done','All tests passed'],['terminal','Process exited with code 0']]],
 'content-file-readme':['README.md','done','Done',[['edit','Updated local setup instructions']]],
 'content-file-development':['docs/development.md','done','Done',[['edit','Updated instructions for running the app']]],
 'content-commit-local':['Clarify local setup','done','Done',[['commit','a81f3d2'],['edit','README.md']]],
 'content-commit-running':['Document running the app','done','Done',[['commit','b42d807'],['edit','README.md'],['edit','docs/development.md']]]
};


const links=['../tasks-v12/tasks.css','../tasks-v12/detail.css','../tasks-v12/contract.css','subpage.css']
 .map(h=>'<link rel="stylesheet" href="'+h+'">').join('');
const doc=(title,body,extra='')=>'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+esc(title)+' — example data</title>'+links+extra+'</head><body class="gallery">'+body+'</body></html>';

module.exports={dir,src,pw,doc,esc};

async function generate(b){
 const p=await b.newPage({viewport:{width:390,height:844},deviceScaleFactor:2});
 await p.goto('file://'+path.join(src,'detail.html')+'?s=task-detail-mobile-running');
 const base=await p.evaluate(()=>{
   const f=document.getElementById('task-detail-mobile-running');
   const h=document.getElementById('task-detail-mobile-humancheck');
   return {
     base:f.outerHTML,human:h.outerHTML,baseCSS:document.querySelector('style').textContent,
     chevron:f.querySelector('.row-chevron svg').outerHTML,
     spinner:f.querySelector('.plan .status-running').outerHTML
   };
 });
 await p.close();
 const sharedCSS=['tasks.css','detail.css','contract.css'].map(f=>fs.readFileSync(path.join(src,f),'utf8')).join('');
 if(base.baseCSS!==sharedCSS)throw new Error('Shared CSS files differ from detail.html');
 chevron=base.chevron;spinner=base.spinner;

 const screens=[evidenceScreen('passed'),evidenceScreen('failed'),evidenceScreen('human'),sessionScreen(false),sessionScreen(true),sessionScreen(false,true)];
 const secondary=Object.entries(contents).map(([id,[title,status,statusWord,items]])=>{
   const back=id==='content-server-log'?'evidence-failed-mobile':id==='content-test-log'?'evidence-passed-mobile':
     ['content-command-dev','content-file-development','content-commit-running'].includes(id)?'session-running-mobile':'session-local-mobile';
   return {id,kind:'content',back:pageLink(back),title,status,statusWord,time:'01:31',
     sections:[['Details',items.map(([n,t])=>row(n,t,{error:n==='failed'}))]]};
 });

 function renderPage(s){
   let f=base.base.replace('id="task-detail-mobile-running"','id="'+s.id+'"')
     .replace('class="frame detail mobile visible"','class="frame detail mobile subpage'+(s.dark?' dark':'')+'"');
   f=f.replace(/<a class="back"[\s\S]*?<\/a>/,m=>m.replace('href="#"','href="'+esc(s.back)+'"').replace('Back to Tasks','Back'));
   const meta=[s.time,s.runner,s.agent].filter(Boolean).join(' · ');
   const statusTone=s.status==='passed'?'done':s.status;
   const status='<div class="subpage-status" data-slot="status" data-status="'+s.status+'">'+
     '<span class="plan-mark'+(statusTone==='running'?' spinning':' tone-'+statusTone)+'">'+icon(statusTone)+'</span>'+
     '<span class="subpage-status-text"><span class="status-word">'+esc(s.statusWord)+'</span><span class="status-meta">· '+esc(meta)+'</span></span></div>';
   const body='<header class="task-header"><h1 data-slot="title">'+esc(s.title)+'</h1>'+status+'</header>'+
     s.sections.map(([title,rows])=>'<section class="contract plan" data-slot="section"><h2>'+esc(title)+'</h2><ol>'+rows.join('')+'</ol></section>').join('');
   f=f.replace(/<main\b([^>]*)>[\s\S]*?<\/main>/,(_,attrs)=>'<main'+attrs+'>'+body+'</main>');
   if(s.action){
     const action=base.human.match(/<div class="detail-action">[\s\S]*?<\/div><\/div>/)[0]
       .replace(/<a class="primary ev-human-entry"[\s\S]*?<\/a>/,
       '<button type="button" class="primary" data-action="'+esc(s.action)+'">'+esc(s.action)+'</button>');
     f=f.replace('<footer class="bottom">',action+'<footer class="bottom">');
   }
   return f;
 }
 const frames=screens.concat(secondary).map(renderPage).join('\n');
 fs.writeFileSync(path.join(dir,'index.html'),doc('BusyBoy — task subpages',frames+'<div id="live-status" class="live-status" role="status" aria-live="polite"></div><script src="subpage.js"><\/script>'));
 return {screens,base};
}
async function main(){
 const b=await pw.chromium.launch();
 try{
   const {screens,base}=await generate(b);
   for(const s of screens){
     const pg=await b.newPage({viewport:{width:390,height:844},deviceScaleFactor:2});
     const errors=[];
     pg.on('pageerror',e=>errors.push(e.message));
     pg.on('requestfailed',r=>errors.push('request failed '+r.url()));
     await pg.goto('file://'+path.join(dir,'index.html')+'?s='+s.id);
     await pg.evaluate(()=>document.fonts.ready);
     const info=await pg.evaluate(()=>{
       const f=document.querySelector('.frame.visible'),m=f.querySelector('main');
       const rect=e=>{const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(v=>Math.round(v*10)/10)};
       const issues=[];
       const mr=m.getBoundingClientRect();
       const walker=document.createTreeWalker(m,NodeFilter.SHOW_TEXT);
       while(walker.nextNode()){
         const n=walker.currentNode;
         if(!n.textContent.trim())continue;
         const range=document.createRange();range.selectNodeContents(n);
         for(const r of range.getClientRects()){
           if(r.left<mr.left+23||r.right>mr.right-23||r.top<mr.top-2||r.bottom>mr.bottom+.5)
             issues.push('text outside main: '+n.textContent.trim()+' '+JSON.stringify([r.x,r.y,r.width,r.height]));
         }
       }
       for(const row of f.querySelectorAll('.subpage-row')){
         const rr=row.getBoundingClientRect();
         for(const child of row.children){
           const r=child.getBoundingClientRect();
           if(r.left<rr.left-.5||r.right>rr.right+.5||r.top<rr.top-.5||r.bottom>rr.bottom+.5)
             issues.push('row content clipped: '+row.textContent);
         }
       }
       if(m.scrollHeight>m.clientHeight+1)issues.push('main scrolls '+m.scrollHeight+' > '+m.clientHeight);
       const style=sel=>{const e=f.querySelector(sel);const c=getComputedStyle(e);return [c.fontSize,c.fontWeight,c.lineHeight].join(' / ')};
       const wrapped=[...f.querySelectorAll('.subpage-row')].filter(e=>e.getBoundingClientRect().height>31).map(e=>e.textContent);
       return {lastBottom:Math.round(m.lastElementChild.getBoundingClientRect().bottom),mainBottom:Math.round(mr.bottom),title:rect(f.querySelector('h1')),status:rect(f.querySelector('.subpage-status')),h1:style('h1'),h2:style('h2'),actions:f.querySelectorAll('.detail-action').length,wrapped,issues};
     });
     await pg.locator('#'+s.id).screenshot({path:path.join(dir,s.id+'.png')});
     console.log(s.id,JSON.stringify({...info,errors}));
     await pg.close();
   }
   if(fs.existsSync(path.join(dir,'template.js')))await require('./template.js')(b,base);
 }finally{await b.close();}
}
module.exports.generate=generate;
if(require.main===module)main().catch(e=>{console.error(e);process.exit(1)});
