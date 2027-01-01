
const fs=require('fs'),path=require('path');
let pw;try{pw=require('playwright')}catch{pw=require('/home/box/.local/lib/node_modules/playwright')}
const dir=__dirname,root=path.dirname(dir);
const source=fs.readFileSync(path.join(root,'retry/retry.html'),'utf8');
const extract=id=>{const a=source.indexOf('<article id="'+id+'"');return source.slice(a,source.indexOf('</article>',a)+10)};
const baseStyle=source.slice(source.indexOf('<style>')+7,source.indexOf('</style>'));

const paths={
 bell:'<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/>',
 model:'<rect x="5" y="5" width="14" height="14" rx="3"/><path d="M9 1v4m6-4v4M9 19v4m6-4v4M1 9h4m-4 6h4m14-6h4m-4 6h4"/><path d="M9 9h6v6H9z"/>',
 key:'<circle cx="8" cy="15" r="5"/><path d="m12 11 9-9m-4 4 3 3m-6 0 2 2"/>',
 memory:'<path d="M6 3h12a2 2 0 0 1 2 2v16l-8-5-8 5V5a2 2 0 0 1 2-2Z"/>',
 usage:'<path d="M5 20v-6m7 6V4m7 16V9"/>',
 capabilities:'<path d="m12 2 3 7 7 3-7 3-3 7-3-7-7-3 7-3Z"/>',
 right:'<path d="m9 5 7 7-7 7"/>',
 left:'<path d="m15 18-6-6 6-6"/>',
 share:'<path d="M12 15V3m-4 4 4-4 4 4"/><path d="M7 10H5v11h14V10h-2"/>',
 plus:'<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M12 8v8m-4-4h8"/>',
 phone:'<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M11 18h2"/>',
 desktop:'<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8m-4-4v4"/>',
 flash:'<path d="M7 2h10v5l-3 4v11h-4V11L7 7Z"/><path d="M7 7h10m-5 7v2"/>',
 camera:'<path d="M3 7h4l2-3h6l2 3h4v13H3Z"/><circle cx="12" cy="13" r="4"/>',
 calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 2v6m10-6v6M3 11h18"/>',
 mail:'<rect x="2" y="5" width="20" height="14" rx="3"/><path d="m3 7 9 6 9-6"/>',
 image:'<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m3 18 6-6 4 4 3-3 5 5"/>',
 music:'<path d="M9 18V5l12-3v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="15" r="3"/>',
 map:'<path d="m3 5 6-3 6 3 6-3v16l-6 3-6-3-6 3Z"/><path d="M9 2v16m6-13v16"/>',
 globe:'<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a16 16 0 0 1 0 20 16 16 0 0 1 0-20Z"/>',
 message:'<path d="M21 11a8 8 0 0 1-12 7l-6 2 2-6a8 8 0 1 1 16-3Z"/>',
 lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
 check:'<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>'
};
const svg=(name,size=22,stroke=2)=>'<svg width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="'+stroke+'" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+paths[name]+'</svg>';
const url=id=>'push.html?s='+id;
const off='settings-notifications-off-mobile',install='settings-notifications-ios-install-mobile',permission='ios-permission-mobile',on='settings-notifications-on-mobile',lock='lockscreen-needsyou',home='homescreen-badge',detail='tap-opens-detail',desktop='settings-notifications-desktop',denied='settings-notifications-denied-mobile';
const ids=[off,install,permission,on,lock,home,detail,desktop,denied];

const bell='<svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9Z" style="fill:var(--blue)"/><path d="M10 21h4" stroke-width="2.5" stroke-linecap="round" style="stroke:var(--blue)"/></svg>';

