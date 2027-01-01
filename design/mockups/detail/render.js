
const fs=require('fs');
const path=require('path');
let pw;try{pw=require('playwright');}catch(e){pw=require('/home/box/.local/lib/node_modules/playwright');}
const dir=__dirname;
const css=fs.readFileSync(path.join(dir,'tasks.css'),'utf8');
const prev=fs.readFileSync(path.join(dir,'../cards/nav-below-composer-mobile.html'),'utf8');
const gear=prev.match(/<button[^>]*aria-label="Settings"[^>]*>[\s\S]*?<\/button>/)[0];
const statusBar=prev.slice(prev.indexOf('<div class="statusbar">'),prev.indexOf('<header',prev.indexOf('<div class="statusbar">')));
const icons={
 chat:'<path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8A8.5 8.5 0 0 1 8.7 3.9a8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8v.5Z"/>',
 tasks:'<rect x="4" y="4" width="16" height="16" rx="3"/><path d="m8.5 12 2.3 2.3 4.7-5"/>',
 down:'<path d="m9 18 6-6-6-6"/>'
};
const icon=(n,size=20)=>'<svg width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+icons[n]+'</svg>';
const groups=[
 {id:'readme',name:'README Local Development',done:1,total:3},
 {id:'notify',name:'Team notifications',done:0,total:3},
 {id:'other',name:'Other'}
];
const tasks=[
 {g:'readme',state:'needs',title:'Review local setup guide',action:'Review'},
 {g:'notify',state:'needs',title:'Connect Slack notifications',action:'Approve'},
 {g:'other',state:'needs',title:'Document GitHub App setup',action:'Answer'},
 {g:'readme',state:'running',title:'Write local development guide'},
 {g:'notify',state:'stalled',title:'Send daily task summary'},
 {g:'other',state:'running',title:'Add MVP status to README'},
 {g:'readme',state:'queued',title:'Add Windows setup instructions'},
 {g:'notify',state:'queued',title:'Add notification preferences'}
];
let completed=['Audit existing documentation','Choose setup commands','Create notification settings','Verify dependency updates','Fix sign-in redirect','Update project license'];

function linkRow(state,title,href){
 const labels={needs:'Needs you',running:'Running',stalled:'Stalled',queued:'Queued',done:'Done'};
 return '<a class="row'+(state==='done'?' done-row':'')+'" data-state="'+state+'" href="'+href+'"><i class="dot '+state+'-dot" role="img" aria-label="'+labels[state]+'"></i><span class="title">'+title+'</span><span class="chevron">'+icon('down',16)+'</span></a>';
}
function row(t){
 const direct={Review:'https://github.com/example/busyboy/pull/82',Approve:'#decision-card',Answer:'#chat-reply'};
 const href=t.state==='needs'?direct[t.action]:t.state==='stalled'?'detail.html?s=task-detail-mobile-stalled':'#task-'+encodeURIComponent(t.title);
 return linkRow(t.state,t.title,href);
}
function section(name,list,cls='',progress=''){
 if(!list.length)return '';
 return '<section class="'+cls+'"><div class="group"><h2>'+name+'</h2>'+progress+'</div>'+list.map(row).join('')+'</section>';
}
function frame(s){
 const list=s.clear?tasks.filter(t=>t.state!=='needs'):tasks;
 const needs=list.filter(t=>t.state==='needs');
 const stalled=list.filter(t=>t.state==='stalled');
 const running=list.filter(t=>t.state==='running');
 const queued=list.filter(t=>t.state==='queued');
 const done=s.clear?completed.concat(tasks.filter(t=>t.state==='needs').map(t=>t.title)):completed;
 let content=needs.length?section('Needs you',needs,'needs'):'<section class="needs"><div class="clear">All clear</div></section>';
 if(s.view==='all'){content+=section('Stalled',stalled,'stalled-group');content+=section('Running',running);}
 else {
  const ordered=[...groups].sort((x,y)=>Number(stalled.some(t=>t.g===y.id))-Number(stalled.some(t=>t.g===x.id)));
  for(const g of ordered){
   const p=g.total?'<div class="bar" role="progressbar" aria-label="Milestone progress" aria-valuenow="'+g.done+'" aria-valuemin="0" aria-valuemax="'+g.total+'"><span style="width:'+(g.done/g.total*100)+'%"></span></div>':'';
   content+=section(g.name,[...stalled,...running].filter(t=>t.g===g.id),'project',p);
  }
 }
 content+='<div class="folded"><details><summary>Queued '+queued.length+icon('down',15)+'</summary>'+queued.map(row).join('')+'</details>';
 content+='<details><summary>Done '+done.length+icon('down',15)+'</summary>'+done.map(t=>linkRow('done',t,'#task-'+encodeURIComponent(t))).join('')+'</details></div>';
 return '<article id="'+s.id+'" class="frame '+(s.desktop?'desktop':'mobile')+(s.dark?' dark':'')+'">'+
 (s.desktop?'':statusBar)+
 '<header class="top"><div class="blank"></div><div class="brand">BusyBoy</div>'+gear+'</header>'+
 '<main class="main"><div class="heading"><h1>Tasks</h1><nav class="tabs" aria-label="Tasks view">'+
 '<button class="'+(s.view==='projects'?'active':'')+'">Projects</button><button class="'+(s.view==='all'?'active':'')+'">All</button></nav></div>'+
 content+'</main><footer class="bottom"><span class="watermark">example data</span><nav class="nav" aria-label="Main navigation">'+
 '<button aria-label="Chat" title="Chat">'+icon('chat',22)+'</button><button class="active" aria-label="Tasks" aria-current="page" title="Tasks">'+icon('tasks',22)+(needs.length?'<span class="navdot"></span>':'')+'</button>'+
 '</nav>'+(s.desktop?'':'<div class="home"><div></div></div>')+'</footer></article>';
}

