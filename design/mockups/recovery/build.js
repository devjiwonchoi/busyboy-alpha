
const fs=require('fs'),path=require('path'),vm=require('vm');
const dir=__dirname,root=path.dirname(dir),v12=path.join(root,'tasks-v12');
let pw;try{pw=require('playwright')}catch{pw=require('/home/box/.local/lib/node_modules/playwright')}
const read=p=>fs.readFileSync(path.join(root,p),'utf8');
const extract=(html,id)=>{const a=html.indexOf('<article id="'+id+'"');if(a<0)throw Error('Missing '+id);return html.slice(a,html.indexOf('</article>',a)+10);};
const style=html=>html.slice(html.indexOf('<style>')+7,html.indexOf('</style>'));
const detailHtml=read('tasks-v12/detail.html');
const alignHtml=read('tasks-v12/align.html');
const source=read('tasks-v12/detail.js');

function icon(type){
 const size=type==='running'?20:18;let b='';
 if(type==='failed')b='<circle cx="9" cy="9" r="9" style="fill:var(--status-failed)"/><path d="M6.3 6.3l5.4 5.4m0-5.4l-5.4 5.4" stroke-width="2.2" style="stroke:var(--status-on-fill)"/>';
 if(type==='running')b='<circle cx="10" cy="10" r="8.25" stroke-width="2.5" style="stroke:var(--status-track)"/><path d="M10 1.75A8.25 8.25 0 0 1 17.87 12.84" stroke-width="3" style="stroke:var(--status-running)"/>';
 if(type==='needs')b='<circle cx="9" cy="9" r="9" style="fill:var(--status-stalled)"/><path d="M9 4.8v5" stroke-width="2.3" style="stroke:var(--status-on-fill)"/><circle cx="9" cy="13" r="1.3" style="fill:var(--status-on-fill)"/>';
 return '<span class="r-icon" role="img" aria-label="'+type+'"><svg width="'+size+'" height="'+size+'" viewBox="0 0 '+size+' '+size+'" fill="none" stroke-linecap="round" stroke-linejoin="round">'+b+'</svg></span>';
}
const chev='<span class="r-chev" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 5 7 7-7 7"/></svg></span>';
const link=id=>'retry.html?s='+id;
const error='Stopped responding for 20 min';
const failures=[
 {title:'Daily task summary',error:'Stopped responding for 20 min',raw:'This task stopped making progress.'},
 {title:'Slack notifications',error:'Couldn’t connect to Slack',raw:'The task run stopped unexpectedly.'},
 {title:'README update',error:'Stopped unexpectedly',raw:'The task run stopped unexpectedly.'}
];

function replaceMain(frame,content,cls){
 const a=frame.indexOf('<main'),b=frame.indexOf('</main>');
 return frame.slice(0,a)+'<main class="main '+cls+'">'+content+'</main>'+frame.slice(b+7);
}
function rename(frame,id){return frame.replace(/<article id="[^"]+" class="/,'<article id="'+id+'" class="r-frame ');}

const chatBase=extract(alignHtml,'chat-card');
const composer='<div class="r-composer-wrap"><div class="r-composer"><span class="plus">+</span><span class="placeholder">Message BusyBoy…</span><span class="send" aria-label="Send">↑</span></div></div>';
function chat(id,content){
 let f=rename(chatBase,id);
 f=replaceMain(f,'<div class="r-user">How are today’s tasks going?</div>'+content,'r-chat');
 const a=f.indexOf('<div class="composer-wrap">'),b=f.indexOf('<footer',a);
 return f.slice(0,a)+composer+f.slice(b);
}
function failure(f){
 return '<div class="r-failure">'+icon('failed')+'<a class="r-title" href="'+link('proposed-detail-mobile')+'">'+f.title+'</a><button class="r-action" data-retry>Retry</button><a class="r-error" href="'+link('proposed-detail-mobile')+'">'+f.error+'</a></div>';
}
const stored='<div class="pr-stored"><span class="pr-avatar">B</span><p><strong>Error</strong> · The task could not be finished. Retry the task or edit the end state.</p></div>';
const asPr=chat('as-pr-chat-mobile',
 stored.repeat(3)+'<div class="pr-run" style="display:flex;align-items:center;gap:8px"><span class="pr-avatar" style="margin:0">B</span><span style="font-size:14px;color:var(--muted)">Writing code</span></div>'+
 failures.map(f=>'<div class="pr-failure"><p>'+f.raw+'</p><button class="pr-retry">Retry</button></div>').join('')
);