function settings(state,isDesktop=false){
 const enabled=state==='on';
 const rows=[
 ['model','Model','GPT-6.2 Sol'],['key','AI Gateway key','••••••••'],['memory','Memory',''],['usage','Usage',''],['capabilities','Capabilities','']
 ].map(([i,n,v])=>'<div class="setting-row"><span class="setting-icon">'+svg(i,23,2.2)+'</span><span class="setting-label setting-name">'+n+'</span>'+(v?'<span class="setting-value">'+v+'</span>':'')+'<span class="setting-chev">'+svg('right',16,2.2)+'</span></div>').join('');
 let note='Get notified when BusyBoy needs you or a PR is ready.';
 if(state==='denied')note='Re-enable in iOS Settings → Notifications → BusyBoy.';
 return '<main class="main settings-main"><h1>Settings</h1><section class="settings-notifications" style="margin-top:0">'+
 '<div class="setting-row"><span class="setting-icon">'+bell+'</span><span class="setting-label setting-name">Notifications</span><button class="switch" role="switch" aria-label="Notifications" aria-checked="'+enabled+'" '+(state==='denied'?'disabled':'')+' data-toggle="'+state+'"></button></div>'+
 '<p class="setting-note '+(state==='denied'?'denied-note':'')+'">'+note+'</p>'+
 (enabled?'<div class="device-line">'+svg(isDesktop?'desktop':'phone',16,2)+'<span>This device</span><span class="device-name">'+(isDesktop?'Mac':'iPhone')+'</span></div><button class="test-button" data-test>Send test notification</button>':'')+
 '</section><section class="other-settings" style="margin-top:0">'+rows+'</section><div class="signout">Sign out</div></main>';
}

const bellMini='<div class="mini-toggle"></div>';
const installSheet='<div class="push-overlay"><section class="install-sheet" role="dialog" aria-modal="true" aria-label="Install BusyBoy"><div class="grabber"></div>'+
 '<h2>Install BusyBoy on iPhone</h2><p>On iPhone, notifications work in the installed app.</p>'+
 '<ol class="install-steps">'+
 '<li><div class="illustration"><div class="mini-pill" style="padding:10px 22px;color:var(--os-blue)">'+svg('share',27,2.3)+'</div></div><div><span class="step-number">1.</span> Tap <strong>Share</strong> in Safari</div></li>'+
 '<li><div class="illustration"><div class="mini-menu-icon">'+svg('plus',32,2.4)+'</div></div><div><span class="step-number">2.</span> Choose <strong>Add to Home Screen</strong></div></li>'+
 '<li><div class="illustration"><div class="mini-home"><img src="busyboy-icon.png" alt=""><span>BusyBoy</span></div></div><div><span class="step-number">3.</span> Open <strong>BusyBoy</strong> from your Home Screen</div></li>'+
 '<li><div class="illustration">'+bellMini+'</div><div><span class="step-number">4.</span> Turn on <strong>Notifications</strong></div></li>'+
 '</ol><a class="got-it" href="'+url(install)+'" data-close>Got it</a><div class="sheet-home"></div></section></div>';

const dialog='<div class="push-overlay permission"><section class="ios-dialog" role="alertdialog" aria-modal="true" aria-label="Notification permission"><div class="ios-dialog-copy"><h2>“BusyBoy” Would Like to Send You Notifications</h2><p>Notifications may include alerts, sounds, and icon badges. These can be configured in Settings.</p></div><div class="ios-dialog-actions"><button data-go="'+denied+'">Don’t Allow</button><button class="allow" data-go="'+on+'">Allow</button></div></section></div>';

function notification(title,body,time,target){
 return '<a class="os-notification" href="'+url(target)+'"><img src="busyboy-icon.png" alt="BusyBoy"><div class="os-notification-content"><div class="os-header"><span class="os-appname">BusyBoy</span><span class="os-time">'+time+'</span></div><div class="os-notification-title"><span>'+title+'</span></div>'+(body?'<div class="os-body">'+body+'</div>':'')+'</div></a>';
}
const lockContent='<div class="lock-clock"><div class="lock-date">Saturday, January 2</div><div class="lock-time">1:35</div></div>'+
 '<div class="lock-notifications">'+notification('Reconnect GitHub','Daily task summary is blocked. Tap to fix.','now',detail)+
 notification('PR ready for review','Write local setup guide','3m ago','../tasks-v12/detail.html?s=task-detail-mobile-needsyou')+'</div>'+
 '<div class="lock-controls"><div class="lock-control">'+svg('flash',22,2)+'</div><div class="lock-control">'+svg('camera',22,2)+'</div></div><div class="os-home"></div>';

