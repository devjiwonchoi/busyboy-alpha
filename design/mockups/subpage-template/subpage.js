const params=new URLSearchParams(location.search);
const selected=params.get('s');
if(selected&&document.getElementById(selected)){
 document.body.className='capture';
 document.getElementById(selected).classList.add('visible');
}
const live=document.getElementById('live-status');
function announce(message){
 live.textContent=message;
 const frame=document.querySelector('.frame.visible')||document.querySelector('.frame');
 if(frame)frame.append(live);
}
document.addEventListener('click',async e=>{
 const copy=e.target.closest('[data-copy]');
 if(copy){
   try{
     try{
       await navigator.clipboard.writeText(copy.dataset.copy);
     }catch(_){
       const t=document.createElement('textarea');t.value=copy.dataset.copy;
       document.body.append(t);t.select();
       const ok=document.execCommand('copy');t.remove();
       if(!ok)throw new Error('Clipboard unavailable');
     }
     const mark=copy.querySelector('.subpage-copy');
     if(!mark.dataset.original)mark.dataset.original=mark.innerHTML;
     mark.textContent='Copied';
     announce('Resume command copied');
     clearTimeout(copy.copyTimer);
     copy.copyTimer=setTimeout(()=>{mark.innerHTML=mark.dataset.original;live.textContent='';},1500);
   }catch(err){announce('Could not copy the resume command. '+err.message);}
   return;
 }
 const link=e.target.closest('a[href*="index.html?s=content-"]');
 if(link){
   const u=new URL(link.href);
   u.searchParams.set('from',link.closest('.frame').id);
   link.href=u.href;
 }
 const action=e.target.closest('[data-action]');
 if(action)announce('Mockup only: '+action.dataset.action);
});
const from=params.get('from');
if(from&&selected&&selected.startsWith('content-')&&document.getElementById(from)){
 document.getElementById(selected).querySelector('.back').href='index.html?s='+encodeURIComponent(from);
}