function recoveryDetail(id,mode){
 let code=source.slice(0,source.indexOf("const extra=''"));
 code=code.replace("const data=s.kind==='stalled'?notify:guide;","const data=notify;");
 code=code.replace("const done=review?5:stalled?3:2;","const done=1;");
 code=code.replace("const endStates=stalled?['verified','failed']:(","const endStates=['pending','pending'];const unusedEndStates=false?[]:(");
 const c={require,__dirname:v12,screen:{id,kind:mode==='recovering'?'running':'stalled',desktop:false}};
 vm.createContext(c);
 vm.runInContext(code+'\nthis.out=make(screen);',c);
 let f=c.out.replaceAll('href="step-session.html','href="../tasks-v12/step-session.html');
 if(f.includes('<div class="detail-action">')){
   const a=f.indexOf('<div class="detail-action">'),b=f.indexOf('<footer',a);
   f=f.slice(0,a)+f.slice(b);
 }
 let info='';
 if(mode==='recovering'){
   f=f.replace('<span>Collect completed and open tasks</span>','<span class="step-recovery"><span>Collect completed and open tasks</span><span class="recovery-line" role="status">Recovering · trying a fresh sandbox (attempt 2)</span></span>');
 }else{
   const variant=mode==='key';
   info='<div class="recovery-info"><p class="blocked-line">'+(variant?'OPENAI_API_KEY is missing, so BusyBoy can’t run the model.':'GitHub access expired, so BusyBoy can’t read your open tasks.')+'</p>'+
   '<details class="tried"><summary><span>Tried 3 things</span>'+chev+'</summary><ul><li>Started a fresh sandbox</li><li>Resumed from last commit</li><li>Switched to Codex</li></ul></details></div>';
   const action=variant?'Add OPENAI_API_KEY':'Reconnect GitHub';
   f=f.replace('<footer class="bottom">','<div class="detail-action"><div class="detail-action-inner"><a class="primary" href="'+link('recovering-detail-mobile')+'">'+action+'</a></div></div><footer class="bottom">');
 }
 f=f.replace('</h1>','</h1>');
 f=f.replace("</h1>", "</h1>");
 f=f.replace('<h1>Send daily task summary</h1>','<h1>Send daily task summary</h1>'+info);
 f=f.replace('<a class="back" href="#" aria-label="Back to Tasks">','<a class="back" href="'+link('exhausted-list-mobile')+'" aria-label="Back to Tasks">');
 return f;
}

const recoveringChat=chat('recovering-chat-mobile',
 '<a class="r-work quiet-recovery" href="'+link('recovering-detail-mobile')+'">'+icon('running')+'<span>Recovering daily task summary…</span></a>'
);

const decisionCard=chat('exhausted-chat-mobile',
 '<div class="chat-card recovery-decision">'+
 '<div class="decision-title">'+icon('failed')+'<a href="'+link('exhausted-detail-mobile')+'"><h2>Reconnect GitHub?</h2></a></div>'+
 '<p>GitHub access expired, so BusyBoy can’t read your open tasks.</p>'+
 '<p class="approval-note">Approve to reconnect GitHub and continue.</p>'+
 '<div class="card-summary"><span>Tried 3 recovery options</span><a class="view-plan" href="'+link('exhausted-detail-mobile')+'">Daily task summary'+chev+'</a></div>'+
 '<div class="card-actions"><button class="secondary" data-edit>Edit</button><a class="primary approve" href="'+link('recovering-detail-mobile')+'">Approve</a></div>'+
 '</div>'
);

function listRow(type,title,dest='exhausted-detail-mobile'){
 return '<a class="r-row" href="'+link(dest)+'">'+icon(type)+'<span class="r-name">'+title+'</span>'+chev+'</a>';
}
const listHtml=read('tasks-v9/tasks.html');
let list=rename(extract(listHtml,'mobile-tasks-all'),'exhausted-list-mobile');
list=replaceMain(list,
 '<div class="heading"><h1>Tasks</h1><nav class="tabs" aria-label="Tasks view"><button>Projects</button><button class="active">All</button></nav></div>'+
 '<section><div class="group"><h2>Needs you</h2></div>'+
 listRow('failed','Daily task summary')+
 listRow('needs','Review local setup guide','#')+
 listRow('needs','Connect Slack notifications','#')+
 '</section><section><div class="group"><h2>Running</h2></div>'+
 listRow('running','Write local development guide','recovering-detail-mobile')+
 listRow('running','Add MVP status to README','recovering-detail-mobile')+
 '</section><div class="folded r-folded"><details><summary>Queued'+chev+'</summary></details><details><summary>Done'+chev+'</summary></details></div>',
 'r-list');