function app(name,glyph,bg,color,target){
 const content=name==='BusyBoy'?'<img src="busyboy-icon.png" alt=""><span class="badge" aria-label="2 notifications">2</span>':svg(glyph,29,2);
 return '<'+(target?'a href="'+url(target)+'"':'div')+' class="home-app"><div class="app-tile '+(name==='BusyBoy'?'':'generic')+'" style="--tile:'+bg+';--tile-color:'+color+'">'+content+'</div>'+(name?'<span>'+name+'</span>':'')+'</'+(target?'a':'div')+'>';
}
const dockApp=(glyph,bg,color)=>'<div class="app-tile generic" style="--tile:'+bg+';--tile-color:'+color+'">'+svg(glyph,29,2)+'</div>';
const homeContent='<div class="home-apps">'+
 app('BusyBoy','','#191919','#fff',off)+
 app('Calendar','calendar','#faf9f5','#c94b43')+
 app('Photos','image','#faf9f5','#d28a35')+
 app('Camera','camera','#e9e9e5','#44454b')+
 app('Maps','map','#e4efdf','#43845b')+
 app('Notes','memory','#fff3c7','#a67d20')+
 app('Music','music','#e76d79','#fff')+
 app('Reminders','check','#e9eef9','#426dc0')+
 '</div><div class="home-spacer"></div><div class="home-pages"><i></i><i></i></div><div class="dock">'+
 dockApp('phone','#52a773','#fff')+dockApp('globe','#faf9f5','#397bd0')+dockApp('message','#52a773','#fff')+dockApp('mail','#4c82d8','#fff')+
 '</div><div class="os-home"></div>';

