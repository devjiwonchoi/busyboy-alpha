const fs=require('fs'),path=require('path');
const dir=__dirname;
let pw;
try{pw=require('playwright');}catch{pw=require('/home/box/.local/lib/node_modules/playwright');}
const out='/tmp/v12-spinner-frames';
fs.mkdirSync(out,{recursive:true});
(async()=>{
 const b=await pw.chromium.launch();
 const p=await b.newPage({viewport:{width:390,height:844},deviceScaleFactor:2});
 await p.goto('file://'+path.join(dir,'detail.html')+'?s=task-detail-mobile-running');
 await p.evaluate(()=>document.fonts.ready);
 for(let i=0;i<100;i++){
  await p.evaluate((i)=>{
   const f=document.querySelector('.visible');
   const rows=[...f.querySelectorAll('.plan li')];
   if(i===50){
    const done=rows[1].cloneNode(true),next=rows[2].cloneNode(true);
    const label=r=>r.querySelector(':scope > a > span:nth-child(2), :scope > span:nth-child(2)');
    label(done).textContent=label(rows[2]).textContent;
    label(next).textContent=label(rows[3]).textContent;
    done.querySelector('a').href='step-session.html?s=step-session-mobile-running';
    next.querySelector('a').href='step-session.html?s=step-session-mobile-local';
    rows[2].replaceWith(done);rows[3].replaceWith(next);
   }
   const spinner=f.querySelector('.plan .spinning svg');
   const top=f.querySelector('.steps .status-running');if(top)top.style.transform='rotate('+(i*18)+'deg)';
   spinner.style.transform='rotate('+(i*18)+'deg)';
  },i);
  await p.locator('#task-detail-mobile-running').screenshot({path:path.join(out,String(i).padStart(3,'0')+'.png')});
 }
 await b.close();
})().catch(e=>{console.error(e);process.exit(1)});
