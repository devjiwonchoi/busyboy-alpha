const fs=require('fs'),path=require('path');
let pw;try{pw=require('playwright');}catch(e){pw=require('/home/box/.local/lib/node_modules/playwright');}
const dir=__dirname;
(async()=>{
const b=await pw.chromium.launch();
for(const desktop of [false,true]){
 const p=await b.newPage({viewport:{width:desktop?1440:390,height:desktop?900:844},deviceScaleFactor:desktop?1:2});
 const detail=desktop?'task-detail-desktop-align':'task-detail-mobile-align';
 const card=desktop?'plan-card-desktop':'plan-card-mobile';
 const captures=[];
 for(const [file,id] of [['../tasks-v12/align.html',detail],['plan-card.html',card],['plan-card.html',detail]]){
   await p.goto('file://'+path.join(dir,file)+'?s='+id);
   await p.evaluate(()=>document.fonts.ready);
   const data=await p.evaluate(()=>{
     const f=document.querySelector('.frame.visible');
     const sections=[...f.querySelectorAll('.contract')];
     const base=sections[0].getBoundingClientRect();
     const elements=sections.flatMap(s=>[s,...s.querySelectorAll('*')]);
     const props=['display','position','fontFamily','fontSize','fontWeight','lineHeight','letterSpacing','color','backgroundColor','margin','padding','border','gap','alignItems','whiteSpace','listStyleType','minHeight','stroke','strokeWidth'];
     return {
       html:sections.map(s=>s.outerHTML).join(''),
       styles:elements.map(e=>{
         const r=e.getBoundingClientRect(),s=getComputedStyle(e);
         const a=getComputedStyle(e,'::after');
         return {tag:e.tagName,rect:[r.x-base.x,r.y-base.y,r.width,r.height],css:props.map(k=>s[k]),after:[a.content,a.width,a.height,a.top,a.left,a.backgroundColor]};
       }),
       clip:{x:base.x,y:base.y,width:base.width,height:sections[sections.length-1].getBoundingClientRect().bottom-base.y}
     };
   });
   const png=await p.screenshot({clip:data.clip});
   captures.push({file,id,data,png});
 }
 for(let i=1;i<captures.length;i++){
   const a=captures[0],c=captures[i];
   const differences=[];
   if(a.data.html!==c.data.html)differences.push('html');
   a.data.styles.forEach((s,j)=>{if(JSON.stringify(s)!==JSON.stringify(c.data.styles[j]))differences.push({j,a:s,b:c.data.styles[j]});});
   console.log(c.file,c.id,JSON.stringify({differences,pixelsIdentical:a.png.equals(c.png)}));
 }
 if(!desktop){
   await p.goto('file://'+path.join(dir,'plan-card.html')+'?s=plan-card-mobile');
   console.log('card buttons',await p.locator('#plan-card-mobile .chat-card button').allTextContents());
   console.log('view plan',await p.locator('#plan-card-mobile').getByText('View plan').count());
   await p.locator('#plan-card-mobile .intention').click();
   await p.waitForURL(/task-detail-mobile-align/);
   console.log('body opens',await p.locator('.frame.visible h1').innerText());
 }
 await p.close();
}
await b.close();
})().catch(e=>{console.error(e);process.exit(1)});
