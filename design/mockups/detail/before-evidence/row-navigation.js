
document.addEventListener('click',function(e){
 try{
   const a=e.target.closest('a.tap-row');
   if(a){
     sessionStorage.setItem('busyboy-detail-return',location.href);
     sessionStorage.setItem('busyboy-open-kind',a.classList.contains('check-row-link')?'evidence':'session');
   }
   const t=e.target.closest('.thread-media .thumb,.artifact-strip .thumb');
   if(t){
     sessionStorage.setItem('busyboy-open-kind','session');
     sessionStorage.setItem('busyboy-session-return',location.href);
   }
 }catch(_){}
});
try{
 const detailReturn=sessionStorage.getItem('busyboy-detail-return');
 const kind=sessionStorage.getItem('busyboy-open-kind');
 if(detailReturn){
   document.querySelectorAll('.session-main').forEach(function(m){
     const a=m.closest('.frame').querySelector('.back');
     if(a)a.href=detailReturn;
   });
   document.querySelectorAll('.viewer-frame').forEach(function(f){
     const close=f.querySelector('.viewer-top a');
     if(!close)return;
     if(kind==='evidence')close.href=detailReturn;
     else{
       const sessionReturn=sessionStorage.getItem('busyboy-session-return');
       if(sessionReturn)close.href=sessionReturn;
     }
   });
 }
}catch(_){}
