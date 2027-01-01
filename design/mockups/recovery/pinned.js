
const ids=['pinned-strip-single-mobile','pinned-strip-multi-mobile','pinned-strip-sheet-mobile','pinned-strip-jump-mobile','pinned-strip-desktop','pinned-strip-dark-mobile'];

function build({chat,icon,chev,link}){
 const user=t=>'<div class="r-user">'+t+'</div>';
 const bot=t=>'<div class="r-assistant">'+t+'</div>';
 const done='<span class="r-icon"><svg width="18" height="18" viewBox="0 0 18 18"><circle cx="9" cy="9" r="9" style="fill:var(--status-done)"/><path d="M5.1 9.1l2.6 2.6 5.3-5.5" fill="none" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="stroke:var(--status-on-fill)"/></svg></span>';
 const items=[
  {key:'github',type:'failed',label:'Reconnect GitHub',title:'Reconnect GitHub?',task:'Daily task summary',text:'GitHub access expired, so BusyBoy can’t read your open tasks.',note:'Approve to reconnect GitHub and continue.',summary:'Tried 3 recovery options',resolved:'Approved · Reconnecting GitHub'},
  {key:'plan',type:'needs',label:'Approve plan',title:'Approve the setup plan?',task:'Write local setup guide',text:'Five steps to help new contributors run the project locally.',note:'Approve to start writing the guide.',summary:'Ready for review',resolved:'Approved · Writing local setup guide'}
 ];
 function card(d){
  const target=d.key==='github'?link('exhausted-detail-mobile'):'#';
  return '<div class="chat-card recovery-decision" data-decision="'+d.key+'" tabindex="-1">'+
   '<div class="decision-title">'+icon(d.type)+'<h2>'+d.title+'</h2></div>'+
   '<p>'+d.text+'</p><p class="approval-note">'+d.note+'</p>'+
   '<div class="card-summary"><span>'+d.summary+'</span>'+(d.key==='github'?'<a class="view-plan" href="'+target+'">'+d.task+chev+'</a>':'<span class="pinned-task">'+d.task+'</span>')+'</div>'+
   '<div class="card-actions"><button class="secondary" data-pinned-edit>Edit</button><button class="primary approve" data-pinned-approve>Approve</button></div></div>';
 }
 const tail=
 user('Check onboarding?')+
 bot('I checked it from sign-up through the first invitation. Everything worked.')+
 user('Did the invitation email arrive?')+
 bot('Yes. The email arrived, and the link opened the right workspace.')+
 user('Change my notifications.')+
 bot('I can notify you when a task finishes, or only when I need your decision.')+
 user('Only when you need me.')+
 bot('Got it. I’ll notify you only when a task needs your decision.')+
 user('What else is running?')+
 '<div class="r-work">'+icon('running')+'<span>Reviewing the latest test results</span></div>';

 return ids.map(id=>{
  const multi=id==='pinned-strip-multi-mobile'||id==='pinned-strip-sheet-mobile'||id==='pinned-strip-dark-mobile';
  const selected=multi?items:items.slice(0,1);
  let content=card(items[0]);
  content+=user('What about the README?')+bot('The README is up to date and covers setup and tests.');
  if(multi)content+=user('Prepare a plan for the local setup guide.')+card(items[1])+user('Meanwhile, check the test configuration.')+bot('The test configuration is ready. Nothing needed to change.');
  if(id.endsWith('desktop')){
   content+=user('Any updates on the build?')+
    bot('The latest build passed. I also checked that the project starts on a clean machine.')+
    user('And the deployment preview?')+
    bot('The preview is ready. All pages load, and the main navigation works on mobile and desktop.')+
    user('Good, keep testing.')+bot('I’ll check the remaining browser tests next.');
  }
  content+=tail;

  let f=chat(id,content);
  f=f.replace('<main class="main r-chat">','<main class="main r-chat pinned-stream">');
  f=f.replace('class="r-frame ','class="r-frame pinned-frame ');
  if(id.endsWith('desktop')){
   f=f.replace(' pinned-frame frame chat mobile',' pinned-frame frame chat desktop');
   // Fallbacks below preserve the original class replacement if ordering differs.
   if(!f.slice(0,f.indexOf('>')).includes(' desktop'))f=f.replace(/^(<article[^>]*class="[^"]*)\bmobile\b/,'$1desktop');
  }
  if(id.includes('dark'))f=f.replace('class="r-frame ','class="r-frame dark ');

  const strip=multi?
   '<button class="pinned-strip" data-pinned-multi aria-haspopup="dialog" aria-expanded="false"><span class="pinned-stack">'+icon('failed')+icon('needs')+'</span><span class="pinned-label">2 need you</span>'+chev+'</button>':
   stripSingle(items[0]);
  function stripSingle(d){return '<button class="pinned-strip" data-pinned-jump="'+d.key+'">'+icon(d.type)+'<span class="pinned-label">'+d.label+'</span>'+chev+'</button>';}
  const templates=items.map(d=>'<template data-strip-template="'+d.key+'">'+stripSingle(d)+'</template><template data-resolved-template="'+d.key+'"><div class="pinned-resolved">'+done+'<span>'+d.resolved+'</span></div></template>').join('');
  const rows=selected.map(d=>'<button class="pinned-row" data-pinned-jump="'+d.key+'">'+icon(d.type)+'<span class="pinned-row-text"><span class="pinned-row-title">'+d.label+'</span><span class="pinned-row-task">'+d.task+'</span></span>'+chev+'</button>').join('');
  const open=id==='pinned-strip-sheet-mobile';
  const sheet='<div class="pinned-sheet-layer"'+(open?'':' hidden')+'><div class="pinned-sheet" role="dialog" aria-modal="true" aria-label="Needs you"><div class="pinned-grabber"></div><div class="pinned-sheet-head"><h2>Needs you</h2><button class="pinned-close" data-pinned-close aria-label="Close"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div><div class="pinned-rows">'+rows+'</div></div></div>';
  f=f.replace('<div class="r-composer-wrap">','<div class="pinned-wrap">'+strip+'</div><div class="r-composer-wrap">');
  f=f.replace(/<\/article>$/,templates+sheet+'</article>');
  if(open)f=f.replace('aria-expanded="false"','aria-expanded="true"');
  return f;
 });
}

