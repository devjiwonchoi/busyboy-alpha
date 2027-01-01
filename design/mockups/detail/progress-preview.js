const fs=require('fs'),path=require('path');
const dir=__dirname;
let pw;try{pw=require('playwright')}catch{pw=require('/home/box/.local/lib/node_modules/playwright')}
const oldDir=path.join(dir,'before-progress');
(async()=>{
 const b=await pw.chromium.launch();
 const out='/tmp/v12-progress-frames';fs.mkdirSync(out,{recursive:true});
 const p=await b.newPage({viewport:{width:390,height:844},deviceScaleFactor:2});
 await p.goto('file://'+path.join(dir,'detail.html')+'?s=task-detail-mobile-running');
 await p.evaluate(()=>document.fonts.ready);
 for(let i=0;i<100;i++){
  await p.evaluate(i=>{
   const f=document.querySelector('.visible');
   const items=[...f.querySelectorAll('.steps li')];
   const ease=t=>t<0?0:t>1?1:t*t*(3-2*t);
   if(i<60){
    const t=ease((i-30)/30);
    items[1].querySelector('.loop-fill').style.width=(45+55*t)+'%';
   }else{
    if(i===60){
     const icon=items[1].querySelector('.loop-icon');
     items[1].className='complete';items[1].removeAttribute('aria-current');
     items[1].querySelector('.loop-fill').style.width='100%';
     items[2].className='current tone-active';items[2].setAttribute('aria-current','step');
     items[2].querySelector('.loop-label').prepend(icon);
     f.querySelector('.progress-count').textContent='3 of 5';
    }
    items[2].querySelector('.loop-fill').style.width=(8+32*ease((i-60)/39))+'%';
   }
   f.querySelectorAll('.steps li .loop-fill').forEach(e=>{
      e.style.setProperty('--shimmer',(-100+((i%25)/25)*200)+'%');
   });
   const spin=f.querySelector('.loop-icon svg');
   spin.style.transform='rotate('+(i*18)+'deg)';
  },i);
  if(i===0)await p.addStyleTag({content:'.detail.detail.detail .redesigned .steps li.current.tone-active .loop-fill::after{animation:none!important}'});
  await p.locator('.visible .task-header').screenshot({path:path.join(out,String(i).padStart(3,'0')+'.png')});
 }
 await p.close();

 // Keep both versions' styles separate because the redesign overrides the old stylesheet.
 async function panels(version,dark,full=false){
   const page=await b.newPage({viewport:{width:390,height:844},deviceScaleFactor:2});
   const source=version==='old'?path.join(oldDir,'detail.html'):path.join(dir,'detail.html');
   await page.goto('file://'+source+'?s=task-detail-mobile-running');
   await page.evaluate(({dark,version,full})=>{
     const f=document.querySelector('.visible');
     if(dark)f.classList.add('dark');
     if(!full){
       if(version==='old'){
         for(const el of [...f.querySelector('main').children])if(!el.matches('h1,.step-section'))el.style.display='none';
       }else{
         for(const el of [...f.querySelector('main').children])if(!el.matches('.task-header'))el.style.display='none';
       }
       f.querySelector('.top').style.display='none';
       f.querySelector('.statusbar').style.display='none';
       f.querySelector('.bottom').style.display='none';
       f.style.height='360px';
       f.querySelector('main').style.paddingTop='16px';
     }
   },{dark,version,full});
   await page.evaluate(()=>document.fonts.ready);
   let buf;
   if(full)buf=await page.locator('.visible').screenshot();
   else buf=await page.screenshot({clip:{x:0,y:0,width:390,height:190}});
   await page.close();
   return 'data:image/png;base64,'+buf.toString('base64');
 }
 const imgs=[];
 for(const dark of [false,true])for(const v of ['old','new'])imgs.push(await panels(v,dark));
 async function board(file,html,width){
   const q=await b.newPage({viewport:{width,height:1000},deviceScaleFactor:1});
   await q.setContent('<style>*{box-sizing:border-box}body{margin:0;font-family:Inter,sans-serif;color:#191919}#board{padding:24px;background:#e8e8e3;width:100%}.grid{display:grid;grid-template-columns:1fr 1fr;gap:16px}.item{min-width:0}.label{font-size:18px;font-weight:650;margin-bottom:8px}img{display:block;width:100%;border-radius:12px}</style><div id="board">'+html+'</div>');
   await q.evaluate(()=>Promise.all([...document.images].map(i=>i.decode())));
   await q.locator('#board').screenshot({path:path.join(dir,file)});
   await q.close();
 }
 await board('progress-compare.png','<div class="grid">'+imgs.map((x,i)=>'<div class="item"><div class="label">'+(i%2?'After':'Before')+' · '+(i>=2?'Dark':'Light')+'</div><img src="'+x+'"></div>').join('')+'</div>',1072);
 const before=await panels('old',false,true),after=await panels('new',false,true);
 await board('compare-notion-vs-new.png','<div class="grid"><div><div class="label">Before</div><img src="'+before+'"></div><div><div class="label">Redesigned</div><img src="'+after+'"></div></div>',844);
 await b.close();
})().catch(e=>{console.error(e);process.exit(1)});