(async()=>{
 const b=await pw.chromium.launch();
 const p=await b.newPage();
 await p.setContent('<body>'+extract('exhausted-detail-mobile')+'</body>');
 const base=extract('exhausted-detail-mobile');
 const contents={
 [off]:settings('off'),[install]:settings('safari'),[permission]:settings('permission'),[on]:settings('on'),
 [lock]:lockContent,[home]:homeContent,[desktop]:settings('on',true),[denied]:settings('denied')
 };
 const frames=await p.evaluate(({base,ids,contents,off,install,permission,on,lock,home,detail,desktop,denied,installSheet,dialog})=>{
  const out=[];
  for(const dark of [false,true])for(const id of ids){
   const t=document.createElement('template');t.innerHTML=base;
   const f=t.content.firstElementChild;
   f.id=id+(dark?'-dark':'');
   f.className='frame push '+(id===desktop?'desktop':'mobile')+(dark?' dark':'');
   f.dataset.base=id;
   if(dark)f.dataset.dark='true';
   const footer=f.querySelector('footer');
   footer.querySelectorAll('.nav button').forEach(e=>{e.classList.remove('active');e.removeAttribute('aria-current')});
   if(id===detail){
    f.classList.add('detail','detail-reused');
    f.querySelectorAll('a[href]').forEach(a=>{
     const h=a.getAttribute('href');
     if(h.startsWith('retry.html'))a.setAttribute('href','../retry/'+h);
     else if(h.startsWith('../'))a.setAttribute('href',h);
    });
    f.querySelector('.gear').setAttribute('data-go',on);
    f.querySelector('.back').setAttribute('href','push.html?s='+lock);
   }else if(id===lock||id===home){
    f.classList.add('os');
    const status=f.querySelector('.statusbar');
    f.replaceChildren(status);
    f.insertAdjacentHTML('beforeend',contents[id]);
   }else{
    f.querySelector('.detail-action').remove();
    const header=f.querySelector('header');
    header.replaceChildren(header.querySelector('.back'));
    const back=header.querySelector('.back');
    back.setAttribute('href','../retry/retry.html?s=exhausted-list-mobile');
    back.setAttribute('aria-label','Back to Tasks');
    f.querySelector('main').outerHTML=contents[id];
    if(id===install){
     f.querySelector('.statusbar').insertAdjacentHTML('afterend','<div class="safari safari-top">busyboy.app</div>');
     footer.remove();
     f.insertAdjacentHTML('beforeend','<div class="safari">busyboy.app</div><div style="height:28px"></div>'+installSheet);
    }
    if(id===permission)f.insertAdjacentHTML('beforeend',dialog);
   }
   if(dark)f.querySelectorAll('a[href^="push.html?s="]').forEach(a=>a.setAttribute('href',a.getAttribute('href')+'-dark'));
   if(dark)f.querySelectorAll('[data-go]').forEach(a=>a.dataset.go+='-dark');
   out.push(f.outerHTML);
  }
  return out;
 },{base,ids,contents,off,install,permission,on,lock,home,detail,desktop,denied,installSheet,dialog});

 function client(){
  const q=new URLSearchParams(location.search).get('s')||'settings-notifications-off-mobile';
  document.body.classList.add('capture');
  const f=document.getElementById(q)||document.querySelector('.frame');
  f.classList.add('visible');
  const suffix=f.dataset.dark?'-dark':'';
  const go=id=>location.href='push.html?s='+id+suffix;
  f.addEventListener('click',e=>{
   const g=e.target.closest('[data-go]');if(g){location.href='push.html?s='+g.dataset.go;return}
   const toggle=e.target.closest('[data-toggle]');
   if(toggle){
    const s=toggle.dataset.toggle;
    if(s==='on')go('settings-notifications-off-mobile');
    else if(s==='safari')go('settings-notifications-ios-install-mobile');
    else go('ios-permission-mobile');
   }
   if(e.target.closest('[data-close]')){
    f.querySelector('.push-overlay').remove();
   }
   const test=e.target.closest('[data-test]');
   if(test)go('lockscreen-needsyou');
  });
 }
 const html='<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>BusyBoy — Push notifications</title><style>'+baseStyle+fs.readFileSync(path.join(dir,'push.css'),'utf8')+'</style><body>'+frames.join('')+'<script>('+client.toString()+')();</scr'+'ipt></body></html>';
 fs.writeFileSync(path.join(dir,'push.html'),html);
 await p.close();

 for(const dark of [false,true])for(const id of ids){
  const name=id+(dark?'-dark':'');
  const d=id===desktop;
  const page=await b.newPage({viewport:d?{width:1440,height:900}:{width:390,height:844},deviceScaleFactor:d?1:2});
  page.on('pageerror',e=>console.error(name,e.message));
  await page.goto('file://'+path.join(dir,'push.html')+'?s='+name);
  await page.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].map(i=>i.decode()))});
  const issues=await page.evaluate(()=>{
   const f=document.querySelector('.visible'),fr=f.getBoundingClientRect(),out=[];
   f.querySelectorAll('.setting-note,.install-sheet,.install-steps li,.os-notification,.ios-dialog,.settings-main').forEach(e=>{
    const r=e.getBoundingClientRect();
    if(e.scrollWidth>e.clientWidth+1)out.push('overflow '+e.className+' '+e.scrollWidth+'/'+e.clientWidth);
    if(r.top<fr.top-1||r.bottom>fr.bottom+1)out.push('outside '+e.className);
    if(e.matches('.settings-main')&&e.scrollHeight>e.clientHeight+1)out.push('vertical overflow '+e.scrollHeight+'/'+e.clientHeight);
    if(e.matches('.denied-note')){const range=document.createRange();range.selectNodeContents(e);out.push('denied text width '+Math.round(range.getBoundingClientRect().width)+'/'+e.clientWidth);}
   });
   return out;
  });
  if(issues.length)console.log(name,issues);
  await page.locator('#'+name).screenshot({path:path.join(dir,name+'.png')});
  await page.close();
 }
 await b.close();
 console.log('Rendered',ids.length*2,'frames');
})().catch(e=>{console.error(e);process.exit(1)});