const frames=[
 asPr,
 recoveryDetail('recovering-detail-mobile','recovering'),
 recoveringChat,
 recoveryDetail('exhausted-detail-mobile','github'),
 recoveryDetail('exhausted-detail-mobile-variant','key'),
 decisionCard,
 list
];
const browser=[
"const q=new URLSearchParams(location.search).get('s');",
"if(q){document.body.classList.add('capture');document.getElementById(q).classList.add('visible');}",
"document.querySelectorAll('[data-edit]').forEach(b=>b.addEventListener('click',()=>{",
" const f=b.closest('.frame');",
" const wrap=f.querySelector('.r-composer-wrap');",
" wrap.innerHTML='<div class=\"reply-context\">Replying to: Reconnect GitHub?</div><div class=\"r-composer\"><input class=\"reply-input\" aria-label=\"Reply to BusyBoy\" placeholder=\"Reply to BusyBoy…\"></div>';",
" wrap.querySelector('input').focus();",
"}));"
].join('\n');
const pinned=require('./pinned');
frames.push(...pinned.build({chat,icon,chev,link}));
const fullBrowser=browser+'\n('+pinned.client.toString()+')();';
fs.writeFileSync(path.join(dir,'retry.html'),'<!doctype html><html lang="en"><meta charset="utf-8"><title>BusyBoy — Automatic recovery proposal</title><style>'+style(alignHtml)+style(detailHtml)+read('retry/retry.css')+read('retry/pinned.css')+'</style><body>'+frames.join('')+'<script>'+fullBrowser+'</scr'+'ipt></body></html>');

(async()=>{
 if(process.argv.includes('--pinned')){await require('./render-pinned')();return;}
 const b=await pw.chromium.launch();
 const ids=['recovering-detail-mobile','recovering-chat-mobile','exhausted-detail-mobile','exhausted-detail-mobile-variant','exhausted-chat-mobile','exhausted-list-mobile'];
 for(const id of ids){
  const p=await b.newPage({viewport:{width:390,height:844},deviceScaleFactor:2});
  p.on('pageerror',e=>console.error(e.message));
  await p.goto('file://'+path.join(dir,'retry.html')+'?s='+id);
  await p.evaluate('document.fonts.ready');
  console.log(id,await p.evaluate('(()=>{const f=document.querySelector(".visible"),m=f.querySelector("main");return JSON.stringify({scroll:m.scrollHeight,client:m.clientHeight,text:m.innerText,retry:/retry/i.test(f.innerText),actions:[...f.querySelectorAll(".detail-action a,.detail-action button")].map(e=>e.textContent)})})()'));
  await p.locator('#'+id).screenshot({path:path.join(dir,id+'.png')});
  if(id==='exhausted-detail-mobile'){
   await p.locator('.visible .tried summary').click();
   await p.locator('#'+id).screenshot({path:'/tmp/exhausted-expanded.png'});
  }
  if(id==='exhausted-chat-mobile'){
   await p.locator('.visible [data-edit]').click();
   console.log('edit reply',await p.locator('.visible .reply-input').isVisible());
   await p.locator('.visible .approve').click();
   await p.waitForURL(/recovering-detail-mobile/);
   console.log('approve opens',p.url());
  }
  await p.close();
 }
 const p=await b.newPage({viewport:{width:1250,height:1800},deviceScaleFactor:1});
 const img=f=>'data:image/png;base64,'+fs.readFileSync(path.join(dir,f)).toString('base64');
 const items=[
 ['Previous · Retry proposal','comparison-assets/previous-detail.png'],
 ['New · Recovering automatically','recovering-detail-mobile.png'],
 ['New · Needs you','exhausted-detail-mobile.png'],
 ['Previous · Retry in chat','comparison-assets/previous-chat.png'],
 ['New · Recovering in chat','recovering-chat-mobile.png'],
 ['New · Decision in chat','exhausted-chat-mobile.png']
 ];
 await p.setContent('<style>*{box-sizing:border-box}body{margin:0;font-family:Inter,sans-serif}#board{display:grid;grid-template-columns:repeat(3,390px);gap:24px 16px;padding:24px;background:#e8e8e3;color:#191919;width:1250px}.label{font-size:18px;font-weight:650;margin-bottom:12px}img{display:block;width:390px;border-radius:12px}</style><div id="board">'+items.map(([l,f])=>'<div><div class="label">'+l+'</div><img src="'+img(f)+'"></div>').join('')+'</div></div>');
 await p.evaluate('Promise.all([...document.images].map(i=>i.decode()))');
 await p.locator('#board').screenshot({path:path.join(dir,'compare.png')});
 await b.close();
})().catch(e=>{console.error(e);process.exit(1)});