function client(){
 document.querySelectorAll('.pinned-frame').forEach(f=>{
  const stream=f.querySelector('.pinned-stream');
  const wrap=f.querySelector('.pinned-wrap');
  const layer=f.querySelector('.pinned-sheet-layer');
  let timer;

  function closeSheet(){
   layer.hidden=true;
   const m=f.querySelector('[data-pinned-multi]');
   if(m)m.setAttribute('aria-expanded','false');
  }
  function jump(key,instant){
   const card=f.querySelector('[data-decision="'+key+'"], .resolved[data-resolved="'+key+'"]');
   if(!card)return;
   closeSheet();
   f.querySelectorAll('.pinned-highlight').forEach(c=>c.classList.remove('pinned-highlight'));
   card.classList.add('pinned-highlight');
   const top=stream.scrollTop+card.getBoundingClientRect().top-stream.getBoundingClientRect().top;
   const target=top-(stream.clientHeight-card.offsetHeight)/2;
   const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
   stream.scrollTo({top:Math.max(0,target),behavior:instant||reduced?'instant':'smooth'});
   clearTimeout(timer);
   if(!instant)timer=setTimeout(()=>card.classList.remove('pinned-highlight'),1800);
  }

  f.addEventListener('click',e=>{
   const multi=e.target.closest('[data-pinned-multi]');
   if(multi){
    layer.hidden=false;multi.setAttribute('aria-expanded','true');
    const first=layer.querySelector('.pinned-row:not([hidden])');if(first)first.focus({preventScroll:true});
    return;
   }
   if(e.target===layer||e.target.closest('[data-pinned-close]')){
    closeSheet();
    const m=f.querySelector('.pinned-strip');if(m)m.focus({preventScroll:true});
    return;
   }
   const j=e.target.closest('[data-pinned-jump]');
   if(j){jump(j.dataset.pinnedJump,false);return;}

   const approve=e.target.closest('[data-pinned-approve]');
   if(approve){
    const c=approve.closest('[data-decision]');const key=c.dataset.decision;
    const result=f.querySelector('[data-resolved-template="'+key+'"]').content.firstElementChild.cloneNode(true);
    result.classList.add('resolved');result.dataset.resolved=key;c.replaceWith(result);
    const row=f.querySelector('.pinned-row[data-pinned-jump="'+key+'"]');if(row)row.hidden=true;
    const remaining=[...f.querySelectorAll('[data-decision]')];
    if(!remaining.length){wrap.hidden=true;wrap.replaceChildren();}
    else if(remaining.length===1){wrap.replaceChildren(f.querySelector('[data-strip-template="'+remaining[0].dataset.decision+'"]').content.cloneNode(true));}
    return;
   }
   const edit=e.target.closest('[data-pinned-edit]');
   if(edit){
    const c=edit.closest('[data-decision]');
    const title=c.querySelector('h2').textContent;
    const composerWrap=f.querySelector('.r-composer-wrap');
    composerWrap.replaceChildren();
    const context=document.createElement('div');context.className='reply-context';context.textContent='Replying to: '+title;
    const box=document.createElement('div');box.className='r-composer';
    const input=document.createElement('input');input.className='reply-input';input.placeholder='Reply to BusyBoy…';input.setAttribute('aria-label','Reply to BusyBoy');
    input.addEventListener('keydown',ev=>{
     if(ev.key==='Enter'&&input.value.trim()){
      const msg=document.createElement('div');msg.className='r-user';msg.textContent=input.value.trim();
      stream.appendChild(msg);input.value='';stream.scrollTo({top:stream.scrollHeight,behavior:'smooth'});
     }
    });
    box.appendChild(input);composerWrap.append(context,box);input.focus({preventScroll:true});
   }
  });
  f.addEventListener('keydown',e=>{if(e.key==='Escape'&&!layer.hidden){closeSheet();const s=f.querySelector('.pinned-strip');if(s)s.focus({preventScroll:true});}});

  function init(){
   stream.scrollTop=stream.scrollHeight;
   if(f.id==='pinned-strip-jump-mobile')jump('github',true);
  }
  init();
  document.fonts.ready.then(init);
 });
}
module.exports={ids,build,client};
